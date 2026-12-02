import test from "node:test";
import assert from "node:assert/strict";

import { diffSlotMaps, normalizeSlotMap } from "../../scripts/ui/cell-diff.js";

test("diff reports only slots whose uuid changed", () => {
    const previous = {
        "0-0": { uuid: "a" },
        "1-0": { uuid: "b" },
        "2-0": { uuid: "c" },
    };
    const next = {
        "0-0": { uuid: "a" },
        "1-0": { uuid: "x" },
        "2-0": { uuid: "c" },
        "0-1": { uuid: "d" },
    };
    const diff = diffSlotMaps(previous, next);
    assert.deepEqual(diff.added, ["0-1"]);
    assert.deepEqual(diff.removed, []);
    assert.deepEqual(diff.changed, ["1-0"]);
    assert.deepEqual(diff.unchanged.sort(), ["0-0", "2-0"]);
    assert.deepEqual(diff.dirtySlots.sort(), ["0-1", "1-0"]);
});

test("removed slots are dirty but do not delete untouched cells", () => {
    const diff = diffSlotMaps(
        { "0-0": { uuid: "a" }, "1-0": { uuid: "b" } },
        { "0-0": { uuid: "a" } }
    );
    assert.deepEqual(diff.removed, ["1-0"]);
    assert.deepEqual(diff.unchanged, ["0-0"]);
    assert.deepEqual(diff.dirtySlots, ["1-0"]);
});

test("activityUuid changes count as a changed cell, not a second entry", () => {
    const diff = diffSlotMaps(
        { "0-0": { uuid: "a", activityUuid: "one" } },
        { "0-0": { uuid: "a", activityUuid: "two" } }
    );
    assert.deepEqual(diff.changed, ["0-0"]);
    assert.deepEqual(diff.added, []);
    assert.deepEqual(diff.removed, []);
});

test("normalizeSlotMap drops entries without a uuid", () => {
    assert.deepEqual(normalizeSlotMap({ "0-0": { uuid: "a" }, "1-0": {} }), { "0-0": { uuid: "a" } });
});

test("a keyed DOM stub preserves untouched cell nodes and focus", () => {
    const cells = new Map([
        ["0-0", { element: { id: "cell-0-0", focus: true }, renders: 0 }],
        ["1-0", { element: { id: "cell-1-0", focus: false }, renders: 0 }],
    ]);
    const previous = { "0-0": { uuid: "a" }, "1-0": { uuid: "b" } };
    const next = { "0-0": { uuid: "a" }, "1-0": { uuid: "c" } };
    const diff = diffSlotMaps(previous, next);
    for (const slot of diff.dirtySlots) {
        const cell = cells.get(slot);
        cell.renders += 1;
    }
    assert.equal(cells.get("0-0").renders, 0);
    assert.equal(cells.get("1-0").renders, 1);
    assert.equal(cells.get("0-0").element.focus, true);
});
