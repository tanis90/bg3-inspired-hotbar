import test from "node:test";
import assert from "node:assert/strict";

import { createLayoutApi } from "../../scripts/layout/index.js";
import { activities, entriesFor, makeActor, makeItem, placementFor } from "./fixtures.js";

const api = createLayoutApi();

test("NPC: multiattack and signature actions lead; weapons form one attack group; statblock spells ignore preparation", async () => {
  const actor = makeActor({
    type: "npc",
    name: "Troll",
    items: [
      makeItem("multiattack", "feat", "Multiattack", { identifier: "multiattack" }),
      makeItem("signature-slam", "feat", "Signature Slam", {
        identifier: "signature-slam",
        activities: activities({ id: "slam", type: "attack", activation: { type: "action" } })
      }),
      makeItem("claw", "weapon", "Claw", { identifier: "claw", equipped: false }),
      makeItem("bite", "weapon", "Bite", { identifier: "bite", equipped: false }),
      makeItem("fireball", "spell", "Fireball", {
        identifier: "fireball",
        level: 3,
        prepared: 0,
        method: "innate"
      }),
      makeItem("hold-person", "spell", "Hold Person", {
        identifier: "hold-person",
        level: 2,
        prepared: 0,
        method: "prepared"
      }),
      makeItem("alert", "feat", "Alert", { identifier: "alert" })
    ]
  });

  const result = await api.read(actor);

  assert.deepEqual(result.effective.sections.map((section) => section.id), [
    "multiattack",
    "signature",
    "attacks",
    "spells",
    "passives"
  ]);
  assert.equal(placementFor(result, "Actor.test.Item.multiattack").slot, "0-0");
  assert.equal(placementFor(result, "Actor.test.Item.signature-slam").slot, "1-0");
  assert.deepEqual(
    entriesFor(result.effective, "attacks").map((entry) => entry.uuid),
    ["Actor.test.Item.bite", "Actor.test.Item.claw"]
  );
  assert.equal(placementFor(result, "Actor.test.Item.bite").slot, "2-0");
  assert.equal(placementFor(result, "Actor.test.Item.claw").slot, "3-0");

  const spells = entriesFor(result.effective, "spells");
  assert.deepEqual(spells.map((entry) => entry.uuid), [
    "Actor.test.Item.fireball",
    "Actor.test.Item.hold-person"
  ]);
  assert.equal(spells[0].slot, "4-0");
  assert.equal(spells[1].slot, "0-1");

  for (const uuid of ["Actor.test.Item.fireball", "Actor.test.Item.hold-person"]) {
    const item = result.items.find((entry) => entry.uuid === uuid);
    assert.ok(item.reasons.includes("NPC_STATBLOCK_SPELL"));
    assert.notEqual(item.placement, null);
  }
  const multiattack = result.items.find((item) => item.uuid.endsWith("multiattack"));
  assert.ok(multiattack.reasons.includes("NPC_MULTIATTACK"));
  const signature = result.items.find((item) => item.uuid.endsWith("signature-slam"));
  assert.ok(signature.reasons.includes("NPC_SIGNATURE_ACTION"));
  for (const uuid of ["Actor.test.Item.bite", "Actor.test.Item.claw"]) {
    const item = result.items.find((entry) => entry.uuid === uuid);
    assert.ok(item.reasons.includes("NPC_ATTACK_GROUP"));
  }

  assert.deepEqual(actor.writes, []);
});

test("NPC name fallback only applies when identifier is absent", async () => {
  const actor = makeActor({
    type: "npc",
    items: [
      makeItem("multiattack", "feat", "Multiattack", {}),
      makeItem("signature", "feat", "Signature Slam", {}),
      makeItem("fake", "feat", "Multiattack Training", { identifier: "battle-training" })
    ]
  });

  const result = await api.read(actor);
  const multiattack = result.items.find((item) => item.uuid.endsWith("Item.multiattack"));
  const signature = result.items.find((item) => item.uuid.endsWith("Item.signature"));
  const fake = result.items.find((item) => item.uuid.endsWith("Item.fake"));

  assert.equal(multiattack.section, "multiattack");
  assert.equal(signature.section, "signature");
  assert.equal(fake.section, "passives");
});
