import test from "node:test";
import assert from "node:assert/strict";

import { buildLayoutOperations } from "../../scripts/ui/layout-diff.js";

const owned = ["Actor.a.Item.one", "Actor.a.Item.two", "Actor.a.Item.three"];

test("no operations when rendered locations match the committed projection", () => {
    const locations = [{ uuid: "Actor.a.Item.one", container: "hotbar", index: 0, slot: "0-0" }];
    const committed = { "Actor.a.Item.one": [{ container: "hotbar", index: 0, slot: "0-0" }] };
    assert.deepEqual(buildLayoutOperations({ locations, committed, actorUuids: owned }), []);
});

test("moving a cell emits exactly one move", () => {
    const locations = [{ uuid: "Actor.a.Item.one", container: "hotbar", index: 1, slot: "2-1" }];
    const committed = { "Actor.a.Item.one": [{ container: "hotbar", index: 0, slot: "0-0" }] };
    assert.deepEqual(buildLayoutOperations({ locations, committed, actorUuids: owned }), [{
        op: "move",
        uuid: "Actor.a.Item.one",
        container: "hotbar",
        index: 1,
        slot: "2-1",
    }]);
});

test("removing the last cell emits hide", () => {
    const committed = { "Actor.a.Item.one": [{ container: "hotbar", index: 0, slot: "0-0" }] };
    assert.deepEqual(buildLayoutOperations({ locations: [], committed, actorUuids: owned }), [
        { op: "hide", uuid: "Actor.a.Item.one" },
    ]);
});

test("dragging an item in from the sheet emits a move", () => {
    const locations = [{ uuid: "Actor.a.Item.two", container: "weapon", index: 1, slot: "1-0" }];
    assert.deepEqual(buildLayoutOperations({ locations, committed: {}, actorUuids: owned }), [{
        op: "move",
        uuid: "Actor.a.Item.two",
        container: "weapon",
        index: 1,
        slot: "1-0",
    }]);
});

test("macros and other non-Actor uuids are never persisted", () => {
    const locations = [{ uuid: "Macro.abc", container: "hotbar", index: 0, slot: "0-0" }];
    assert.deepEqual(buildLayoutOperations({ locations, committed: {}, actorUuids: owned }), []);
});

test("combat-only placements are not persisted", () => {
    const locations = [{ uuid: "Actor.a.Item.three", container: "combat", index: 0, slot: "0-0" }];
    assert.deepEqual(buildLayoutOperations({ locations, committed: {}, actorUuids: owned }), []);
});

test("out-of-bounds slots are skipped instead of producing an invalid operation", () => {
    const locations = [{ uuid: "Actor.a.Item.one", container: "hotbar", index: 0, slot: "0-3" }];
    assert.deepEqual(buildLayoutOperations({
        locations,
        committed: {},
        actorUuids: owned,
        isPersistable: () => false,
    }), []);
});

test("duplicate weapon-set placement keeps the first persisted location", () => {
    const locations = [
        { uuid: "Actor.a.Item.one", container: "weapon", index: 1, slot: "0-0" },
        { uuid: "Actor.a.Item.one", container: "weapon", index: 2, slot: "0-0" },
    ];
    assert.deepEqual(buildLayoutOperations({ locations, committed: {}, actorUuids: owned }), [{
        op: "move",
        uuid: "Actor.a.Item.one",
        container: "weapon",
        index: 1,
        slot: "0-0",
    }]);
});
