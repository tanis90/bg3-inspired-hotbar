import {
  CONTAINERS,
  LAYOUT_VERSION,
  LEGACY_CONTAINERS_FLAG,
  MODULE_ID
} from "./constants.js";
import { canonicalLayout, parseSlot, slotKey } from "./layout.js";
import { isPlainObject, isSafeUuid } from "./util.js";

const LEGACY_GRID_CONTAINERS = Object.freeze(["hotbar", "weapon"]);

function diagnostic(code, message, details = {}) {
  return {
    code,
    message,
    ...details
  };
}

function readFlag(actor, key) {
  try {
    if (typeof actor?.getFlag === "function") {
      return actor.getFlag(MODULE_ID, key) ?? null;
    }
    return actor?.flags?.[MODULE_ID]?.[key] ?? null;
  } catch {
    return null;
  }
}

export function readLegacyContainersConfig(actor) {
  return readFlag(actor, LEGACY_CONTAINERS_FLAG);
}

function extractReference(entry) {
  if (typeof entry === "string") return entry.trim();
  if (!isPlainObject(entry)) return "";
  const uuid = entry.uuid;
  return typeof uuid === "string" ? uuid.trim() : "";
}

function safeLabel(value, maxLength = 128) {
  return typeof value === "string"
    ? value.replace(/[\u0000-\u001f<>]/g, "").slice(0, maxLength)
    : null;
}

function safeSlotLabel(slot) {
  return safeLabel(slot, 64);
}

function convertGridContainer({
  type,
  container,
  arrayIndex,
  itemByUuid,
  uuidResolver,
  placements,
  seenUuids,
  seenCells,
  diagnostics
}) {
  if (!isPlainObject(container)) {
    diagnostics.push(diagnostic(
      "LEGACY_CONTAINER_INVALID",
      "Legacy container is not a plain object",
      { container: type, arrayIndex }
    ));
    return;
  }

  const index = Number.isInteger(container.index) ? container.index : arrayIndex;
  if (!Number.isInteger(index) || index < 0 || index >= CONTAINERS[type].count) {
    diagnostics.push(diagnostic(
      "LEGACY_CONTAINER_INDEX_INVALID",
      "Legacy container index is outside the current container range",
      { container: type, arrayIndex, index }
    ));
    return;
  }

  const items = container.items;
  if (items == null) return;
  if (!isPlainObject(items)) {
    diagnostics.push(diagnostic(
      "LEGACY_ITEMS_INVALID",
      "Legacy container items must be a plain object keyed by slot",
      { container: type, index }
    ));
    return;
  }

  for (const [slot, entry] of Object.entries(items)) {
    try {
      parseSlot(slot, type);
    } catch {
      diagnostics.push(diagnostic(
        "LEGACY_SLOT_INVALID",
        "Legacy slot is outside the current container geometry",
        { container: type, index, slot: safeSlotLabel(slot) }
      ));
      continue;
    }

    const uuid = extractReference(entry);
    if (!uuid || !isSafeUuid(uuid)) {
      diagnostics.push(diagnostic(
        "LEGACY_REFERENCE_UNUSABLE",
        "Legacy entry has no usable Item UUID; macros and non-Item values are not converted",
        { container: type, index, slot: safeSlotLabel(slot), reference: safeLabel(uuid) || null }
      ));
      continue;
    }
    const resolved = uuidResolver
      ? uuidResolver.resolve(uuid)
      : { uuid, kind: "synthetic" };
    const normalizedUuid = resolved.kind === "synthetic" || resolved.kind === "base-alias"
      ? resolved.uuid
      : uuid;
    const owned = itemByUuid.has(normalizedUuid);
    const scoped = uuidResolver ? uuidResolver.isScopedToActor(normalizedUuid) : owned;
    if (!owned && !scoped) {
      diagnostics.push(diagnostic(
        "LEGACY_REFERENCE_NOT_OWNED",
        "Legacy entry references an Item that does not belong to the current Actor",
        {
          container: type,
          index,
          slot: safeSlotLabel(slot),
          uuid,
          resolvedUuid: normalizedUuid !== uuid ? normalizedUuid : undefined
        }
      ));
      continue;
    }
    if (!owned && scoped) {
      diagnostics.push(diagnostic(
        "LEGACY_REFERENCE_STALE",
        "Legacy entry resolves to a temporarily missing Actor Item and is preserved",
        {
          container: type,
          index,
          slot: safeSlotLabel(slot),
          uuid: normalizedUuid
        }
      ));
    }
    if (seenUuids.has(normalizedUuid)) {
      diagnostics.push(diagnostic(
        "LEGACY_REFERENCE_DUPLICATE",
        "Legacy layout references the same Item UUID more than once",
        { container: type, index, slot: safeSlotLabel(slot), uuid: normalizedUuid }
      ));
      continue;
    }
    const cell = slotKey(type, index, slot);
    if (seenCells.has(cell)) {
      diagnostics.push(diagnostic(
        "LEGACY_REFERENCE_DUPLICATE",
        "Legacy layout targets the same container slot more than once",
        { container: type, index, slot: safeSlotLabel(slot), uuid: normalizedUuid }
      ));
      continue;
    }

    seenUuids.add(normalizedUuid);
    seenCells.add(cell);
    placements.push({ uuid: normalizedUuid, container: type, index, slot });
  }
}

function diagnoseCombat(config, itemByUuid, diagnostics) {
  const combat = config.combat;
  if (combat == null) return;
  if (!Array.isArray(combat)) {
    diagnostics.push(diagnostic(
      "LEGACY_COMBAT_INVALID",
      "Legacy combat container must be an array and is not converted",
      { container: "combat" }
    ));
    return;
  }

  combat.forEach((container, arrayIndex) => {
    if (!isPlainObject(container)) {
      diagnostics.push(diagnostic(
        "LEGACY_COMBAT_INVALID",
        "Legacy combat container entry is not a plain object",
        { container: "combat", arrayIndex }
      ));
      return;
    }
    const items = container.items;
    if (items == null) return;
    if (!isPlainObject(items)) {
      diagnostics.push(diagnostic(
        "LEGACY_COMBAT_INVALID",
        "Legacy combat items must be a plain object and are not converted",
        { container: "combat", arrayIndex }
      ));
      return;
    }
    for (const [slot, entry] of Object.entries(items)) {
      const uuid = extractReference(entry);
      diagnostics.push(diagnostic(
        "LEGACY_COMBAT_IGNORED",
        "Legacy combat/common-action entries are not converted into hudLayout placements",
        {
          container: "combat",
          arrayIndex,
          slot: safeSlotLabel(slot),
          uuid: safeLabel(uuid) || null,
          owned: uuid ? itemByUuid.has(uuid) : false
        }
      ));
    }
  });
}

export function convertLegacyContainersConfig(raw, itemByUuid, legacyActiveSet = 0, uuidResolver = null) {
  if (raw == null) {
    return { present: false, layout: null, diagnostics: [] };
  }
  if (!isPlainObject(raw)) {
    return {
      present: true,
      layout: null,
      diagnostics: [diagnostic(
        "LEGACY_CONFIG_INVALID",
        "Legacy containersConfig is not a plain object and was ignored",
        {}
      )]
    };
  }

  const diagnostics = [];
  const placements = [];
  const seenUuids = new Set();
  const seenCells = new Set();

  for (const type of LEGACY_GRID_CONTAINERS) {
    const containers = raw[type];
    if (containers == null) continue;
    if (!Array.isArray(containers)) {
      diagnostics.push(diagnostic(
        "LEGACY_CONTAINER_INVALID",
        "Legacy container collection must be an array",
        { container: type }
      ));
      continue;
    }
    containers.forEach((container, arrayIndex) => {
      convertGridContainer({
        type,
        container,
        arrayIndex,
        itemByUuid,
        uuidResolver,
        placements,
        seenUuids,
        seenCells,
        diagnostics
      });
    });
  }

  diagnoseCombat(raw, itemByUuid, diagnostics);

  const layout = placements.length > 0
    ? canonicalLayout({
        v: LAYOUT_VERSION,
        placements,
        hidden: [],
        activeSet: legacyActiveSet
      })
    : null;

  return {
    present: true,
    layout,
    diagnostics
  };
}
