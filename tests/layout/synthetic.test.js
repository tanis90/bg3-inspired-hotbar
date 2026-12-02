import test from "node:test";
import assert from "node:assert/strict";

import { createLayoutApi } from "../../scripts/layout/index.js";
import { MODULE_ID } from "../../scripts/layout/constants.js";
import {
  makeLiveMergeActors,
  makeSyntheticItem,
  placementFor,
  snapshot
} from "./fixtures.js";

const api = createLayoutApi();
const SCOPE = MODULE_ID;

async function expectCode(promise, code) {
  await assert.rejects(promise, (error) => {
    assert.equal(error.code, code);
    return true;
  });
}

function tokenItem(tokenUuid, id, options = {}) {
  return makeSyntheticItem(tokenUuid, id, options.type ?? "feat", options.name ?? id, {
    identifier: id,
    activation: { type: "action" },
    ...options.system
  });
}

test("base hudLayout UUIDs resolve for a synthetic actor and live-merge base changes", async () => {
  const baseLayout = {
    v: 1,
    placements: [{
      uuid: "Actor.base.Item.potion",
      container: "hotbar",
      index: 2,
      slot: "4-2"
    }],
    hidden: ["Actor.base.Item.other"],
    activeSet: 1
  };
  const { baseActor, syntheticActor, tokenUuid } = makeLiveMergeActors({
    baseId: "base",
    items: [],
    baseFlags: {
      [SCOPE]: { hudLayout: baseLayout, activeSet: 1 }
    }
  });
  const potion = tokenItem(tokenUuid, "potion", {
    type: "consumable",
    system: { quantity: 1 }
  });
  const other = tokenItem(tokenUuid, "other");
  syntheticActor.items.push(potion, other);

  const first = await api.read(syntheticActor);
  assert.deepEqual(first.layout.placements, [{
    uuid: potion.uuid,
    container: "hotbar",
    index: 2,
    slot: "4-2"
  }]);
  assert.deepEqual(first.layout.hidden, [other.uuid]);
  assert.deepEqual(placementFor(first, potion.uuid), {
    container: "hotbar",
    index: 2,
    slot: "4-2"
  });
  assert.equal(first.items.find((item) => item.uuid === other.uuid).hidden, true);
  assert.ok(!first.diagnostics.some((entry) => entry.code === "STALE_PLACEMENT"));
  assert.equal(first.readState.signature.startsWith("fnv1a64:"), true);

  await baseActor.setFlag(SCOPE, "hudLayout", {
    ...baseLayout,
    placements: [{
      uuid: "Actor.base.Item.potion",
      container: "hotbar",
      index: 2,
      slot: "3-2"
    }]
  });
  const inherited = await api.read(syntheticActor);
  assert.deepEqual(placementFor(inherited, potion.uuid), {
    container: "hotbar",
    index: 2,
    slot: "3-2"
  });
  assert.notEqual(inherited.readState.signature, first.readState.signature);

  const baseBeforeApply = snapshot(baseActor.flags[SCOPE]);
  const baseWritesBefore = baseActor.writes.length;
  const applied = await api.apply(syntheticActor, [{
    op: "move",
    uuid: "Actor.base.Item.potion",
    container: "hotbar",
    index: 1,
    slot: "1-1"
  }], { expectedReadState: inherited.readState });

  assert.equal(applied.written, true);
  const delta = syntheticActor.hudLayout();
  assert.deepEqual(delta.placements, [{
    uuid: potion.uuid,
    container: "hotbar",
    index: 1,
    slot: "1-1"
  }]);
  assert.deepEqual(delta.hidden, [other.uuid]);
  assert.ok(delta.placements.every((placement) => placement.uuid.startsWith(`${tokenUuid}.Item.`)));
  assert.deepEqual(baseActor.flags[SCOPE], baseBeforeApply);
  assert.equal(baseActor.writes.length, baseWritesBefore);
  assert.deepEqual(syntheticActor.writes.at(-1), {
    method: "setFlag",
    scope: SCOPE,
    key: "hudLayout"
  });

  const signatureAfterOverride = applied.readState.signature;
  await baseActor.setFlag(SCOPE, "hudLayout", {
    ...baseLayout,
    placements: [{
      uuid: "Actor.base.Item.potion",
      container: "hotbar",
      index: 0,
      slot: "0-4"
    }],
    hidden: []
  });
  const overridden = await api.read(syntheticActor);
  assert.deepEqual(placementFor(overridden, potion.uuid), {
    container: "hotbar",
    index: 1,
    slot: "1-1"
  });
  assert.equal(overridden.items.find((item) => item.uuid === other.uuid).hidden, true);
  assert.equal(overridden.readState.signature, signatureAfterOverride);
});

test("foreign same-tail UUIDs are not mistaken for inherited base Items", async () => {
  const { syntheticActor, tokenUuid } = makeLiveMergeActors({
    baseId: "base",
    baseFlags: {
      [SCOPE]: {
        hudLayout: {
          v: 1,
          placements: [{
            uuid: "Actor.other.Item.potion",
            container: "hotbar",
            index: 2,
            slot: "2-2"
          }],
          hidden: [],
          activeSet: 0
        }
      }
    }
  });
  const potion = tokenItem(tokenUuid, "potion");
  syntheticActor.items.push(potion);

  const read = await api.read(syntheticActor);
  assert.deepEqual(read.layout.placements, []);
  assert.deepEqual(placementFor(read, potion.uuid), {
    container: "hotbar",
    index: 0,
    slot: "0-0"
  });
  assert.ok(read.diagnostics.some((entry) => entry.code === "STALE_PLACEMENT"));

  await expectCode(api.apply(syntheticActor, [{
    op: "move",
    uuid: "Actor.other.Item.potion",
    container: "hotbar",
    index: 1,
    slot: "1-0"
  }]), "INVALID_OPERATION");
  assert.equal(syntheticActor.hudLayout(), null);
  assert.deepEqual(syntheticActor.writes, []);
});

test("synthetic legacy base UUIDs convert to token UUIDs; reset writes a tombstone", async () => {
  const containersConfig = {
    hotbar: [{
      index: 0,
      items: {
        "4-2": { uuid: "Actor.base.Item.potion" },
        "3-2": { uuid: "Actor.base.Item.other" },
        "2-2": { uuid: "Actor.other.Item.potion" }
      }
    }]
  };
  const { baseActor, syntheticActor, tokenUuid } = makeLiveMergeActors({
    baseId: "base",
    baseFlags: {
      [SCOPE]: { containersConfig }
    }
  });
  const potion = tokenItem(tokenUuid, "potion");
  const other = tokenItem(tokenUuid, "other");
  syntheticActor.items.push(potion, other);

  const read = await api.read(syntheticActor);
  assert.equal(read.layout, null);
  assert.equal(read.effective.layoutSource, "containersConfig");
  assert.deepEqual(placementFor(read, potion.uuid), {
    container: "hotbar",
    index: 0,
    slot: "4-2"
  });
  assert.deepEqual(placementFor(read, other.uuid), {
    container: "hotbar",
    index: 0,
    slot: "3-2"
  });
  assert.ok(read.diagnostics.some((entry) => entry.code === "LEGACY_REFERENCE_NOT_OWNED"));

  const baseBefore = snapshot(baseActor.flags[SCOPE]);
  const configBefore = snapshot(containersConfig);
  await api.apply(syntheticActor, [{
    op: "move",
    uuid: "Actor.base.Item.potion",
    container: "hotbar",
    index: 1,
    slot: "1-1"
  }]);

  const delta = syntheticActor.hudLayout();
  assert.ok(delta.placements.every((placement) => placement.uuid.startsWith(`${tokenUuid}.Item.`)));
  assert.deepEqual(delta.placements, [
    {
      uuid: other.uuid,
      container: "hotbar",
      index: 0,
      slot: "3-2"
    },
    {
      uuid: potion.uuid,
      container: "hotbar",
      index: 1,
      slot: "1-1"
    }
  ]);
  assert.deepEqual(baseActor.flags[SCOPE], baseBefore);

  const reset = await api.apply(syntheticActor, [{ op: "reset" }]);
  assert.equal(reset.written, true);
  assert.equal(reset.diff.operations[0].tombstone, true);
  assert.deepEqual(syntheticActor.hudLayout(), {
    v: 1,
    placements: [],
    hidden: [],
    activeSet: 0
  });
  assert.deepEqual(baseActor.flags[SCOPE], baseBefore);
  assert.deepEqual(containersConfig, configBefore);

  const afterReset = await api.read(syntheticActor);
  assert.equal(afterReset.effective.layoutSource, "hudLayout");
  assert.deepEqual(placementFor(afterReset, other.uuid), {
    container: "hotbar",
    index: 0,
    slot: "0-0"
  });
  assert.deepEqual(placementFor(afterReset, potion.uuid), {
    container: "hotbar",
    index: 0,
    slot: "1-0"
  });
});

test("temporarily missing synthetic Items keep legal stale preferences", async () => {
  const { syntheticActor, tokenUuid } = makeLiveMergeActors({ baseId: "base" });
  const potion = tokenItem(tokenUuid, "potion", {
    type: "consumable",
    system: { quantity: 1 }
  });
  const other = tokenItem(tokenUuid, "other");
  syntheticActor.items.push(potion, other);

  await api.apply(syntheticActor, [{
    op: "move",
    uuid: potion.uuid,
    container: "hotbar",
    index: 2,
    slot: "4-2"
  }]);

  syntheticActor.items = [other];
  const missing = await api.read(syntheticActor);
  assert.deepEqual(missing.layout.placements, []);
  assert.ok(missing.diagnostics.some((entry) => entry.code === "STALE_PLACEMENT"));

  await api.apply(syntheticActor, [{ op: "hide", uuid: other.uuid }], {
    expectedReadState: missing.readState
  });
  assert.deepEqual(syntheticActor.hudLayout().placements, [{
    uuid: potion.uuid,
    container: "hotbar",
    index: 2,
    slot: "4-2"
  }]);

  syntheticActor.items = [potion, other];
  const restored = await api.read(syntheticActor);
  assert.deepEqual(placementFor(restored, potion.uuid), {
    container: "hotbar",
    index: 2,
    slot: "4-2"
  });
  assert.equal(restored.items.find((item) => item.uuid === other.uuid).hidden, true);
});

test("temporarily missing base-aliased Items preserve their normalized synthetic preference", async () => {
  const { syntheticActor, tokenUuid } = makeLiveMergeActors({
    baseId: "base",
    baseFlags: {
      [SCOPE]: {
        hudLayout: {
          v: 1,
          placements: [{
            uuid: "Actor.base.Item.potion",
            container: "hotbar",
            index: 2,
            slot: "4-2"
          }],
          hidden: [],
          activeSet: 0
        }
      }
    }
  });
  const other = tokenItem(tokenUuid, "other");
  syntheticActor.items.push(other);

  const missing = await api.read(syntheticActor);
  assert.deepEqual(missing.layout.placements, []);
  assert.ok(missing.diagnostics.some((entry) => entry.code === "STALE_PLACEMENT"));

  await api.apply(syntheticActor, [{ op: "hide", uuid: other.uuid }], {
    expectedReadState: missing.readState
  });
  assert.deepEqual(syntheticActor.hudLayout().placements, [{
    uuid: `${tokenUuid}.Item.potion`,
    container: "hotbar",
    index: 2,
    slot: "4-2"
  }]);

  const potion = tokenItem(tokenUuid, "potion", {
    type: "consumable",
    system: { quantity: 1 }
  });
  syntheticActor.items.push(potion);
  const restored = await api.read(syntheticActor);
  assert.deepEqual(placementFor(restored, potion.uuid), {
    container: "hotbar",
    index: 2,
    slot: "4-2"
  });
});

test("synthetic reset shadows inherited base hudLayout and restores the automatic projection", async () => {
  const { baseActor, syntheticActor, tokenUuid } = makeLiveMergeActors({
    baseId: "base",
    baseFlags: {
      [SCOPE]: {
        hudLayout: {
          v: 1,
          placements: [{
            uuid: "Actor.base.Item.potion",
            container: "hotbar",
            index: 2,
            slot: "4-2"
          }],
          hidden: [],
          activeSet: 0
        }
      }
    }
  });
  const potion = tokenItem(tokenUuid, "potion");
  syntheticActor.items.push(potion);

  const inherited = await api.read(syntheticActor);
  assert.deepEqual(placementFor(inherited, potion.uuid), {
    container: "hotbar",
    index: 2,
    slot: "4-2"
  });
  const baseBefore = snapshot(baseActor.flags[SCOPE]);

  const reset = await api.apply(syntheticActor, [{ op: "reset" }]);
  assert.equal(reset.written, true);
  assert.equal(reset.diff.operations[0].tombstone, true);
  assert.deepEqual(syntheticActor.hudLayout(), {
    v: 1,
    placements: [],
    hidden: [],
    activeSet: 0
  });
  assert.deepEqual(baseActor.flags[SCOPE], baseBefore);

  const after = await api.read(syntheticActor);
  assert.equal(after.effective.layoutSource, "hudLayout");
  assert.deepEqual(placementFor(after, potion.uuid), {
    container: "hotbar",
    index: 0,
    slot: "0-0"
  });
});
