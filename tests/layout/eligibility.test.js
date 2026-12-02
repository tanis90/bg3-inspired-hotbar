import test from "node:test";
import assert from "node:assert/strict";

import { createLayoutApi } from "../../scripts/layout/index.js";
import { entriesFor, makeActor, makeItem, placementFor } from "./fixtures.js";

const api = createLayoutApi();

function consumable(id, quantity, extra = {}) {
  const system = {
    identifier: id,
    ...extra
  };
  if (quantity !== undefined) system.quantity = quantity;
  return makeItem(id, "consumable", id, system);
}

function itemFor(result, uuid) {
  return result.items.find((item) => item.uuid === uuid);
}

test("quantity = 0 consumables stay in items but never become default or overflow candidates", async () => {
  const empty = consumable("potion-empty", 0);
  const emptyActive = consumable("potion-empty-active", 0, {
    activation: { type: "action" }
  });
  const positive = consumable("potion-positive", 1);
  const missing = consumable("potion-missing", undefined);
  const actor = makeActor({ items: [empty, emptyActive, positive, missing] });

  const result = await api.read(actor);
  assert.equal(result.items.length, 4);

  const emptyItem = itemFor(result, empty.uuid);
  assert.equal(emptyItem.placeable, false);
  assert.equal(emptyItem.placement, null);
  assert.equal(emptyItem.available, false);
  assert.ok(emptyItem.reasons.includes("QUANTITY_DEPLETED"));
  assert.ok(emptyItem.reasons.includes("NO_ACTIVE_ACTIVATION_FALLBACK"));

  const emptyActiveItem = itemFor(result, emptyActive.uuid);
  assert.equal(emptyActiveItem.placeable, false);
  assert.equal(emptyActiveItem.placement, null);
  assert.ok(emptyActiveItem.reasons.includes("QUANTITY_DEPLETED"));

  const positiveItem = itemFor(result, positive.uuid);
  assert.equal(positiveItem.placeable, true);
  assert.equal(positiveItem.available, true);
  assert.notEqual(positiveItem.placement, null);

  const missingItem = itemFor(result, missing.uuid);
  assert.equal(missingItem.quantity, null);
  assert.equal(missingItem.placeable, true);
  assert.notEqual(missingItem.placement, null);

  const actionUuids = entriesFor(result.effective, "actions").map((entry) => entry.uuid);
  assert.deepEqual(actionUuids, [missing.uuid, positive.uuid]);
  assert.ok(!result.effective.overflow.hotbar.entries.some((entry) => entry.uuid === empty.uuid));
  assert.ok(!result.effective.overflow.hotbar.entries.some((entry) => entry.uuid === emptyActive.uuid));
  assert.deepEqual(actor.writes, []);
});

test("NPC follows the same quantity eligibility rule", async () => {
  const empty = consumable("npc-potion-empty", 0);
  const actor = makeActor({ type: "npc", items: [empty] });

  const result = await api.read(actor);
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].placement, null);
  assert.equal(result.items[0].placeable, false);
  assert.ok(result.items[0].reasons.includes("QUANTITY_DEPLETED"));
  assert.deepEqual(result.effective.overflow.hotbar.entries, []);
});

test("pinned depleted consumables obey eligibility and recover their slot with quantity", async () => {
  const potion = consumable("potion-pin", 0);
  const actor = makeActor({ items: [potion] });

  await api.apply(actor, [{
    op: "move",
    uuid: potion.uuid,
    container: "hotbar",
    index: 2,
    slot: "4-2"
  }]);

  let read = await api.read(actor);
  assert.equal(placementFor(read, potion.uuid), null);
  assert.deepEqual(actor.flags["bg3-inspired-hotbar"].hudLayout.placements, [{
    uuid: potion.uuid,
    container: "hotbar",
    index: 2,
    slot: "4-2"
  }]);
  assert.ok(read.diagnostics.some((entry) => entry.code === "PLACEMENT_INELIGIBLE"));
  assert.equal(entriesFor(read.effective, "actions").length, 0);

  potion.system.quantity = 1;
  read = await api.read(actor);
  assert.deepEqual(placementFor(read, potion.uuid), {
    container: "hotbar",
    index: 2,
    slot: "4-2"
  });
  assert.deepEqual(entriesFor(read.effective, "actions").map((entry) => entry.uuid), [potion.uuid]);

  potion.system.quantity = 0;
  read = await api.read(actor);
  assert.equal(placementFor(read, potion.uuid), null);
  assert.deepEqual(actor.flags["bg3-inspired-hotbar"].hudLayout.placements, [{
    uuid: potion.uuid,
    container: "hotbar",
    index: 2,
    slot: "4-2"
  }]);

  potion.system.quantity = 1;
  read = await api.read(actor);
  assert.deepEqual(placementFor(read, potion.uuid), {
    container: "hotbar",
    index: 2,
    slot: "4-2"
  });
});

test("hidden depleted consumables stay hidden and recover normal placement after quantity and unhide", async () => {
  const potion = consumable("potion-hidden", 0);
  const actor = makeActor({ items: [potion] });

  await api.apply(actor, [{ op: "hide", uuid: potion.uuid }]);
  let read = await api.read(actor);
  assert.equal(read.items[0].hidden, true);
  assert.deepEqual(read.effective.hidden, [potion.uuid]);

  potion.system.quantity = 1;
  read = await api.read(actor);
  assert.equal(read.items[0].hidden, true);
  assert.equal(entriesFor(read.effective, "actions").length, 0);

  await api.apply(actor, [{ op: "unhide", uuid: potion.uuid }]);
  read = await api.read(actor);
  assert.equal(read.items[0].hidden, false);
  assert.notEqual(placementFor(read, potion.uuid), null);
  assert.deepEqual(entriesFor(read.effective, "actions").map((entry) => entry.uuid), [potion.uuid]);
});

test("uses-depleted non-consumable actions remain placeable and grey instead of being filtered", async () => {
  const feat = makeItem("last-stand", "feat", "Last Stand", {
    identifier: "last-stand",
    activation: { type: "action" },
    uses: { max: 1, spent: 1, value: 0 }
  });
  const actor = makeActor({ items: [feat] });

  const result = await api.read(actor);
  const item = itemFor(result, feat.uuid);
  assert.equal(item.available, false);
  assert.ok(item.reasons.includes("USES_DEPLETED"));
  assert.ok(!item.reasons.includes("QUANTITY_DEPLETED"));
  assert.equal(item.placeable, true);
  assert.deepEqual(item.placement, {
    container: "hotbar",
    index: 0,
    slot: "0-0"
  });
  assert.deepEqual(entriesFor(result.effective, "actions").map((entry) => entry.uuid), [feat.uuid]);
  assert.equal(result.effective.overflow.hotbar.entries.length, 0);
  assert.deepEqual(actor.writes, []);
});
