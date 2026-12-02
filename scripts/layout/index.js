import {
  LAYOUT_FLAG,
  LAYOUT_VERSION,
  MODULE_ID,
  RULES_VERSION
} from "./constants.js";
import { classifyItem } from "./classify.js";
import { layoutError } from "./errors.js";
import {
  applyOperations,
  canonicalLayout,
  layoutForRead,
  parseLayout,
  readLegacyActiveSet,
  validateOperations
} from "./layout.js";
import {
  convertLegacyContainersConfig,
  readLegacyContainersConfig
} from "./legacy.js";
import { createUuidResolver, normalizeLayoutForActor } from "./identity.js";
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
  const uuidResolver = createUuidResolver(actor, items);
  const rawLayout = readLayoutFlag(actor);
  const parsed = layoutForRead(rawLayout);
  const hasHudLayout = rawLayout != null;
  const normalizedStored = parsed.layout
    ? normalizeLayoutForActor(parsed.layout, uuidResolver)
    : { layout: null, diagnostics: [] };
  const persistedLayout = normalizedStored.layout;
  const signatureLayout = parsed.layout ? persistedLayout : rawLayout;
  const legacyActiveSet = readLegacyActiveSet(actor);
  const legacy = convertLegacyContainersConfig(
    readLegacyContainersConfig(actor),
    itemByUuid,
    legacyActiveSet,
    uuidResolver
  );
  const activeLayout = hasHudLayout ? persistedLayout : legacy.layout;
  const layoutSource = hasHudLayout
    ? persistedLayout
      ? "hudLayout"
      : "invalid"
    : legacy.layout
      ? "containersConfig"
      : "default";
  const layoutInvalid = parsed.diagnostics.find((diagnostic) => diagnostic.code === "LAYOUT_INVALID") ?? null;
  const baseDiagnostics = [
    ...normalized.diagnostics,
    ...parsed.diagnostics,
    ...normalizedStored.diagnostics,
    ...(hasHudLayout ? [] : legacy.diagnostics)
  ];

  return {
    actor,
    actorUuid,
    actorType: actor?.type ?? null,
    rules,
    items,
    itemByUuid,
    uuidResolver,
    rawLayout,
    signatureLayout,
    persistedLayout,
    legacyPresent: legacy.present,
    legacyLayout: legacy.layout,
    legacyDiagnostics: legacy.diagnostics,
    activeLayout,
    layoutSource,
    legacyActiveSet,
    itemDiagnostics: normalized.diagnostics,
    layoutInvalid,
    baseDiagnostics,
    diagnostics: baseDiagnostics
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

function buildReadResult(prepared, overrides = {}) {
  const effectiveLayout = "effectiveLayout" in overrides
    ? overrides.effectiveLayout
    : prepared.activeLayout;
  const persistedLayout = "persistedLayout" in overrides
    ? overrides.persistedLayout
    : prepared.persistedLayout;
  const rawLayout = "rawLayout" in overrides
    ? overrides.rawLayout
    : prepared.signatureLayout;
  const legacyLayout = "legacyLayout" in overrides
    ? overrides.legacyLayout
    : prepared.legacyLayout;
  const layoutSource = "layoutSource" in overrides
    ? overrides.layoutSource
    : prepared.layoutSource;
  const baseDiagnostics = overrides.diagnostics ?? prepared.baseDiagnostics;
  const display = persistedLayout
    ? filterOwnedLayout(persistedLayout, prepared.itemByUuid)
    : { layout: null, diagnostics: [] };
  const allDiagnostics = [...baseDiagnostics, ...display.diagnostics];
  const effective = buildEffective(
    prepared.items,
    effectiveLayout,
    prepared.rules,
    prepared.legacyActiveSet,
    allDiagnostics
  );
  effective.layoutSource = layoutSource;
  const readState = buildReadState({
    actorUuid: prepared.actorUuid,
    actorType: prepared.actorType,
    rules: prepared.rules,
    items: prepared.items,
    rawLayout,
    legacyLayout,
    legacyActiveSet: prepared.legacyActiveSet
  });
  return {
    actorUuid: prepared.actorUuid,
    rulesVersion: RULES_VERSION,
    items: publicItems(prepared, effective),
    layout: display.layout,
    effective,
    readState,
    diagnostics: effective.diagnostics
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

function resetResult(beforeState, prepared, afterState, {
  changed,
  dryRun,
  written,
  nextLayout,
  tombstone
}) {
  return {
    actorUuid: prepared.actorUuid,
    before: beforeState.effective,
    after: afterState.effective,
    diff: {
      changed,
      operations: [{
        op: "reset",
        before: beforeState.layout,
        after: nextLayout,
        tombstone,
        status: changed ? "applied" : "noop"
      }],
      layout: { before: beforeState.layout, after: nextLayout },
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
    return buildReadResult(prepared);
  }

  async function apply(actor, operations, options = {}) {
    const opts = normalizeOptions(options);
    const prepared = prepareActor(actor);
    const normalizedOperations = validateOperations(
      operations,
      prepared.itemByUuid,
      "INVALID_OPERATION",
      { resolveUuid: (uuid) => prepared.uuidResolver.resolveForOperation(uuid) }
    );
    const beforeState = buildReadResult(prepared);
    assertExpectedReadState(opts.expectedReadState, beforeState.readState);

    const isReset = normalizedOperations.length === 1 && normalizedOperations[0].op === "reset";

    if (isReset) {
      const tombstoneActiveSet = prepared.persistedLayout?.activeSet ?? prepared.legacyActiveSet;
      const nextLayout = prepared.legacyPresent
        ? canonicalLayout({
            v: LAYOUT_VERSION,
            placements: [],
            hidden: [],
            activeSet: tombstoneActiveSet
          })
        : null;
      const alreadyAtResetState = nextLayout == null
        ? prepared.rawLayout == null
        : prepared.rawLayout != null && deepEqual(prepared.persistedLayout, nextLayout);
      const changed = !alreadyAtResetState;
      const afterState = buildReadResult(prepared, {
        effectiveLayout: nextLayout,
        persistedLayout: nextLayout,
        rawLayout: nextLayout,
        legacyLayout: nextLayout ? prepared.legacyLayout : null,
        diagnostics: prepared.itemDiagnostics,
        layoutSource: nextLayout ? "hudLayout" : "default"
      });
      if (!changed) {
        return resetResult(beforeState, prepared, beforeState, {
          changed: false,
          dryRun: opts.dryRun,
          written: false,
          nextLayout,
          tombstone: nextLayout != null
        });
      }
      if (opts.dryRun) {
        return resetResult(beforeState, prepared, afterState, {
          changed: true,
          dryRun: true,
          written: false,
          nextLayout,
          tombstone: nextLayout != null
        });
      }
      if (nextLayout == null) {
        if (typeof actor.unsetFlag !== "function") {
          throw layoutError("INVALID_ACTOR", "Actor cannot unset flags");
        }
        await actor.unsetFlag(MODULE_ID, LAYOUT_FLAG);

        // An unlinked synthetic Actor may still inherit a base hudLayout after
        // its own delta is removed. Shadow that inherited fallback with a
        // tombstone so reset still restores the automatic base projection.
        if (readLayoutFlag(actor) != null) {
          if (typeof actor.setFlag !== "function") {
            throw layoutError("INVALID_ACTOR", "Actor cannot set flags");
          }
          const fallback = canonicalLayout({
            v: LAYOUT_VERSION,
            placements: [],
            hidden: [],
            activeSet: prepared.persistedLayout?.activeSet ?? prepared.legacyActiveSet
          });
          await actor.setFlag(MODULE_ID, LAYOUT_FLAG, fallback);
          const fallbackReadback = await read(actor);
          let fallbackLayout;
          try {
            fallbackLayout = parseLayout(readLayoutFlag(actor));
          } catch (error) {
            throw layoutError("READBACK_MISMATCH", "reset fallback tombstone is not a valid v1 layout", {
              expected: fallback,
              error: error.message
            });
          }
          if (!deepEqual(fallbackLayout, fallback)) {
            throw layoutError("READBACK_MISMATCH", "reset fallback tombstone readback did not match", {
              expected: fallback,
              actual: fallbackLayout
            });
          }
          return resetResult(beforeState, prepared, fallbackReadback, {
            changed: true,
            dryRun: false,
            written: true,
            nextLayout: fallback,
            tombstone: true
          });
        }

        const readback = await read(actor);
        return resetResult(beforeState, prepared, readback, {
          changed: true,
          dryRun: false,
          written: true,
          nextLayout: null,
          tombstone: false
        });
      }

      if (typeof actor.setFlag !== "function") {
        throw layoutError("INVALID_ACTOR", "Actor cannot set flags");
      }
      await actor.setFlag(MODULE_ID, LAYOUT_FLAG, nextLayout);
      const readback = await read(actor);
      let readbackLayout;
      try {
        readbackLayout = parseLayout(readLayoutFlag(actor));
      } catch (error) {
        throw layoutError("READBACK_MISMATCH", "reset tombstone readback is not a valid v1 layout", {
          expected: nextLayout,
          error: error.message
        });
      }
      if (!deepEqual(readbackLayout, nextLayout)) {
        throw layoutError("READBACK_MISMATCH", "reset tombstone readback did not match", {
          expected: nextLayout,
          actual: readbackLayout
        });
      }
      return resetResult(beforeState, prepared, readback, {
        changed: true,
        dryRun: false,
        written: true,
        nextLayout,
        tombstone: true
      });
    }

    if (prepared.layoutInvalid) {
      throw layoutError("LAYOUT_INVALID", "Saved hudLayout is invalid; reset is required", {
        diagnostic: prepared.layoutInvalid
      });
    }

    const applied = applyOperations(
      prepared.activeLayout,
      normalizedOperations,
      prepared.legacyActiveSet,
      { knownUuids: prepared.itemByUuid }
    );
    const nextLayout = applied.layout == null ? null : canonicalLayout(applied.layout);
    const afterState = buildReadResult(prepared, {
      effectiveLayout: nextLayout,
      persistedLayout: nextLayout,
      rawLayout: nextLayout,
      diagnostics: prepared.itemDiagnostics,
      layoutSource: nextLayout ? "hudLayout" : "default"
    });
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
    let readbackLayout;
    try {
      readbackLayout = parseLayout(readLayoutFlag(actor));
    } catch (error) {
      throw layoutError("READBACK_MISMATCH", "hudLayout readback is not a valid v1 layout", {
        expected: nextLayout,
        error: error.message
      });
    }
    if (!deepEqual(readbackLayout, nextLayout)) {
      throw layoutError("READBACK_MISMATCH", "hudLayout readback did not match the requested layout", {
        expected: nextLayout,
        actual: readbackLayout
      });
    }
    const readback = await read(actor);
    const expectedReadState = buildReadState({
      actorUuid: prepared.actorUuid,
      actorType: prepared.actorType,
      rules: prepared.rules,
      items: prepared.items,
      rawLayout: nextLayout,
      legacyLayout: prepared.legacyLayout,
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
