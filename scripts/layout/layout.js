import {
  CONTAINER_IDS,
  CONTAINERS,
  LAYOUT_VERSION,
  LEGACY_ACTIVE_SET_FLAG,
  MAX_HIDDEN,
  MAX_OPERATIONS,
  MAX_PLACEMENTS,
  MODULE_ID
} from "./constants.js";
import { layoutError } from "./errors.js";
import {
  assertExactKeys,
  assertPlainJson,
  deepEqual,
  isSafeUuid
} from "./util.js";

const CONTAINER_SORT = Object.freeze({ hotbar: 0, weapon: 1 });
const SLOT_PATTERN = /^(0|[1-9]\d*)-(0|[1-9]\d*)$/;
const MOVE_KEYS = Object.freeze(["op", "uuid", "container", "index", "slot"]);
const UUID_OP_KEYS = Object.freeze(["op", "uuid"]);
const ACTIVE_SET_KEYS = Object.freeze(["op", "index"]);
const RESET_KEYS = Object.freeze(["op"]);

export function containerConfig(container, code = "INVALID_LAYOUT") {
  if (!CONTAINER_IDS.includes(container)) {
    throw layoutError(code, `Unsupported container ${String(container)}`);
  }
  return CONTAINERS[container];
}

export function parseSlot(slot, container, code = "INVALID_LAYOUT") {
  if (typeof slot !== "string" || !SLOT_PATTERN.test(slot)) {
    throw layoutError(code, `Invalid slot ${String(slot)}`);
  }
  const [colText, rowText] = slot.split("-");
  const col = Number(colText);
  const row = Number(rowText);
  const config = containerConfig(container, code);
  if (col < 0 || col >= config.cols || row < 0 || row >= config.rows) {
    throw layoutError(code, `Slot ${slot} is outside ${container} (${config.cols}x${config.rows})`);
  }
  return { col, row };
}

export function slotKey(container, index, slot) {
  return `${container}\u0000${index}\u0000${slot}`;
}

export function comparePlacements(a, b) {
  const containerA = CONTAINER_SORT[a.container] ?? 99;
  const containerB = CONTAINER_SORT[b.container] ?? 99;
  if (containerA !== containerB) return containerA - containerB;
  if (a.index !== b.index) return a.index - b.index;
  const slotA = parseSlot(a.slot, a.container);
  const slotB = parseSlot(b.slot, b.container);
  if (slotA.row !== slotB.row) return slotA.row - slotB.row;
  if (slotA.col !== slotB.col) return slotA.col - slotB.col;
  return a.uuid < b.uuid ? -1 : a.uuid > b.uuid ? 1 : 0;
}

export function canonicalLayout(layout) {
  if (layout == null) return null;
  const placements = layout.placements
    .map((placement) => ({
      uuid: placement.uuid,
      container: placement.container,
      index: placement.index,
      slot: placement.slot
    }))
    .sort(comparePlacements);
  const hidden = Array.from(new Set(layout.hidden)).sort();
  return {
    v: LAYOUT_VERSION,
    placements,
    hidden,
    activeSet: layout.activeSet
  };
}

function validatePlacementShape(raw, label, code) {
  assertExactKeys(raw, ["uuid", "container", "index", "slot"], label, code);
  if (typeof raw.uuid !== "string" || !isSafeUuid(raw.uuid)) {
    throw layoutError(code, `${label}.uuid is not a safe UUID`);
  }
  containerConfig(raw.container, code);
  if (!Number.isInteger(raw.index) || raw.index < 0 || raw.index >= CONTAINERS[raw.container].count) {
    throw layoutError(code, `${label}.index is outside ${raw.container}`);
  }
  parseSlot(raw.slot, raw.container, code);
  return {
    uuid: raw.uuid,
    container: raw.container,
    index: raw.index,
    slot: raw.slot
  };
}

export function parseLayout(raw, code = "INVALID_LAYOUT") {
  if (raw == null) return null;
  assertPlainJson(raw, "layout", code);
  assertExactKeys(raw, ["v", "placements", "hidden", "activeSet"], "layout", code);
  if (raw.v !== LAYOUT_VERSION) {
    throw layoutError(code, `layout.v must be ${LAYOUT_VERSION}`);
  }

  const rawPlacements = raw.placements ?? [];
  if (!Array.isArray(rawPlacements)) {
    throw layoutError(code, "layout.placements must be an array");
  }
  if (rawPlacements.length > MAX_PLACEMENTS) {
    throw layoutError(code, `layout.placements exceeds ${MAX_PLACEMENTS} entries`);
  }
  const placements = [];
  const seenUuids = new Set();
  const seenCells = new Set();
  rawPlacements.forEach((entry, index) => {
    const placement = validatePlacementShape(entry, `layout.placements[${index}]`, code);
    if (seenUuids.has(placement.uuid)) {
      throw layoutError(code, `Duplicate placement for ${placement.uuid}`);
    }
    const cell = slotKey(placement.container, placement.index, placement.slot);
    if (seenCells.has(cell)) {
      throw layoutError(code, `Two placements target ${placement.container}[${placement.index}] ${placement.slot}`);
    }
    seenUuids.add(placement.uuid);
    seenCells.add(cell);
    placements.push(placement);
  });

  const rawHidden = raw.hidden ?? [];
  if (!Array.isArray(rawHidden)) {
    throw layoutError(code, "layout.hidden must be an array");
  }
  if (rawHidden.length > MAX_HIDDEN) {
    throw layoutError(code, `layout.hidden exceeds ${MAX_HIDDEN} entries`);
  }
  const hidden = [];
  for (const value of rawHidden) {
    if (typeof value !== "string" || !isSafeUuid(value)) {
      throw layoutError(code, "layout.hidden contains an unsafe UUID");
    }
    hidden.push(value);
  }

  const activeSet = raw.activeSet ?? 0;
  if (!Number.isInteger(activeSet) || activeSet < 0 || activeSet >= CONTAINERS.weapon.count) {
    throw layoutError(code, "layout.activeSet is outside the weapon container range");
  }

  return canonicalLayout({ v: LAYOUT_VERSION, placements, hidden, activeSet });
}

function assertOwnedUuid(uuid, itemByUuid, code, label, resolveUuid = null) {
  if (typeof uuid !== "string" || !isSafeUuid(uuid)) {
    throw layoutError(code, `${label} is not a safe UUID`);
  }
  const resolved = resolveUuid ? resolveUuid(uuid) : uuid;
  if (!itemByUuid.has(resolved)) {
    throw layoutError(code, `${label} does not belong to this Actor`, { uuid, resolvedUuid: resolved });
  }
  return resolved;
}

export function validateOperation(raw, itemByUuid, label = "operation", code = "INVALID_OPERATION", resolveUuid = null) {
  assertPlainJson(raw, label, code);
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    throw layoutError(code, `${label} must be an object`);
  }
  const op = raw.op;
  if (typeof op !== "string") {
    throw layoutError(code, `${label}.op must be a string`);
  }

  if (op === "move") {
    assertExactKeys(raw, MOVE_KEYS, label, code);
    const uuid = assertOwnedUuid(raw.uuid, itemByUuid, code, `${label}.uuid`, resolveUuid);
    containerConfig(raw.container, code);
    if (!Number.isInteger(raw.index) || raw.index < 0 || raw.index >= CONTAINERS[raw.container].count) {
      throw layoutError(code, `${label}.index is outside ${raw.container}`);
    }
    parseSlot(raw.slot, raw.container, code);
    return { op, uuid, container: raw.container, index: raw.index, slot: raw.slot };
  }

  if (op === "hide" || op === "unhide") {
    assertExactKeys(raw, UUID_OP_KEYS, label, code);
    const uuid = assertOwnedUuid(raw.uuid, itemByUuid, code, `${label}.uuid`, resolveUuid);
    return { op, uuid };
  }

  if (op === "activeSet") {
    assertExactKeys(raw, ACTIVE_SET_KEYS, label, code);
    if (!Number.isInteger(raw.index) || raw.index < 0 || raw.index >= CONTAINERS.weapon.count) {
      throw layoutError(code, `${label}.index is outside the weapon container range`);
    }
    return { op, index: raw.index };
  }

  if (op === "reset") {
    assertExactKeys(raw, RESET_KEYS, label, code);
    return { op };
  }

  throw layoutError(code, `${label}.op ${op} is not allowed`, { op });
}

export function validateOperations(operations, itemByUuid, code = "INVALID_OPERATION", options = {}) {
  if (!Array.isArray(operations) || operations.length === 0) {
    throw layoutError(code, "operations must be a non-empty array");
  }
  if (operations.length > MAX_OPERATIONS) {
    throw layoutError(code, `operations exceeds ${MAX_OPERATIONS} entries`);
  }
  const resolveUuid = options.resolveUuid ?? null;
  const normalized = operations.map((operation, index) => (
    validateOperation(operation, itemByUuid, `operations[${index}]`, code, resolveUuid)
  ));
  const hasReset = normalized.some((operation) => operation.op === "reset");
  if (hasReset && normalized.length !== 1) {
    throw layoutError(code, "reset must be the only operation");
  }
  return normalized;
}

function placementsFromLayout(layout) {
  return new Map((layout?.placements ?? []).map((placement) => [placement.uuid, placement]));
}

function layoutState(layout, placements, hidden, activeSet) {
  return canonicalLayout({
    v: LAYOUT_VERSION,
    placements: Array.from(placements.values()),
    hidden: Array.from(hidden),
    activeSet
  });
}

export function applyOperations(currentLayout, operations, legacyActiveSet = 0, options = {}) {
  const placements = placementsFromLayout(currentLayout);
  const hidden = new Set(currentLayout?.hidden ?? []);
  const knownUuids = options?.knownUuids ?? null;
  let activeSet = currentLayout?.activeSet ?? legacyActiveSet;
  let anyChanged = false;
  const operationDiffs = [];

  for (const operation of operations) {
    if (operation.op === "move") {
      const before = placements.get(operation.uuid) ?? null;
      const displaced = [];
      for (const [uuid, placement] of Array.from(placements.entries())) {
        if (
          uuid !== operation.uuid &&
          placement.container === operation.container &&
          placement.index === operation.index &&
          placement.slot === operation.slot
        ) {
          if (knownUuids && !knownUuids.has(uuid)) {
            throw layoutError("INVALID_OPERATION", "Move target is occupied by a stale placement", {
              uuid: operation.uuid,
              target: {
                container: operation.container,
                index: operation.index,
                slot: operation.slot
              },
              staleUuid: uuid
            });
          }
          placements.delete(uuid);
          displaced.push(uuid);
        }
      }
      const wasHidden = hidden.has(operation.uuid);
      if (wasHidden) hidden.delete(operation.uuid);
      const after = {
        uuid: operation.uuid,
        container: operation.container,
        index: operation.index,
        slot: operation.slot
      };
      const changed = displaced.length > 0 || wasHidden || !before || !deepEqual(before, after);
      if (changed) {
        placements.set(operation.uuid, after);
        anyChanged = true;
      }
      operationDiffs.push({
        op: "move",
        uuid: operation.uuid,
        before,
        after,
        hiddenBefore: wasHidden,
        hiddenAfter: false,
        displaced,
        status: changed ? "applied" : "noop"
      });
      continue;
    }

    if (operation.op === "hide" || operation.op === "unhide") {
      const wasHidden = hidden.has(operation.uuid);
      const shouldHide = operation.op === "hide";
      const changed = wasHidden !== shouldHide;
      if (changed) {
        if (shouldHide) hidden.add(operation.uuid);
        else hidden.delete(operation.uuid);
        anyChanged = true;
      }
      operationDiffs.push({
        op: operation.op,
        uuid: operation.uuid,
        before: { hidden: wasHidden },
        after: { hidden: shouldHide },
        status: changed ? "applied" : "noop"
      });
      continue;
    }

    if (operation.op === "activeSet") {
      const before = activeSet;
      const changed = before !== operation.index;
      if (changed) {
        activeSet = operation.index;
        anyChanged = true;
      }
      operationDiffs.push({
        op: "activeSet",
        before,
        after: operation.index,
        status: changed ? "applied" : "noop"
      });
      continue;
    }

    throw layoutError("INVALID_OPERATION", `Cannot apply operation ${operation.op}`); // reset is handled by the caller
  }

  if (!anyChanged) {
    return {
      layout: currentLayout,
      changed: false,
      operations: operationDiffs,
      displaced: []
    };
  }

  if (
    currentLayout == null &&
    placements.size === 0 &&
    hidden.size === 0 &&
    activeSet === legacyActiveSet
  ) {
    return {
      layout: null,
      changed: false,
      operations: operationDiffs,
      displaced: []
    };
  }

  const layout = layoutState(currentLayout, placements, hidden, activeSet);
  return {
    layout,
    changed: !deepEqual(layout, currentLayout),
    operations: operationDiffs,
    displaced: operationDiffs.flatMap((operation) => operation.displaced ?? [])
  };
}

export function placementMap(layout) {
  return new Map((layout?.placements ?? []).map((placement) => [placement.uuid, placement]));
}

export function hiddenSet(layout) {
  return new Set(layout?.hidden ?? []);
}

export function layoutForRead(raw) {
  try {
    return { layout: parseLayout(raw), diagnostics: [] };
  } catch (error) {
    if (error?.code !== "INVALID_LAYOUT") throw error;
    return {
      layout: null,
      diagnostics: [{
        code: "LAYOUT_INVALID",
        message: error.message,
        details: error.details ?? null
      }]
    };
  }
}

export function sanitizeActiveSet(value) {
  const number = typeof value === "number"
    ? value
    : typeof value === "string" && value.trim() !== ""
      ? Number(value)
      : Number.NaN;
  return Number.isInteger(number) && number >= 0 && number < CONTAINERS.weapon.count ? number : 0;
}

export function readLegacyActiveSet(actor) {
  try {
    if (typeof actor?.getFlag === "function") {
      return sanitizeActiveSet(actor.getFlag(MODULE_ID, LEGACY_ACTIVE_SET_FLAG));
    }
    const raw = actor?.flags?.[MODULE_ID]?.[LEGACY_ACTIVE_SET_FLAG];
    return sanitizeActiveSet(raw);
  } catch {
    return 0;
  }
}
