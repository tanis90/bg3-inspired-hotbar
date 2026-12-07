import test from "node:test";
import assert from "node:assert/strict";

import { applyCellState } from "../../scripts/ui/cell-state.js";

function fakeElement() {
    const classes = new Set();
    return {
        dataset: {},
        classList: {
            add: (value) => classes.add(value),
            remove: (value) => classes.delete(value),
            contains: (value) => classes.has(value),
        },
        style: {
            values: new Map(),
            setProperty(name, value) { this.values.set(name, value); },
            removeProperty(name) { this.values.delete(name); },
            getPropertyValue(name) { return this.values.get(name) ?? ""; },
        },
    };
}

test("reusing a pact spell cell for a weapon clears spell-only state", () => {
    const element = fakeElement();
    const parent = fakeElement();

    applyCellState({
        element,
        parentElement: parent,
        itemData: {
            uuid: "Actor.a.Item.pact",
            type: "spell",
            system: { method: "pact", level: 3, preparation: { mode: "pact" } },
        },
        activationTypes: ["bonus"],
    });
    assert.equal(element.dataset.preparationMode, "pact");
    assert.equal(element.dataset.level, "3");
    assert.equal(element.dataset.itemType, "spell");

    applyCellState({
        element,
        parentElement: parent,
        itemData: {
            uuid: "Actor.a.Item.sword",
            type: "weapon",
            img: "sword.png",
            system: { activation: { type: "action" } },
        },
        activationTypes: ["action"],
        twoHandedBackground: "url(/sword.png)",
    });

    assert.equal(element.dataset.preparationMode, undefined);
    assert.equal(element.dataset.level, undefined);
    assert.equal(element.dataset.featType, undefined);
    assert.equal(element.dataset.itemType, "weapon");
    assert.equal(element.dataset.actionType, "action");
    assert.equal(element.dataset.activationTypes, "action");
    assert.equal(element.classList.contains("has-2h"), true);
    assert.equal(parent.style.getPropertyValue("--bg-2h"), "url(/sword.png)");
});

test("switching from a 2H weapon to a one-handed/feat item removes parent 2H state", () => {
    const element = fakeElement();
    const parent = fakeElement();

    applyCellState({
        element,
        parentElement: parent,
        itemData: { uuid: "a", type: "weapon", system: {} },
        twoHandedBackground: "url(/greatsword.png)",
    });
    assert.equal(element.classList.contains("has-2h"), true);
    assert.ok(parent.style.getPropertyValue("--bg-2h"));

    applyCellState({
        element,
        parentElement: parent,
        itemData: { uuid: "b", type: "feat", system: { type: { value: "class" } } },
        activationTypes: ["action"],
    });
    assert.equal(element.classList.contains("has-2h"), false);
    assert.equal(parent.style.getPropertyValue("--bg-2h"), "");
    assert.equal(element.dataset.featType, "class");
    assert.equal(element.dataset.preparationMode, undefined);
    assert.equal(element.dataset.level, undefined);
});

test("clearing an empty cell removes id/type/activation/preparation metadata", () => {
    const element = fakeElement();
    const parent = fakeElement();
    applyCellState({
        element,
        parentElement: parent,
        itemData: { uuid: "a", type: "spell", system: { method: "prepared", level: 2 } },
        activationTypes: ["action"],
        twoHandedBackground: "url(/x.png)",
    });

    applyCellState({ element, parentElement: parent, itemData: null });
    assert.deepEqual(element.dataset, {});
    assert.equal(element.classList.contains("has-2h"), false);
    assert.equal(parent.style.getPropertyValue("--bg-2h"), "");
});
