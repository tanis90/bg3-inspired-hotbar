import test from "node:test";
import assert from "node:assert/strict";

import { createLayoutApi } from "../../scripts/layout/index.js";
import { activities, entriesFor, makeActor, makeItem, placementFor } from "./fixtures.js";

const api = createLayoutApi();

test("PC fighter: equipped weapons, action/bonus/reaction, prepared spells, passives", async () => {
  const actor = makeActor({
    items: [
      makeItem("longsword", "weapon", "Longsword", {
        identifier: "longsword",
        equipped: true,
        activation: { type: "action" },
        activities: activities({ id: "attack", type: "attack", activation: { type: "action" } })
      }),
      makeItem("action-surge", "feat", "Action Surge", {
        identifier: "action-surge",
        activation: { type: "action" },
        activities: activities({ id: "surge", type: "utility", activation: { type: "action" } })
      }),
      makeItem("second-wind", "feat", "Second Wind", {
        identifier: "second-wind",
        activation: { type: "bonus" }
      }),
      makeItem("riposte", "feat", "Riposte", {
        identifier: "riposte",
        activation: { type: "reaction" },
        activities: activities({ id: "counter", type: "attack", activation: { type: "reaction" } })
      }),
      makeItem("fireball", "spell", "Fireball", {
        identifier: "fireball",
        level: 3,
        prepared: 1,
        method: "prepared",
        activation: { type: "action" },
        activities: activities({ id: "save", type: "save", activation: { type: "action" } })
      }),
      makeItem("shocking-grasp", "spell", "Shocking Grasp", {
        identifier: "shocking-grasp",
        level: 0,
        prepared: 0,
        method: "prepared",
        activation: { type: "action" }
      }),
      makeItem("mage-armor", "spell", "Mage Armor", {
        identifier: "mage-armor",
        level: 1,
        prepared: 0,
        method: "prepared",
        activation: { type: "action" }
      }),
      makeItem("alert", "feat", "Alert", {
        identifier: "alert"
      })
    ]
  });

  const result = await api.read(actor);

  assert.equal(result.actorUuid, "Actor.test");
  assert.equal(result.rulesVersion, 1);
  assert.equal(result.layout, null);
  assert.deepEqual(result.effective.sections.map((section) => section.id), [
    "weapons",
    "actions",
    "bonus",
    "reactions",
    "spells",
    "passives"
  ]);

  assert.deepEqual(placementFor(result, "Actor.test.Item.longsword"), {
    container: "weapon",
    index: 0,
    slot: "0-0"
  });
  assert.equal(placementFor(result, "Actor.test.Item.action-surge").slot, "0-0");
  assert.equal(placementFor(result, "Actor.test.Item.second-wind").slot, "1-0");
  assert.equal(placementFor(result, "Actor.test.Item.riposte").slot, "2-0");
  assert.equal(placementFor(result, "Actor.test.Item.fireball").slot, "3-0");
  assert.equal(placementFor(result, "Actor.test.Item.shocking-grasp").slot, "4-0");

  const mageArmor = result.items.find((item) => item.uuid.endsWith("mage-armor"));
  assert.equal(mageArmor.section, "spells");
  assert.equal(mageArmor.placement, null);
  assert.ok(mageArmor.reasons.includes("SPELL_UNPREPARED"));

  const alert = result.items.find((item) => item.uuid.endsWith("alert"));
  assert.equal(alert.section, "passives");
  assert.equal(alert.placement, null);
  assert.equal(alert.independent, true);
  assert.equal(entriesFor(result.effective, "passives").length, 1);
  assert.ok(result.effective.collapsed.some((section) => section.id === "other"));

  assert.deepEqual(actor.writes, []);
  const second = await api.read(actor);
  assert.equal(second.readState.signature, result.readState.signature);
  assert.deepEqual(actor.writes, []);
});

test("PC spellcaster: cantrips, prepared, innate and ritual spells are shown; unprepared prepared spells are diagnosed", async () => {
  const actor = makeActor({
    items: [
      makeItem("fire-bolt", "spell", "Fire Bolt", {
        identifier: "fire-bolt",
        level: 0,
        prepared: 0,
        method: "prepared"
      }),
      makeItem("misty-step", "spell", "Misty Step", {
        identifier: "misty-step",
        level: 2,
        prepared: 0,
        method: "innate"
      }),
      makeItem("shield", "spell", "Shield", {
        identifier: "shield",
        level: 1,
        prepared: 1,
        method: "prepared"
      }),
      makeItem("hold-person", "spell", "Hold Person", {
        identifier: "hold-person",
        level: 2,
        prepared: 0,
        method: "prepared"
      }),
      makeItem("detect-magic", "spell", "Detect Magic", {
        identifier: "detect-magic",
        level: 1,
        prepared: 0,
        method: "ritual"
      })
    ]
  });

  const result = await api.read(actor);
  const spells = entriesFor(result.effective, "spells");
  assert.deepEqual(spells.map((entry) => entry.uuid), [
    "Actor.test.Item.detect-magic",
    "Actor.test.Item.fire-bolt",
    "Actor.test.Item.misty-step",
    "Actor.test.Item.shield"
  ]);
  assert.equal(spells[0].slot, "0-0");
  assert.equal(spells[3].slot, "3-0");

  const unprepared = result.items.find((item) => item.uuid.endsWith("hold-person"));
  assert.equal(unprepared.placement, null);
  assert.equal(unprepared.section, "spells");
  assert.ok(unprepared.reasons.includes("SPELL_UNPREPARED"));

  assert.deepEqual(actor.writes, []);
});
