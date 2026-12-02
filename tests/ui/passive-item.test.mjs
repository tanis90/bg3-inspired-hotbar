import test from "node:test";
import assert from "node:assert/strict";

import { isPassiveItem, rawIsPassiveItem } from "../../scripts/ui/passive-item.js";

const feat = (activities = {}, activation = { type: "none" }) => ({
    type: "feat",
    system: { activities, activation },
});

test("feat with activities whose activation is none is passive", () => {
    const item = feat({
        a: { activation: { type: "none" } },
        b: { activation: { type: "" } },
    });
    assert.equal(rawIsPassiveItem(item), true);
    assert.equal(isPassiveItem(item), true);
});

test("feat with any active activity is not passive", () => {
    const item = feat({
        a: { activation: { type: "none" } },
        b: { activation: { type: "action" } },
    });
    assert.equal(rawIsPassiveItem(item), false);
    assert.equal(isPassiveItem(item), false);
});

test("feat with no activities and legacy activation none is passive", () => {
    assert.equal(rawIsPassiveItem(feat({}, { type: "none" })), true);
    assert.equal(rawIsPassiveItem(feat({}, { type: "action" })), false);
});

test("normalized core items are accepted", () => {
    assert.equal(rawIsPassiveItem({ itemType: "feat", hasActiveActivation: false }), true);
    assert.equal(rawIsPassiveItem({ itemType: "feat", hasActiveActivation: true }), false);
    assert.equal(rawIsPassiveItem({ itemType: "spell" }), false);
});

test("Foundry Collection-like activities are inspected", () => {
    const activities = {
        values() {
            return [{ activation: { type: "none" } }][Symbol.iterator]();
        },
    };
    assert.equal(isPassiveItem({ type: "feat", system: { activities, activation: { type: "none" } } }), true);
});
