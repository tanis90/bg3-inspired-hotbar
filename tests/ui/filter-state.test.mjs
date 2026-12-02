import test from "node:test";
import assert from "node:assert/strict";

import {
    applyFilterStateToElements,
    cellFilterFlags,
    collectFilterElements,
    matchesCellFilter,
} from "../../scripts/ui/filter-state.js";

function fakeElement(dataset, classes = []) {
    const classSet = new Set(classes);
    return {
        dataset: { ...dataset },
        classList: {
            toggle(name, value) {
                if (value) classSet.add(name);
                else classSet.delete(name);
            },
            contains(name) { return classSet.has(name); },
        },
        classes: classSet,
    };
}

const action = { id: "action", data: { id: "action" } };
const bonus = { id: "bonus", data: { id: "bonus" } };
const reaction = { id: "reaction", data: { id: "reaction" } };
const filters = [action, bonus, reaction];

test("weapon cells with structured activationTypes are highlighted like hotbar cells", () => {
    const hotbar = fakeElement({ actionType: "action", activationTypes: "" });
    const weapon = fakeElement({ actionType: "bonus", activationTypes: "bonus" });
    const count = applyFilterStateToElements([hotbar, weapon], {
        filters,
        used: [],
        highlighted: bonus,
    });

    assert.equal(count, 2);
    assert.equal(hotbar.dataset.highlight, "excluded");
    assert.equal(weapon.dataset.highlight, "highlight");
});

test("collecting from real grid cell maps includes both hotbar and weapon grids", () => {
    const hotbarCell = fakeElement({ actionType: "action", activationTypes: "action" }, ["has-item"]);
    const weaponCell = fakeElement({ actionType: "bonus", activationTypes: "bonus" }, ["has-item"]);
    const emptyCell = fakeElement({}, []);
    const grids = [
        { cells: new Map([["0-0", { element: hotbarCell }], ["1-0", { element: emptyCell }]]) },
        { cells: new Map([["0-0", { element: weaponCell }]]) },
    ];
    assert.deepEqual(collectFilterElements(grids), [hotbarCell, weaponCell]);
});

test("multiple activities match once and do not duplicate a cell", () => {
    const mixed = fakeElement({ actionType: "action", activationTypes: "action,bonus,reaction" });
    const count = applyFilterStateToElements([mixed], {
        filters,
        used: [],
        highlighted: bonus,
    });
    assert.equal(count, 1);
    assert.equal(mixed.dataset.highlight, "highlight");

    const flags = cellFilterFlags({
        filters,
        used: [],
        highlighted: bonus,
        dataset: mixed.dataset,
    });
    assert.deepEqual(flags, { isUsed: false, isHighlighted: true, highlight: "highlight" });
});

test("re-applying after a weapon grid rebuild restores marks on replacement cells", () => {
    const oldWeapon = fakeElement({ actionType: "bonus", activationTypes: "bonus" }, ["used"]);
    oldWeapon.dataset.highlight = "excluded";

    const replacement = fakeElement({ actionType: "bonus", activationTypes: "bonus" }, ["has-item"]);
    applyFilterStateToElements([replacement], {
        filters,
        used: [],
        highlighted: bonus,
    });
    assert.equal(replacement.dataset.highlight, "highlight");
    assert.equal(replacement.classList.contains("used"), false);
});

test("used filters and multi-activity cells keep excluded state", () => {
    const mixed = fakeElement({ actionType: "action", activationTypes: "action,bonus" });
    applyFilterStateToElements([mixed], {
        filters,
        used: [action],
        highlighted: bonus,
    });
    assert.equal(mixed.classList.contains("used"), true);
    assert.equal(mixed.dataset.highlight, "excluded");
});

test("slot-level spell filters compare level/preparation instead of action type", () => {
    assert.equal(matchesCellFilter({ id: "spell", level: 3 }, { level: "3" }), true);
    assert.equal(matchesCellFilter({ id: "spell", level: 2 }, { level: "3" }), false);
    assert.equal(matchesCellFilter({ id: "spell", isPact: true }, { preparationMode: "pact" }), true);
    assert.equal(matchesCellFilter({ id: "feature" }, { itemType: "feat" }), true);
});
