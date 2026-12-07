import test from "node:test";
import assert from "node:assert/strict";

import { createLayoutApi } from "../../scripts/layout/index.js";
import { makeActor, makeItem } from "./fixtures.js";

const api = createLayoutApi();

test("full hotbar overflows without truncating items", async () => {
  const items = Array.from({ length: 48 }, (_, index) => {
    const suffix = String(index).padStart(2, "0");
    return makeItem(`action-${suffix}`, "feat", `Action ${suffix}`, {
      identifier: `action-${suffix}`,
      activities: {
        [`activity-${suffix}`]: {
          _id: `activity-${suffix}`,
          type: "utility",
          activation: { type: "action" }
        }
      }
    });
  });
  const actor = makeActor({ items });

  const result = await api.read(actor);
  const actions = result.effective.sections.find((section) => section.id === "actions");
  assert.equal(actions.entries.length, 45);
  assert.equal(result.items.length, 48);
  assert.equal(result.effective.overflow.hotbar.capacity, 45);
  assert.equal(result.effective.overflow.hotbar.used, 45);
  assert.equal(result.effective.overflow.hotbar.entries.length, 3);
  assert.deepEqual(
    result.effective.overflow.hotbar.entries.map((entry) => entry.uuid),
    [
      "Actor.test.Item.action-45",
      "Actor.test.Item.action-46",
      "Actor.test.Item.action-47"
    ]
  );
  assert.ok(result.effective.overflow.hotbar.entries.every((entry) => entry.reasons.includes("HOTBAR_FULL")));
  assert.equal(result.items.filter((item) => item.placement === null).length, 3);
  assert.deepEqual(actor.writes, []);
});

test("depleted uses grey an item in place instead of reordering it", async () => {
  const actor = makeActor({
    items: [
      makeItem("alpha", "feat", "Alpha", {
        identifier: "alpha",
        activation: { type: "action" },
        uses: { max: 2, spent: 2, value: 0 }
      }),
      makeItem("beta", "feat", "Beta", {
        identifier: "beta",
        activation: { type: "action" },
        uses: { max: 2, spent: 0, value: 2 }
      })
    ]
  });

  const result = await api.read(actor);
  const alpha = result.items.find((item) => item.uuid.endsWith("Item.alpha"));
  const beta = result.items.find((item) => item.uuid.endsWith("Item.beta"));
  assert.equal(alpha.available, false);
  assert.ok(alpha.reasons.includes("USES_DEPLETED"));
  assert.deepEqual(alpha.placement, { container: "hotbar", index: 0, slot: "0-0" });
  assert.deepEqual(beta.placement, { container: "hotbar", index: 0, slot: "1-0" });
  assert.deepEqual(
    result.effective.sections.find((section) => section.id === "actions").entries.map((entry) => entry.uuid),
    ["Actor.test.Item.alpha", "Actor.test.Item.beta"]
  );
});

test("item input order and repeated reads produce a stable projection and signature", async () => {
  const items = [
    makeItem("zulu", "feat", "Zulu", { identifier: "zulu", activation: { type: "action" } }),
    makeItem("alpha", "feat", "Alpha", { identifier: "alpha", activation: { type: "bonus" } }),
    makeItem("mike", "spell", "Mike", { identifier: "mike", level: 1, prepared: 1, method: "prepared" })
  ];
  const actor = makeActor({ items });

  const first = await api.read(actor);
  actor.items.reverse();
  const second = await api.read(actor);
  assert.equal(first.readState.signature, second.readState.signature);
  assert.deepEqual(first.effective.placements, second.effective.placements);
  assert.deepEqual(actor.writes, []);
});
