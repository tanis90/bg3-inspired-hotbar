import test from "node:test";
import assert from "node:assert/strict";

import { createLayoutApi } from "../../scripts/layout/index.js";
import { activities, entriesFor, makeActor, makeItem, placementFor } from "./fixtures.js";

const api = createLayoutApi();

test("activation types come from activities first, legacy activation is a fallback, and multi-activity items keep every type", async () => {
  const actor = makeActor({
    items: [
      makeItem("versatile-strike", "feat", "Versatile Strike", {
        identifier: "versatile-strike",
        activities: activities(
          { id: "a", type: "attack", activation: { type: "action" } },
          { id: "b", type: "utility", activation: { type: "bonus" } }
        )
      }),
      makeItem("legacy-bonus", "feat", "Legacy Bonus", {
        identifier: "legacy-bonus",
        activation: { type: "bonus" }
      }),
      makeItem("legacy-action", "feat", "Legacy Action", {
        identifier: "legacy-action",
        activation: { type: "action" },
        activities: activities({ id: "off", type: "utility", activation: { type: "none" } })
      }),
      makeItem("special-strike", "feat", "Special Strike", {
        identifier: "special-strike",
        activities: activities({ id: "special", type: "utility", activation: { type: "special" } })
      }),
      makeItem("riposte", "feat", "Riposte", {
        identifier: "riposte",
        activities: activities({ id: "counter", type: "attack", activation: { type: "reaction" } })
      }),
      makeItem("alert", "feat", "Alert", { identifier: "alert" }),
      makeItem("stonecunning", "feat", "Stonecunning", {
        identifier: "stonecunning",
        activities: activities({ id: "none", type: "utility", activation: { type: "none" } })
      }),
      makeItem("mystery-charm", "mystery", "Mystery Charm", {
        identifier: "mystery-charm",
        activities: activities({ id: "use", type: "utility", activation: { type: "action" } })
      }),
      makeItem("old-loot", "loot", "Old Loot", { identifier: "old-loot" })
    ]
  });

  const result = await api.read(actor);

  const versatile = result.items.find((item) => item.uuid.endsWith("versatile-strike"));
  assert.equal(versatile.section, "actions");
  assert.deepEqual(versatile.activationTypes, ["action", "bonus"]);
  assert.equal(versatile.activityUuids.length, 2);
  assert.ok(versatile.reasons.includes("MULTIPLE_ACTIVITIES"));
  assert.ok(versatile.reasons.includes("MULTIPLE_ACTIVATION_TYPES"));
  assert.equal(versatile.activityUuid, "Actor.test.Item.versatile-strike.Activity.a");

  const legacyBonus = result.items.find((item) => item.uuid.endsWith("legacy-bonus"));
  assert.equal(legacyBonus.section, "bonus");
  assert.deepEqual(legacyBonus.activationTypes, ["bonus"]);
  assert.ok(legacyBonus.reasons.includes("LEGACY_ACTIVATION"));

  const legacyAction = result.items.find((item) => item.uuid.endsWith("legacy-action"));
  assert.equal(legacyAction.section, "actions");
  assert.deepEqual(legacyAction.activationTypes, ["action"]);
  assert.ok(legacyAction.reasons.includes("LEGACY_ACTIVATION"));

  const special = result.items.find((item) => item.uuid.endsWith("special-strike"));
  assert.equal(special.section, "actions");
  assert.ok(special.reasons.includes("ACTIVATION_TYPE_FALLBACK"));

  const riposte = result.items.find((item) => item.uuid.endsWith("riposte"));
  assert.equal(riposte.section, "reactions");
  assert.equal(placementFor(result, riposte.uuid).slot, "0-1");

  const alert = result.items.find((item) => item.uuid.endsWith("alert"));
  assert.equal(alert.section, "passives");
  assert.equal(alert.placeable, false);

  const stonecunning = result.items.find((item) => item.uuid.endsWith("stonecunning"));
  assert.equal(stonecunning.section, "passives");
  assert.ok(stonecunning.reasons.includes("PASSIVE_FEATURE"));

  const mystery = result.items.find((item) => item.uuid.endsWith("mystery-charm"));
  assert.equal(mystery.section, "actions");
  assert.ok(mystery.reasons.includes("UNKNOWN_ITEM_TYPE_FALLBACK"));
  assert.notEqual(mystery.placement, null);

  const loot = result.items.find((item) => item.uuid.endsWith("old-loot"));
  assert.equal(loot.section, "other");
  assert.equal(loot.placement, null);
  assert.ok(loot.reasons.includes("NOT_ACTIONABLE"));
  assert.equal(result.items.length, 9);

  assert.deepEqual(
    entriesFor(result.effective, "actions").map((entry) => entry.uuid),
    [
      "Actor.test.Item.legacy-action",
      "Actor.test.Item.mystery-charm",
      "Actor.test.Item.special-strike",
      "Actor.test.Item.versatile-strike"
    ]
  );
  assert.deepEqual(entriesFor(result.effective, "bonus").map((entry) => entry.uuid), [
    "Actor.test.Item.legacy-bonus"
  ]);
  assert.deepEqual(entriesFor(result.effective, "reactions").map((entry) => entry.uuid), [
    "Actor.test.Item.riposte"
  ]);
  assert.equal(entriesFor(result.effective, "passives").length, 2);
  assert.deepEqual(actor.writes, []);
});
