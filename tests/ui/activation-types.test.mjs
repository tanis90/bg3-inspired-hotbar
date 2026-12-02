import test from "node:test";
import assert from "node:assert/strict";

import { collectActivationTypes } from "../../scripts/ui/activation-types.js";

test("collects all activity activation types once", () => {
    const item = {
        system: {
            activities: new Map([
                ["a", { activation: { type: "action" } }],
                ["b", { activation: { type: "bonus" } }],
                ["c", { activation: { type: "action" } }],
                ["d", { activation: { type: "reaction" } }],
            ]),
        },
    };
    assert.deepEqual(collectActivationTypes(item), ["action", "bonus", "reaction"]);
});

test("falls back to legacy activation and ignores none", () => {
    assert.deepEqual(collectActivationTypes({ system: { activation: { type: "bonus" } } }), ["bonus"]);
    assert.deepEqual(collectActivationTypes({ system: { activation: { type: "none" } } }), []);
    assert.deepEqual(collectActivationTypes({}), []);
});

test("accepts Foundry Collection-like values()", () => {
    const collection = {
        values() {
            return [{ activation: { type: "reaction" } }][Symbol.iterator]();
        },
    };
    assert.deepEqual(collectActivationTypes({ system: { activities: collection } }), ["reaction"]);
});
