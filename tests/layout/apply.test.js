import test from "node:test";
import assert from "node:assert/strict";

import { createLayoutApi } from "../../scripts/layout/index.js";
import {
  entriesFor,
  makeActor,
  makeItem,
  placementFor,
  snapshot
} from "./fixtures.js";

const api = createLayoutApi();

async function expectCode(promise, code) {
  await assert.rejects(promise, (error) => {
    assert.equal(error.code, code);
    return true;
  });
}

function fighterActor(flags = {}) {
  const actor = makeActor({
    flags,
    items: [
      makeItem("longsword", "weapon", "Longsword", {
        identifier: "longsword",
        equipped: true,
        activation: { type: "action" }
      }),
      makeItem("second-wind", "feat", "Second Wind", {
        identifier: "second-wind",
        activation: { type: "bonus" }
      }),
      makeItem("fireball", "spell", "Fireball", {
        identifier: "fireball",
        level: 3,
        prepared: 1,
        method: "prepared"
      })
    ]
  });
  actor.system = { attributes: { hp: { value: 20, max: 20 } } };
  return actor;
}

test("read and dryRun never write; a real apply only sets the hudLayout flag", async () => {
  const flags = {
    "bg3-inspired-hotbar": { unrelated: true, activeSet: 1 },
    "other-module": { preserve: "yes" }
  };
  const actor = fighterActor(flags);
  const actorBefore = snapshot({ flags: actor.flags, system: actor.system, items: actor.items });

  const read = await api.read(actor);
  assert.deepEqual(actor.writes, []);
  assert.deepEqual(actor.flags, actorBefore.flags);

  const dry = await api.apply(actor, [{
    op: "move",
    uuid: "Actor.test.Item.second-wind",
    container: "hotbar",
    index: 2,
    slot: "4-2"
  }], { dryRun: true, expectedReadState: read.readState });
  assert.equal(dry.written, false);
  assert.deepEqual(actor.writes, []);
  assert.deepEqual(actor.flags, actorBefore.flags);
  assert.notDeepEqual(dry.after, dry.before);

  const write = await api.apply(actor, [{
    op: "move",
    uuid: "Actor.test.Item.second-wind",
    container: "hotbar",
    index: 2,
    slot: "4-2"
  }], { expectedReadState: read.readState });
  assert.equal(write.written, true);
  assert.deepEqual(actor.writes, [{
    method: "setFlag",
    scope: "bg3-inspired-hotbar",
    key: "hudLayout"
  }]);
  assert.deepEqual(actor.flags["other-module"], { preserve: "yes" });
  assert.equal(actor.flags["bg3-inspired-hotbar"].unrelated, true);
  assert.equal(actor.flags["bg3-inspired-hotbar"].activeSet, 1);
  assert.deepEqual(actor.system, actorBefore.system);
  assert.deepEqual(actor.items, actorBefore.items);
  assert.deepEqual(actor.flags["bg3-inspired-hotbar"].hudLayout, {
    v: 1,
    placements: [{
      uuid: "Actor.test.Item.second-wind",
      container: "hotbar",
      index: 2,
      slot: "4-2"
    }],
    hidden: [],
    activeSet: 1
  });
  assert.equal(placementFor(await api.read(actor), "Actor.test.Item.second-wind").slot, "4-2");
});

test("hide, unhide, activeSet and reset use only the hudLayout flag", async () => {
  const actor = fighterActor({
    "bg3-inspired-hotbar": { unrelated: true },
    "other-module": { preserve: true }
  });

  await api.apply(actor, [{ op: "hide", uuid: "Actor.test.Item.longsword" }]);
  let read = await api.read(actor);
  assert.equal(read.items.find((item) => item.uuid.endsWith("longsword")).hidden, true);
  assert.equal(entriesFor(read.effective, "weapons").length, 0);
  assert.deepEqual(read.effective.hidden, ["Actor.test.Item.longsword"]);

  await api.apply(actor, [{ op: "unhide", uuid: "Actor.test.Item.longsword" }]);
  read = await api.read(actor);
  assert.equal(read.items.find((item) => item.uuid.endsWith("longsword")).hidden, false);
  assert.equal(entriesFor(read.effective, "weapons").length, 1);

  await api.apply(actor, [{ op: "activeSet", index: 2 }]);
  read = await api.read(actor);
  assert.equal(read.layout.activeSet, 2);
  assert.equal(read.effective.activeSet, 2);

  const reset = await api.apply(actor, [{ op: "reset" }]);
  assert.equal(reset.written, true);
  assert.equal(actor.flags["bg3-inspired-hotbar"].hudLayout, undefined);
  assert.equal(actor.flags["bg3-inspired-hotbar"].unrelated, true);
  assert.deepEqual(actor.flags["other-module"], { preserve: true });
  assert.equal(reset.diff.layout.after, null);
  assert.equal((await api.read(actor)).layout, null);
  assert.deepEqual(actor.writes.at(-1), {
    method: "unsetFlag",
    scope: "bg3-inspired-hotbar",
    key: "hudLayout"
  });

  const noopReset = await api.apply(actor, [{ op: "reset" }]);
  assert.equal(noopReset.written, false);
});

test("merge keeps explicit placements and hides across added and removed items", async () => {
  const actor = fighterActor();
  actor.items.push(makeItem("action-surge", "feat", "Action Surge", {
    identifier: "action-surge",
    activation: { type: "action" }
  }));
  const initial = await api.read(actor);

  await api.apply(actor, [
    { op: "hide", uuid: "Actor.test.Item.longsword" },
    {
      op: "move",
      uuid: "Actor.test.Item.action-surge",
      container: "hotbar",
      index: 2,
      slot: "4-2"
    }
  ], { expectedReadState: initial.readState });

  const moved = await api.read(actor);
  assert.deepEqual(placementFor(moved, "Actor.test.Item.action-surge"), {
    container: "hotbar",
    index: 2,
    slot: "4-2"
  });
  assert.deepEqual(moved.layout.hidden, ["Actor.test.Item.longsword"]);
  assert.deepEqual(moved.layout.placements, [{
    uuid: "Actor.test.Item.action-surge",
    container: "hotbar",
    index: 2,
    slot: "4-2"
  }]);

  actor.items.push(makeItem("new-action", "feat", "New Action", {
    identifier: "new-action",
    activation: { type: "action" }
  }));
  const withNew = await api.read(actor);
  assert.deepEqual(placementFor(withNew, "Actor.test.Item.action-surge"), {
    container: "hotbar",
    index: 2,
    slot: "4-2"
  });
  assert.deepEqual(withNew.layout.hidden, ["Actor.test.Item.longsword"]);
  assert.notEqual(placementFor(withNew, "Actor.test.Item.new-action"), null);

  actor.items = actor.items.filter((item) => !item.uuid.endsWith("action-surge"));
  const removed = await api.read(actor);
  assert.ok(removed.diagnostics.some((diagnostic) => diagnostic.code === "STALE_PLACEMENT"));
  assert.deepEqual(removed.layout.placements, []);
  assert.deepEqual(removed.layout.hidden, ["Actor.test.Item.longsword"]);

  actor.items = actor.items.filter((item) => !item.uuid.endsWith("longsword"));
  const hiddenRemoved = await api.read(actor);
  assert.ok(hiddenRemoved.diagnostics.some((diagnostic) => diagnostic.code === "STALE_HIDDEN"));
  assert.deepEqual(hiddenRemoved.layout.hidden, []);
  assert.notEqual(placementFor(hiddenRemoved, "Actor.test.Item.new-action"), null);
});

test("expectedReadState detects item changes and stale actor references without writing", async () => {
  const actor = fighterActor();
  const read = await api.read(actor);
  actor.items.find((item) => item.uuid.endsWith("fireball")).system.prepared = 0;

  await expectCode(api.apply(actor, [{
    op: "hide",
    uuid: "Actor.test.Item.fireball"
  }], { expectedReadState: read.readState }), "READ_REF_STALE");
  assert.deepEqual(actor.writes, []);

  const current = await api.read(actor);
  await expectCode(api.apply(actor, [{
    op: "hide",
    uuid: "Actor.test.Item.fireball"
  }], {
    expectedReadState: { ...current.readState, actorUuid: "Actor.other" }
  }), "READ_REF_STALE");
  assert.deepEqual(actor.writes, []);
});

test("invalid operations are rejected with no writes", async () => {
  const actor = fighterActor();
  const cases = [
    {
      op: "move",
      uuid: "Actor.test.Item.foreign",
      container: "hotbar",
      index: 0,
      slot: "0-0"
    },
    {
      op: "move",
      uuid: "Actor.test.Item.longsword",
      container: "hotbar",
      index: 0,
      slot: "9-0"
    },
    {
      op: "move",
      uuid: "Actor.test.Item.longsword",
      container: "inventory",
      index: 0,
      slot: "0-0"
    },
    {
      op: "move",
      uuid: "Actor.test.Item.longsword",
      container: "hotbar",
      index: 0,
      slot: "0-0",
      system: { equipped: true }
    },
    { op: "hide", uuid: "<script>alert(1)</script>" },
    { op: "hide", uuid: "Actor.test.Item.longsword", payload: () => {} },
    { op: "reset", index: 0 }
  ];

  for (const operation of cases) {
    await expectCode(api.apply(actor, [operation]), "INVALID_OPERATION");
  }
  await expectCode(api.apply(actor, [{ op: "reset" }, {
    op: "hide",
    uuid: "Actor.test.Item.longsword"
  }]), "INVALID_OPERATION");
  await expectCode(api.apply(actor, []), "INVALID_OPERATION");
  assert.deepEqual(actor.writes, []);
});

test("malformed saved layouts are diagnosed on read, block edits, and can be reset", async () => {
  const actor = fighterActor({
    "bg3-inspired-hotbar": {
      hudLayout: {
        v: 1,
        placements: [{
          uuid: "Actor.test.Item.longsword",
          container: "hotbar",
          index: 0,
          slot: "9-9"
        }],
        hidden: [],
        activeSet: 0
      }
    }
  });

  const read = await api.read(actor);
  assert.equal(read.layout, null);
  assert.ok(read.diagnostics.some((diagnostic) => diagnostic.code === "LAYOUT_INVALID"));
  assert.deepEqual(read.effective.overflow.hotbar.entries, []);

  await expectCode(api.apply(actor, [{
    op: "hide",
    uuid: "Actor.test.Item.longsword"
  }]), "LAYOUT_INVALID");
  assert.deepEqual(actor.writes, []);

  const reset = await api.apply(actor, [{ op: "reset" }]);
  assert.equal(reset.written, true);
  assert.equal(actor.flags["bg3-inspired-hotbar"].hudLayout, undefined);
});

test("well-formed foreign UUIDs in a saved layout are stale references, not script payloads", async () => {
  const actor = fighterActor({
    "bg3-inspired-hotbar": {
      hudLayout: {
        v: 1,
        placements: [{
          uuid: "Actor.other.Item.foreign",
          container: "hotbar",
          index: 0,
          slot: "0-0"
        }],
        hidden: ["Actor.other.Item.hidden"],
        activeSet: 0
      }
    }
  });

  const read = await api.read(actor);
  assert.notEqual(read.layout, null);
  assert.deepEqual(read.layout.placements, []);
  assert.deepEqual(read.layout.hidden, []);
  assert.ok(read.diagnostics.some((diagnostic) => diagnostic.code === "STALE_PLACEMENT"));
  assert.ok(read.diagnostics.some((diagnostic) => diagnostic.code === "STALE_HIDDEN"));
});

test("a move into an occupied explicit slot displaces the previous explicit placement", async () => {
  const actor = fighterActor();
  await api.apply(actor, [
    {
      op: "move",
      uuid: "Actor.test.Item.longsword",
      container: "hotbar",
      index: 1,
      slot: "1-0"
    },
    {
      op: "move",
      uuid: "Actor.test.Item.second-wind",
      container: "hotbar",
      index: 1,
      slot: "1-0"
    }
  ]);
  const read = await api.read(actor);
  assert.deepEqual(placementFor(read, "Actor.test.Item.second-wind"), {
    container: "hotbar",
    index: 1,
    slot: "1-0"
  });
  assert.notDeepEqual(placementFor(read, "Actor.test.Item.longsword"), {
    container: "hotbar",
    index: 1,
    slot: "1-0"
  });
});

test("readState changes when hudLayout or relevant item fields change", async () => {
  const actor = fighterActor();
  const first = await api.read(actor);
  const second = await api.read(actor);
  assert.equal(first.readState.signature, second.readState.signature);

  const afterHide = await api.apply(actor, [{ op: "hide", uuid: "Actor.test.Item.fireball" }]);
  assert.notEqual(afterHide.readState.signature, first.readState.signature);

  actor.items.find((item) => item.uuid.endsWith("longsword")).name = "Renamed Sword";
  const renamed = await api.read(actor);
  assert.notEqual(renamed.readState.signature, afterHide.readState.signature);

  actor.items.find((item) => item.uuid.endsWith("second-wind")).system.uses = { max: 3, spent: 3 };
  const depleted = await api.read(actor);
  assert.notEqual(depleted.readState.signature, renamed.readState.signature);
});

test("readback verification fails closed when the flag write does not persist", async () => {
  const actor = fighterActor();
  actor.setFlag = async function setFlag(scope, key) {
    this.writes.push({ method: "setFlag", scope, key });
  };
  await expectCode(api.apply(actor, [{
    op: "hide",
    uuid: "Actor.test.Item.longsword"
  }]), "READBACK_MISMATCH");
});

test("legacy activeSet is read without writing the old flag", async () => {
  const actor = fighterActor({ "bg3-inspired-hotbar": { activeSet: 2 } });
  const read = await api.read(actor);
  assert.equal(read.effective.activeSet, 2);
  assert.equal(read.layout, null);

  await api.apply(actor, [{
    op: "hide",
    uuid: "Actor.test.Item.longsword"
  }]);
  assert.equal(actor.flags["bg3-inspired-hotbar"].activeSet, 2);
  assert.equal(actor.flags["bg3-inspired-hotbar"].hudLayout.activeSet, 2);
});

test("duplicate item UUIDs are projected once and diagnosed", async () => {
  const first = makeItem("duplicate", "feat", "Duplicate", {
    identifier: "duplicate",
    activation: { type: "action" }
  });
  const actor = makeActor({ items: [first, { ...structuredClone(first), name: "Duplicate Copy" }] });

  const result = await api.read(actor);
  assert.equal(result.items.length, 1);
  assert.equal(result.effective.placements.length, 1);
  assert.ok(result.diagnostics.some((diagnostic) => diagnostic.code === "DUPLICATE_ITEM_UUID"));
});
