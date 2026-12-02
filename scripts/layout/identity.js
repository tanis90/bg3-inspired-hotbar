import { canonicalLayout, slotKey } from "./layout.js";
import { getActorUuid } from "./normalize.js";

const SYNTHETIC_ACTOR_UUID = /^(.*\.Token\.[^.]+\.Actor\.([^.]+))$/;
const BASE_ITEM_UUID = /^Actor\.([^.]+)\.Item\.([^.]+)$/;

export function parseSyntheticActorUuid(actorUuid) {
  const match = SYNTHETIC_ACTOR_UUID.exec(actorUuid ?? "");
  if (!match) return null;
  return {
    tokenActorUuid: match[1],
    actorId: match[2],
    baseActorUuid: `Actor.${match[2]}`
  };
}

export function syntheticItemUuid(actorUuid, itemId) {
  return `${actorUuid}.Item.${itemId}`;
}

export function createUuidResolver(actor, items) {
  const actorUuid = getActorUuid(actor);
  const synthetic = parseSyntheticActorUuid(actorUuid);
  const currentUuids = new Set(items.map((item) => item.uuid));

  function resolve(uuid) {
    if (typeof uuid !== "string" || uuid.length === 0) {
      return { uuid, kind: "foreign" };
    }
    if (currentUuids.has(uuid)) {
      return { uuid, kind: "synthetic" };
    }
    if (synthetic) {
      const baseMatch = BASE_ITEM_UUID.exec(uuid);
      if (baseMatch && baseMatch[1] === synthetic.actorId) {
        return {
          uuid: syntheticItemUuid(actorUuid, baseMatch[2]),
          kind: "base-alias"
        };
      }
    }
    if (uuid.startsWith(`${actorUuid}.`)) {
      return { uuid, kind: "stale" };
    }
    return { uuid, kind: "foreign" };
  }

  function isScopedToActor(uuid) {
    return typeof uuid === "string" && uuid.startsWith(`${actorUuid}.`);
  }

  function isBaseScopedToActor(uuid) {
    if (!synthetic) return false;
    const match = BASE_ITEM_UUID.exec(uuid ?? "");
    return Boolean(match && match[1] === synthetic.actorId);
  }

  function resolveForOperation(uuid) {
    const resolved = resolve(uuid);
    return resolved.kind === "synthetic" || resolved.kind === "base-alias"
      ? resolved.uuid
      : uuid;
  }

  return {
    actorUuid,
    synthetic,
    currentUuids,
    resolve,
    isScopedToActor,
    isBaseScopedToActor,
    resolveForOperation
  };
}

function layoutRefDiagnostic(code, placement, uuid) {
  return {
    code,
    message: code === "STALE_HIDDEN"
      ? "Layout hidden entry does not resolve to the current Actor"
      : "Layout placement does not resolve to the current Actor",
    uuid,
    ...(placement
      ? {
          container: placement.container,
          index: placement.index,
          slot: placement.slot
        }
      : {})
  };
}

export function normalizeLayoutForActor(layout, resolver) {
  if (layout == null) return { layout: null, diagnostics: [] };
  const diagnostics = [];
  const placements = [];
  const seenUuids = new Set();
  const seenCells = new Set();

  for (const placement of layout.placements) {
    const resolved = resolver.resolve(placement.uuid);
    let uuid;
    if (resolved.kind === "synthetic" || resolved.kind === "base-alias") {
      uuid = resolved.uuid;
    } else if (resolved.kind === "stale") {
      uuid = placement.uuid;
    } else {
      diagnostics.push(layoutRefDiagnostic("STALE_PLACEMENT", placement, placement.uuid));
      continue;
    }
    if (seenUuids.has(uuid)) {
      diagnostics.push({
        code: "DUPLICATE_LAYOUT_REFERENCE",
        message: "Multiple placements normalize to the same Actor UUID",
        uuid
      });
      continue;
    }
    const cell = slotKey(placement.container, placement.index, placement.slot);
    if (seenCells.has(cell)) {
      diagnostics.push({
        code: "LAYOUT_CELL_CONFLICT",
        message: "Multiple placements normalize to the same container slot",
        uuid,
        container: placement.container,
        index: placement.index,
        slot: placement.slot
      });
      continue;
    }
    seenUuids.add(uuid);
    seenCells.add(cell);
    placements.push({
      uuid,
      container: placement.container,
      index: placement.index,
      slot: placement.slot
    });
  }

  const hidden = [];
  const seenHidden = new Set();
  for (const rawUuid of layout.hidden) {
    const resolved = resolver.resolve(rawUuid);
    let uuid;
    if (resolved.kind === "synthetic" || resolved.kind === "base-alias") {
      uuid = resolved.uuid;
    } else if (resolved.kind === "stale") {
      uuid = rawUuid;
    } else {
      diagnostics.push(layoutRefDiagnostic("STALE_HIDDEN", null, rawUuid));
      continue;
    }
    if (seenHidden.has(uuid)) continue;
    seenHidden.add(uuid);
    hidden.push(uuid);
  }

  return {
    layout: canonicalLayout({
      v: layout.v,
      placements,
      hidden,
      activeSet: layout.activeSet
    }),
    diagnostics
  };
}
