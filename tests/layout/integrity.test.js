import test from "node:test";
import assert from "node:assert/strict";

import { createLayoutApi } from "../../scripts/layout/index.js";
import { entriesFor, makeActor, makeItem, placementFor } from "./fixtures.js";

const api = createLayoutApi();

async function expectCode(promise, code) {
  await assert.rejects(promise, (error) => {
    assert.equal(error.code, code);
    return true;
  });
}

function actionItem(id) {
  return makeItem(id, "feat", id, {
    identifier: id,
    activation: { type: "action" }
  });
}

test("stale explicit placement survives unrelated apply and returns with the Item", async () => {
  const alpha = actionItem("alpha");
  const beta = actionItem("beta");
  const actor = makeActor({ items: [alpha, beta] });
  const initial = await api.read(actor);

  await api.apply(actor, [{
    op: "move",
    uuid: alpha.uuid,
    container: "hotbar",
    index: 2,
    slot: "4-2"
  }], { expectedReadState: initial.readState });

  actor.items = actor.items.filter((item) => item.uuid !== alpha.uuid);
  const missing = await api.read(actor);
  assert.deepEqual(missing.layout.placements, []);
  assert.ok(missing.diagnostics.some((entry) => entry.code === "STALE_PLACEMENT"));

  await api.apply(actor, [{ op: "hide", uuid: beta.uuid }], {
    expectedReadState: missing.readState
  });
  assert.deepEqual(actor.flags["bg3-inspired-hotbar"].hudLayout.placements, [{
    uuid: alpha.uuid,
    container: "hotbar",
    index: 2,
    slot: "4-2"
  }]);
  assert.deepEqual(actor.flags["bg3-inspired-hotbar"].hudLayout.hidden, [beta.uuid]);

  actor.items.push(alpha);
  const restored = await api.read(actor);
  assert.deepEqual(placementFor(restored, alpha.uuid), {
    container: "hotbar",
    index: 2,
    slot: "4-2"
  });
  assert.deepEqual(restored.effective.hidden, [beta.uuid]);
  assert.ok(!restored.diagnostics.some((entry) => entry.code === "STALE_PLACEMENT"));
});

test("stale hidden preference survives unrelated apply and returns with the Item", async () => {
  const alpha = actionItem("alpha");
  const beta = actionItem("beta");
  const actor = makeActor({ items: [alpha, beta] });

  await api.apply(actor, [{ op: "hide", uuid: alpha.uuid }]);
  actor.items = actor.items.filter((item) => item.uuid !== alpha.uuid);
  const missing = await api.read(actor);
  assert.ok(missing.diagnostics.some((entry) => entry.code === "STALE_HIDDEN"));
  assert.deepEqual(missing.layout.hidden, []);

  await api.apply(actor, [{ op: "activeSet", index: 1 }], {
    expectedReadState: missing.readState
  });
  assert.deepEqual(actor.flags["bg3-inspired-hotbar"].hudLayout.hidden, [alpha.uuid]);

  actor.items.push(alpha);
  const restored = await api.read(actor);
  assert.equal(restored.items.find((item) => item.uuid === alpha.uuid).hidden, true);
  assert.deepEqual(restored.effective.hidden, [alpha.uuid]);
  assert.equal(entriesFor(restored.effective, "actions").some((entry) => entry.uuid === alpha.uuid), false);
});

test("ineligible pinned items are hidden but keep their placement until eligible again", async () => {
  const spell = makeItem("hold-person", "spell", "Hold Person", {
    identifier: "hold-person",
    level: 2,
    prepared: 0,
    method: "prepared"
  });
  const weapon = makeItem("longsword", "weapon", "Longsword", {
    identifier: "longsword",
    equipped: false
  });
  const actor = makeActor({ items: [spell, weapon] });

  await api.apply(actor, [
    {
      op: "move",
      uuid: spell.uuid,
      container: "hotbar",
      index: 2,
      slot: "4-2"
    },
    {
      op: "move",
      uuid: weapon.uuid,
      container: "weapon",
      index: 2,
      slot: "1-0"
    }
  ]);

  const ineligible = await api.read(actor);
  assert.equal(placementFor(ineligible, spell.uuid), null);
  assert.equal(placementFor(ineligible, weapon.uuid), null);
  assert.equal(entriesFor(ineligible.effective, "spells").length, 0);
  assert.equal(entriesFor(ineligible.effective, "weapons").length, 0);
  assert.equal(
    ineligible.diagnostics.filter((entry) => entry.code === "PLACEMENT_INELIGIBLE").length,
    2
  );
  assert.deepEqual(
    actor.flags["bg3-inspired-hotbar"].hudLayout.placements.map((entry) => entry.uuid).sort(),
    [spell.uuid, weapon.uuid].sort()
  );

  spell.system.prepared = 1;
  weapon.system.equipped = true;
  const eligible = await api.read(actor);
  assert.deepEqual(placementFor(eligible, spell.uuid), {
    container: "hotbar",
    index: 2,
    slot: "4-2"
  });
  assert.deepEqual(placementFor(eligible, weapon.uuid), {
    container: "weapon",
    index: 2,
    slot: "1-0"
  });
  assert.deepEqual(entriesFor(eligible.effective, "spells").map((entry) => entry.uuid), [spell.uuid]);
  assert.deepEqual(entriesFor(eligible.effective, "weapons").map((entry) => entry.uuid), [weapon.uuid]);
  assert.ok(!eligible.diagnostics.some((entry) => entry.code === "PLACEMENT_INELIGIBLE"));
});

test("moving a hidden item unhides it in the same operation", async () => {
  const item = actionItem("alpha");
  const actor = makeActor({ items: [item] });

  await api.apply(actor, [{ op: "hide", uuid: item.uuid }]);
  const moved = await api.apply(actor, [{
    op: "move",
    uuid: item.uuid,
    container: "hotbar",
    index: 0,
    slot: "2-1"
  }]);

  assert.equal(moved.written, true);
  assert.equal(moved.diff.operations[0].hiddenBefore, true);
  assert.equal(moved.diff.operations[0].hiddenAfter, false);
  assert.deepEqual(actor.flags["bg3-inspired-hotbar"].hudLayout.hidden, []);
  const read = await api.read(actor);
  assert.equal(read.items.find((entry) => entry.uuid === item.uuid).hidden, false);
  assert.deepEqual(placementFor(read, item.uuid), {
    container: "hotbar",
    index: 0,
    slot: "2-1"
  });
});

test("a move cannot silently discard a stale placement that holds the target slot", async () => {
  const alpha = actionItem("alpha");
  const beta = actionItem("beta");
  const actor = makeActor({ items: [alpha, beta] });

  await api.apply(actor, [{
    op: "move",
    uuid: alpha.uuid,
    container: "hotbar",
    index: 2,
    slot: "4-2"
  }]);
  actor.items = actor.items.filter((item) => item.uuid !== alpha.uuid);
  const before = JSON.stringify(actor.flags["bg3-inspired-hotbar"].hudLayout);

  await expectCode(api.apply(actor, [{
    op: "move",
    uuid: beta.uuid,
    container: "hotbar",
    index: 2,
    slot: "4-2"
  }]), "INVALID_OPERATION");
  assert.equal(JSON.stringify(actor.flags["bg3-inspired-hotbar"].hudLayout), before);
});
