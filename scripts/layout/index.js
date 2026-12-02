import {
  LAYOUT_FLAG,
  MODULE_ID,
  RULES_VERSION
} from "./constants.js";
import { classifyItem } from "./classify.js";
import { layoutError } from "./errors.js";
import {
  applyOperations,
  canonicalLayout,
  layoutForRead,
  readLegacyActiveSet,
  validateOperations
} from "./layout.js";
import { buildEffective, filterOwnedLayout } from "./project.js";
import { selectRules } from "./rules.js";
import { buildReadState, readStateMatches } from "./read-state.js";
import {
  getActorUuid,
  normalizeActorItems
} from "./normalize.js";
import { clonePlain, deepEqual } from "./util.js";

function readLayoutFlag(actor) {
  if (typeof actor?.getFlag === "function") {
    return actor.getFlag(MODULE_ID, LAYOUT_FLAG) ?? null;
  }
  return actor?.flags?.[MODULE_ID]?.[LAYOUT_FLAG] ?? null;
}

function prepareActor(actor) {
  const actorUuid = getActorUuid(actor);
  const normalized = normalizeActorItems(actor);
  const rules = selectRules(actor);
  const items = normalized.items.map((item) => classifyItem(item, rules));
  const itemByUuid = new Map(items.map((item) => [item.uuid, item]));
  const rawLayout = readLayoutFlag(actor);
  const parsed = layoutForRead(rawLayout);
  const owned = filterOwnedLayout(parsed.layout, itemByUuid);
  const legacyActiveSet = readLegacyActiveSet(actor);
  return {
    actor,
    actorUuid,
    actorType: actor?.type ?? null,
    rules,
    items,
    itemByUuid,
    rawLayout,
    layout: owned.layout,
    legacyActiveSet,
    itemDiagnostics: normalized.diagnostics,
    layoutInvalid: parsed.diagnostics.find((diagnostic) => diagnostic.code === "LAYOUT_INVALID") ?? null,
    diagnostics: [...normalized.diagnostics, ...parsed.diagnostics, ...owned.diagnostics]
  };
}

function publicItems(prepared, effective) {
  const placementByUuid = new Map(effective.placements.map((placement) => [placement.uuid, placement]));
  const hidden = new Set(effective.hidden);
  return prepared.items
    .slice()
    .sort((a, b) => (a.uuid < b.uuid ? -1 : a.uuid > b.uuid ? 1 : 0))
    .map((item) => {
      const placement = placementByUuid.get(item.uuid) ?? null;
      return {
        uuid: item.uuid,
        name: item.name,
        itemType: item.itemType,
        activationTypes: item.activationTypes.slice(),
        section: item.section,
        available: item.available,
        reasons: item.reasons.slice(),
        identifier: item.identifier,
        level: item.level,
        method: item.method,
        prepared: item.prepared,
        equipped: item.equipped,
        quantity: item.quantity,
        placeable: item.placeable,
        independent: item.independent,
        activityUuid: item.primaryActivityUuid,
        activityUuids: item.activityUuids.slice(),
        hidden: hidden.has(item.uuid),
        placement: placement
          ? {
              container: placement.container,
              index: placement.index,
              slot: placement.slot
            }
          : null
      };
    });
}

function buildReadResult(prepared, layout, rawLayout, diagnostics) {
  const owned = filterOwnedLayout(layout, prepared.itemByUuid);
  const allDiagnostics = diagnostics ?? [...prepared.itemDiagnostics, ...owned.diagnostics];
  const effective = buildEffective(
    prepared.items,
    owned.layout,
    prepared.rules,
    prepared.legacyActiveSet,
    allDiagnostics
  );
  const readState = buildReadState({
    actorUuid: prepared.actorUuid,
    actorType: prepared.actorType,
    rules: prepared.rules,
    items: prepared.items,
    rawLayout,
    legacyActiveSet: prepared.legacyActiveSet
  });
  return {
    actorUuid: prepared.actorUuid,
    rulesVersion: RULES_VERSION,
    items: publicItems(prepared, effective),
    layout: owned.layout,
    effective,
    readState,
    diagnostics: allDiagnostics
  };
}

function normalizeOptions(options) {
  if (options == null) options = {};
  if (typeof options !== "object" || Array.isArray(options)) {
    throw layoutError("INVALID_OPTION", "options must be an object");
  }
  if (options.dryRun !== undefined && typeof options.dryRun !== "boolean") {
    throw layoutError("INVALID_OPTION", "options.dryRun must be a boolean");
  }
  if (options.expectedReadState !== undefined && options.expectedReadState !== null && typeof options.expectedReadState !== "object") {
    throw layoutError("INVALID_OPTION", "options.expectedReadState must be an object or null");
  }
  return {
    dryRun: options.dryRun === true,
    expectedReadState: options.expectedReadState ?? null
  };
}

function assertExpectedReadState(expected, actual) {
  if (!readStateMatches(expected, actual)) {
    throw layoutError("READ_REF_STALE", "Actor HUD state changed since it was read", {
      expected: expected ? clonePlain(expected) : null,
      actual: clonePlain(actual)
    });
  }
}

function resetResult(beforeState, prepared, afterState, changed, dryRun, written) {
  return {
    actorUuid: prepared.actorUuid,
    before: beforeState.effective,
    after: afterState.effective,
    diff: {
      changed,
      operations: [{
        op: "reset",
        before: beforeState.layout,
        after: null,
        status: changed ? "applied" : "noop"
      }],
      layout: { before: beforeState.layout, after: null },
      displaced: []
    },
    readState: written ? afterState.readState : beforeState.readState,
    written,
    dryRun,
    diagnostics: afterState.diagnostics
  };
}

export function createLayoutApi() {
  async function read(actor) {
    const prepared = prepareActor(actor);
    return buildReadResult(prepared, prepared.layout, prepared.rawLayout, prepared.diagnostics);
  }

  async function apply(actor, operations, options = {}) {
    const opts = normalizeOptions(options);
    const prepared = prepareActor(actor);
    const normalizedOperations = validateOperations(operations, prepared.itemByUuid);
    const beforeState = buildReadResult(prepared, prepared.layout, prepared.rawLayout, prepared.diagnostics);
    assertExpectedReadState(opts.expectedReadState, beforeState.readState);

    const isReset = normalizedOperations.length === 1 && normalizedOperations[0].op === "reset";

    if (isReset) {
      const changed = prepared.rawLayout != null;
      if (!changed) {
        return resetResult(beforeState, prepared, beforeState, false, opts.dryRun, false);
      }
      const afterState = buildReadResult(prepared, null, null, prepared.itemDiagnostics);
      if (opts.dryRun) {
        return resetResult(beforeState, prepared, afterState, true, true, false);
      }
      if (typeof actor.unsetFlag !== "function") {
        throw layoutError("INVALID_ACTOR", "Actor cannot unset flags");
      }
      await actor.unsetFlag(MODULE_ID, LAYOUT_FLAG);
      const readback = await read(actor);
      if (readback.layout != null || readLayoutFlag(actor) != null) {
        throw layoutError("READBACK_MISMATCH", "hudLayout still exists after reset", {
          layout: readback.layout
        });
      }
      return resetResult(beforeState, prepared, readback, true, false, true);
    }

    if (prepared.layoutInvalid) {
      throw layoutError("LAYOUT_INVALID", "Saved hudLayout is invalid; reset is required", {
        diagnostic: prepared.layoutInvalid
      });
    }

    const applied = applyOperations(prepared.layout, normalizedOperations, prepared.legacyActiveSet);
    const nextLayout = applied.layout == null ? null : canonicalLayout(applied.layout);
    const afterState = buildReadResult(prepared, nextLayout, nextLayout, prepared.itemDiagnostics);
    const changed = applied.changed;
    const diff = {
      changed,
      operations: applied.operations,
      layout: { before: beforeState.layout, after: nextLayout },
      displaced: applied.displaced
    };

    if (opts.dryRun || !changed) {
      return {
        actorUuid: prepared.actorUuid,
        before: beforeState.effective,
        after: afterState.effective,
        diff,
        readState: beforeState.readState,
        written: false,
        dryRun: opts.dryRun,
        diagnostics: afterState.diagnostics
      };
    }

    if (typeof actor.setFlag !== "function") {
      throw layoutError("INVALID_ACTOR", "Actor cannot set flags");
    }
    await actor.setFlag(MODULE_ID, LAYOUT_FLAG, nextLayout);
    const readback = await read(actor);
    if (!deepEqual(readback.layout, nextLayout)) {
      throw layoutError("READBACK_MISMATCH", "hudLayout readback did not match the requested layout", {
        expected: nextLayout,
        actual: readback.layout
      });
    }
    const expectedReadState = buildReadState({
      actorUuid: prepared.actorUuid,
      actorType: prepared.actorType,
      rules: prepared.rules,
      items: prepared.items,
      rawLayout: nextLayout,
      legacyActiveSet: prepared.legacyActiveSet
    });
    if (expectedReadState.signature !== readback.readState.signature) {
      throw layoutError("READBACK_MISMATCH", "readState signature did not match after write", {
        expected: expectedReadState,
        actual: readback.readState
      });
    }

    return {
      actorUuid: prepared.actorUuid,
      before: beforeState.effective,
      after: readback.effective,
      diff,
      readState: readback.readState,
      written: true,
      dryRun: false,
      diagnostics: readback.diagnostics
    };
  }

  return Object.freeze({ read, apply });
}
