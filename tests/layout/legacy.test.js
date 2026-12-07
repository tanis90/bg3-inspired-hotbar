import test from "node:test";
import assert from "node:assert/strict";

import { createLayoutApi } from "../../scripts/layout/index.js";
import { makeActor, makeItem, placementFor, snapshot } from "./fixtures.js";

const api = createLayoutApi();

async function expectCode(promise, code) {
  await assert.rejects(promise, (error) => {
    assert.equal(error.code, code);
    return true;
  });
}

function linkedItem(id, type, name, system = {}) {
  return makeItem(id, type, name, system, { uuid: `Actor.legacy.Item.${id}` });
}

test("linked legacy containersConfig becomes in-memory placements, then seeds the first hudLayout", async () => {
  const alpha = linkedItem("alpha", "feat", "Alpha", {
    identifier: "alpha",
    activation: { type: "action" }
  });
  const beta = linkedItem("beta", "feat", "Beta", {
    identifier: "beta",
    activation: { type: "action" }
  });
  const sword = linkedItem("sword", "weapon", "Sword", {
    identifier: "sword",
    equipped: true
  });
  const common = linkedItem("common", "loot", "Common Action", {
    identifier: "common-action"
  });
  const containersConfig = {
    hotbar: [{
      index: 0,
      items: {
        "0-0": { uuid: alpha.uuid },
        "1-0": { uuid: "Macro.not-an-item" }
      }
    }],
    weapon: [{
      index: 1,
      items: {
        "1-0": { uuid: sword.uuid }
      }
    }],
    combat: [{
      items: {
        "0-0": { uuid: common.uuid },
        "1-0": { uuid: alpha.uuid }
      }
    }]
  };
  const actor = makeActor({
    id: "legacy",
    uuid: "Actor.legacy",
    items: [alpha, beta, sword, common],
    flags: {
      "bg3-inspired-hotbar": {
        activeSet: 2,
        containersConfig
      }
    }
  });
  const legacySnapshot = snapshot(actor.flags["bg3-inspired-hotbar"].containersConfig);

  const read = await api.read(actor);
  assert.equal(read.layout, null);
  assert.equal(read.effective.layoutSource, "containersConfig");
  assert.equal(read.effective.activeSet, 2);
  assert.deepEqual(placementFor(read, alpha.uuid), {
    container: "hotbar",
    index: 0,
    slot: "0-0"
  });
  assert.deepEqual(placementFor(read, sword.uuid), {
    container: "weapon",
    index: 1,
    slot: "1-0"
  });
  assert.equal(placementFor(read, common.uuid), null);
  assert.ok(read.diagnostics.some((entry) => entry.code === "LEGACY_REFERENCE_NOT_OWNED"));
  assert.ok(read.diagnostics.some((entry) => entry.code === "LEGACY_COMBAT_IGNORED"));
  assert.deepEqual(actor.writes, []);

  const applied = await api.apply(actor, [{ op: "hide", uuid: beta.uuid }], {
    expectedReadState: read.readState
  });
  assert.equal(applied.written, true);
  const layout = actor.flags["bg3-inspired-hotbar"].hudLayout;
  assert.equal(layout.activeSet, 2);
  assert.deepEqual(layout.hidden, [beta.uuid]);
  assert.deepEqual(layout.placements, [
    { uuid: alpha.uuid, container: "hotbar", index: 0, slot: "0-0" },
    { uuid: sword.uuid, container: "weapon", index: 1, slot: "1-0" }
  ]);
  assert.deepEqual(
    actor.flags["bg3-inspired-hotbar"].containersConfig,
    legacySnapshot,
    "old containersConfig must remain untouched"
  );
  assert.equal(actor.flags["bg3-inspired-hotbar"].activeSet, 2, "old activeSet must remain untouched");
  assert.deepEqual(actor.writes, [{
    method: "setFlag",
    scope: "bg3-inspired-hotbar",
    key: "hudLayout"
  }]);

  const after = await api.read(actor);
  assert.equal(after.effective.layoutSource, "hudLayout");
  assert.deepEqual(placementFor(after, alpha.uuid), {
    container: "hotbar",
    index: 0,
    slot: "0-0"
  });
  assert.equal(after.items.find((item) => item.uuid === beta.uuid).hidden, true);
});

test("unlinked token-scoped legacy base UUIDs convert; foreign same-tail UUIDs are diagnosed", async () => {
  const tokenUuid = "Scene.s1.Token.t1.Actor.a1";
  const tokenItem = makeItem("token-action", "feat", "Token Action", {
    identifier: "token-action",
    activation: { type: "action" }
  });
  delete tokenItem.uuid;
  const tokenItemUuid = `${tokenUuid}.Item.token-action`;
  const baseItem = makeItem("base-action", "feat", "Base Action", {
    identifier: "base-action",
    activation: { type: "action" }
  }, {
    uuid: `${tokenUuid}.Item.base-action`
  });
  const baseUuid = "Actor.a1.Item.base-action";
  const foreignUuid = "Actor.other.Item.base-action";
  const actor = makeActor({
    id: "synthetic",
    uuid: tokenUuid,
    items: [tokenItem, baseItem],
    flags: {
      "bg3-inspired-hotbar": {
        containersConfig: {
          hotbar: [{
            index: 0,
            items: {
              "0-0": { uuid: tokenItemUuid },
              "1-0": { uuid: baseUuid },
              "2-0": { uuid: foreignUuid }
            }
          }]
        }
      }
    }
  });

  const read = await api.read(actor);
  assert.deepEqual(placementFor(read, tokenItemUuid), {
    container: "hotbar",
    index: 0,
    slot: "0-0"
  });
  assert.deepEqual(placementFor(read, baseItem.uuid), {
    container: "hotbar",
    index: 0,
    slot: "1-0"
  });
  assert.equal(read.items.some((item) => item.uuid === tokenItemUuid), true);
  assert.equal(placementFor(read, foreignUuid), null);
  assert.ok(read.diagnostics.some((entry) => entry.code === "LEGACY_REFERENCE_NOT_OWNED"));
  assert.deepEqual(actor.writes, []);
});

test("unreliable legacy formats produce diagnostics instead of silent drops", async () => {
  const actor = makeActor({
    flags: {
      "bg3-inspired-hotbar": {
        containersConfig: {
          hotbar: "not-an-array",
          weapon: [{ index: 9, items: {} }],
          combat: "not-an-array"
        }
      }
    }
  });

  const read = await api.read(actor);
  assert.equal(read.layout, null);
  assert.equal(read.effective.layoutSource, "default");
  assert.ok(read.diagnostics.some((entry) => entry.code === "LEGACY_CONTAINER_INVALID"));
  assert.ok(read.diagnostics.some((entry) => entry.code === "LEGACY_CONTAINER_INDEX_INVALID"));
  assert.ok(read.diagnostics.some((entry) => entry.code === "LEGACY_COMBAT_INVALID"));
});

test("readState covers legacy containersConfig changes", async () => {
  const alpha = linkedItem("alpha", "feat", "Alpha", {
    identifier: "alpha",
    activation: { type: "action" }
  });
  const beta = linkedItem("beta", "feat", "Beta", {
    identifier: "beta",
    activation: { type: "action" }
  });
  const actor = makeActor({
    id: "legacy",
    uuid: "Actor.legacy",
    items: [alpha, beta],
    flags: {
      "bg3-inspired-hotbar": {
        containersConfig: {
          hotbar: [{
            index: 0,
            items: { "0-0": { uuid: alpha.uuid } }
          }]
        }
      }
    }
  });

  const read = await api.read(actor);
  actor.flags["bg3-inspired-hotbar"].containersConfig.hotbar[0].items["1-0"] = { uuid: beta.uuid };

  await expectCode(api.apply(actor, [{ op: "hide", uuid: alpha.uuid }], {
    expectedReadState: read.readState
  }), "READ_REF_STALE");
  assert.deepEqual(actor.writes, []);
});

test("dryRun with legacy layout previews seeded placements without writing or deleting old keys", async () => {
  const alpha = linkedItem("alpha", "feat", "Alpha", {
    identifier: "alpha",
    activation: { type: "action" }
  });
  const beta = linkedItem("beta", "feat", "Beta", {
    identifier: "beta",
    activation: { type: "action" }
  });
  const containersConfig = {
    hotbar: [{
      index: 0,
      items: { "0-0": { uuid: alpha.uuid } }
    }]
  };
  const actor = makeActor({
    id: "legacy",
    uuid: "Actor.legacy",
    items: [alpha, beta],
    flags: {
      "bg3-inspired-hotbar": { containersConfig }
    }
  });
  const legacySnapshot = snapshot(containersConfig);

  const read = await api.read(actor);
  const dry = await api.apply(actor, [{ op: "hide", uuid: beta.uuid }], {
    dryRun: true,
    expectedReadState: read.readState
  });

  assert.equal(dry.written, false);
  assert.equal(dry.readState.signature, read.readState.signature);
  assert.equal(actor.flags["bg3-inspired-hotbar"].hudLayout, undefined);
  assert.deepEqual(actor.flags["bg3-inspired-hotbar"].containersConfig, legacySnapshot);
  assert.deepEqual(dry.after.hidden, [beta.uuid]);
  assert.deepEqual(actor.writes, []);
});

test("legacy reset writes an empty tombstone, shadows legacy, and ignores later legacy edits", async () => {
  const alpha = linkedItem("alpha", "feat", "Alpha", {
    identifier: "alpha",
    activation: { type: "action" }
  });
  const beta = linkedItem("beta", "feat", "Beta", {
    identifier: "beta",
    activation: { type: "action" }
  });
  const containersConfig = {
    hotbar: [
      { index: 0, items: { "0-0": { uuid: beta.uuid } } },
      { index: 2, items: { "4-2": { uuid: alpha.uuid } } }
    ]
  };
  const actor = makeActor({
    id: "legacy",
    uuid: "Actor.legacy",
    items: [alpha, beta],
    flags: {
      "bg3-inspired-hotbar": {
        activeSet: 2,
        containersConfig
      }
    }
  });
  const legacySnapshot = snapshot(containersConfig);

  const initial = await api.read(actor);
  assert.equal(initial.layout, null);
  assert.equal(initial.effective.layoutSource, "containersConfig");
  assert.deepEqual(placementFor(initial, alpha.uuid), {
    container: "hotbar",
    index: 2,
    slot: "4-2"
  });

  const tombstone = {
    v: 1,
    placements: [],
    hidden: [],
    activeSet: 2
  };
  const dryReset = await api.apply(actor, [{ op: "reset" }], {
    dryRun: true,
    expectedReadState: initial.readState
  });
  assert.equal(dryReset.written, false);
  assert.equal(dryReset.readState.signature, initial.readState.signature);
  assert.deepEqual(dryReset.diff.operations[0].after, tombstone);
  assert.equal(actor.flags["bg3-inspired-hotbar"].hudLayout, undefined);

  const reset = await api.apply(actor, [{ op: "reset" }], {
    expectedReadState: initial.readState
  });
  assert.equal(reset.written, true);
  assert.equal(reset.diff.operations[0].tombstone, true);
  assert.deepEqual(reset.diff.operations[0].after, tombstone);
  assert.deepEqual(actor.flags["bg3-inspired-hotbar"].hudLayout, tombstone);
  assert.deepEqual(actor.flags["bg3-inspired-hotbar"].containersConfig, legacySnapshot);
  assert.equal(actor.flags["bg3-inspired-hotbar"].activeSet, 2);
  assert.deepEqual(actor.writes.at(-1), {
    method: "setFlag",
    scope: "bg3-inspired-hotbar",
    key: "hudLayout"
  });

  const afterReset = await api.read(actor);
  assert.deepEqual(afterReset.layout, tombstone);
  assert.equal(afterReset.effective.layoutSource, "hudLayout");
  assert.deepEqual(placementFor(afterReset, alpha.uuid), {
    container: "hotbar",
    index: 0,
    slot: "0-0"
  });
  assert.deepEqual(placementFor(afterReset, beta.uuid), {
    container: "hotbar",
    index: 0,
    slot: "1-0"
  });
  assert.equal(afterReset.effective.activeSet, 2);
  assert.ok(!afterReset.diagnostics.some((entry) => entry.code.startsWith("LEGACY_")));
  const resetSignature = afterReset.readState.signature;

  actor.flags["bg3-inspired-hotbar"].containersConfig.hotbar = [{
    index: 0,
    items: { "1-1": { uuid: alpha.uuid } }
  }];
  const afterLegacyEdit = await api.read(actor);
  assert.equal(afterLegacyEdit.readState.signature, resetSignature);
  assert.deepEqual(placementFor(afterLegacyEdit, alpha.uuid), {
    container: "hotbar",
    index: 0,
    slot: "0-0"
  });

  const moved = await api.apply(actor, [{
    op: "move",
    uuid: alpha.uuid,
    container: "hotbar",
    index: 1,
    slot: "1-1"
  }], { expectedReadState: afterLegacyEdit.readState });
  assert.equal(moved.written, true);
  assert.deepEqual(actor.flags["bg3-inspired-hotbar"].hudLayout.placements, [{
    uuid: alpha.uuid,
    container: "hotbar",
    index: 1,
    slot: "1-1"
  }]);
  assert.deepEqual(actor.flags["bg3-inspired-hotbar"].containersConfig.hotbar, [{
    index: 0,
    items: { "1-1": { uuid: alpha.uuid } }
  }]);

  const writesAfterMove = actor.writes.length;
  const gamma = linkedItem("gamma", "feat", "Gamma", {
    identifier: "gamma",
    activation: { type: "action" }
  });
  actor.items.push(gamma);
  const withNewItem = await api.read(actor);
  assert.notEqual(placementFor(withNewItem, gamma.uuid), null);
  assert.deepEqual(actor.flags["bg3-inspired-hotbar"].hudLayout.placements, [{
    uuid: alpha.uuid,
    container: "hotbar",
    index: 1,
    slot: "1-1"
  }]);
  assert.equal(actor.writes.length, writesAfterMove);
});

test("reset after a new hudLayout with legacy present still writes a tombstone", async () => {
  const alpha = linkedItem("alpha", "feat", "Alpha", {
    identifier: "alpha",
    activation: { type: "action" }
  });
  const beta = linkedItem("beta", "feat", "Beta", {
    identifier: "beta",
    activation: { type: "action" }
  });
  const containersConfig = {
    hotbar: [{
      index: 0,
      items: {
        "0-0": { uuid: alpha.uuid },
        "1-0": { uuid: beta.uuid }
      }
    }]
  };
  const actor = makeActor({
    id: "legacy",
    uuid: "Actor.legacy",
    items: [alpha, beta],
    flags: {
      "bg3-inspired-hotbar": { containersConfig }
    }
  });
  const legacySnapshot = snapshot(containersConfig);

  await api.apply(actor, [{ op: "hide", uuid: beta.uuid }]);
  assert.notEqual(actor.flags["bg3-inspired-hotbar"].hudLayout, undefined);

  const reset = await api.apply(actor, [{ op: "reset" }]);
  assert.equal(reset.written, true);
  assert.equal(reset.diff.operations[0].tombstone, true);
  assert.deepEqual(actor.flags["bg3-inspired-hotbar"].hudLayout, {
    v: 1,
    placements: [],
    hidden: [],
    activeSet: 0
  });
  assert.deepEqual(actor.flags["bg3-inspired-hotbar"].containersConfig, legacySnapshot);

  const after = await api.read(actor);
  assert.equal(after.effective.layoutSource, "hudLayout");
  assert.equal(after.items.find((item) => item.uuid === beta.uuid).hidden, false);
  assert.deepEqual(placementFor(after, alpha.uuid), {
    container: "hotbar",
    index: 0,
    slot: "0-0"
  });
  assert.deepEqual(placementFor(after, beta.uuid), {
    container: "hotbar",
    index: 0,
    slot: "1-0"
  });
});

test("legacy slots and non-Item values are diagnosed instead of converted", async () => {
  const actor = makeActor({
    flags: {
      "bg3-inspired-hotbar": {
        containersConfig: {
          hotbar: [{
            index: 0,
            items: {
              "9-9": { uuid: "Actor.test.Item.alpha" },
              "0-0": { name: "Macro without a UUID" }
            }
          }]
        }
      }
    }
  });

  const read = await api.read(actor);
  assert.equal(read.layout, null);
  assert.ok(read.diagnostics.some((entry) => entry.code === "LEGACY_SLOT_INVALID"));
  assert.ok(read.diagnostics.some((entry) => entry.code === "LEGACY_REFERENCE_UNUSABLE"));
  assert.deepEqual(actor.writes, []);
});
