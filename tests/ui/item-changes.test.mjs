import test from "node:test";
import assert from "node:assert/strict";

import {
    classifyActorChanges,
    classifyItemEvent,
    classifyItemEvents,
    flattenChangedPaths,
} from "../../scripts/ui/item-changes.js";

test("HP-only actor change is a resource refresh, not a layout derive", () => {
    const decision = classifyActorChanges({
        system: { attributes: { hp: { value: 5 } } },
    });
    assert.equal(decision.layoutChanged, false);
    assert.deepEqual(decision.resources, ["hp"]);
    assert.equal(decision.onlyResources, true);
});

test("spell slot and resource changes refresh their own components", () => {
    assert.deepEqual(
        classifyActorChanges({ system: { spells: { spell1: { value: 0 } } } }).resources,
        ["spells"]
    );
    assert.deepEqual(
        classifyActorChanges({ system: { resources: { ki: { value: 1 } } } }).resources,
        ["resources"]
    );
});

test("hudLayout flag changes trigger a layout sync", () => {
    const decision = classifyActorChanges({
        flags: { "bg3-inspired-hotbar": { hudLayout: { v: 1 } } },
    });
    assert.equal(decision.layoutChanged, true);
});

test("hudLayout deletion via -= key is detected", () => {
    const decision = classifyActorChanges({
        flags: { "bg3-inspired-hotbar": { "-=hudLayout": null } },
    });
    assert.equal(decision.layoutChanged, true);
});

test("uses-only item update is a badge patch, not a derive", () => {
    assert.equal(
        classifyItemEvent({
            kind: "update",
            item: { uuid: "Actor.a.Item.x" },
            changes: { system: { uses: { value: 2 } } },
        }).mode,
        "uses"
    );
});

test("quantity and uses.max stay in the uses path", () => {
    assert.equal(
        classifyItemEvent({ kind: "update", changes: { "system.quantity": 3 } }).mode,
        "uses"
    );
    assert.equal(
        classifyItemEvent({ kind: "update", changes: { system: { uses: { max: 4 } } } }).mode,
        "uses"
    );
});

test("name/image change is a cosmetic cell patch", () => {
    assert.equal(
        classifyItemEvent({ kind: "update", changes: { name: "New name", img: "x.png" } }).mode,
        "cosmetic"
    );
});

test("identifier changes are structural (multiattack/signature classification)", () => {
    assert.equal(
        classifyItemEvent({ kind: "update", changes: { system: { identifier: "multiattack" } } }).mode,
        "structural"
    );
});

test("preparation and equipment changes are structural", () => {
    assert.equal(
        classifyItemEvent({ kind: "update", changes: { system: { prepared: true } } }).mode,
        "structural"
    );
    assert.equal(
        classifyItemEvent({ kind: "update", changes: { system: { equipped: 1 } } }).mode,
        "structural"
    );
    assert.equal(
        classifyItemEvent({ kind: "update", changes: { system: { activities: { add: [] } } } }).mode,
        "structural"
    );
});

test("create/delete/actorItems always require a re-derive", () => {
    assert.equal(classifyItemEvent({ kind: "create" }).mode, "structural");
    assert.equal(classifyItemEvent({ kind: "delete" }).mode, "structural");
    assert.equal(classifyItemEvent({ kind: "actorItems" }).mode, "structural");
});

test("a mixed batch collapses to a single structural decision", () => {
    const decision = classifyItemEvents([
        { kind: "update", item: { uuid: "a" }, changes: { system: { uses: { value: 1 } } } },
        { kind: "update", item: { uuid: "b" }, changes: { name: "B" } },
        { kind: "update", item: { uuid: "c" }, changes: { system: { prepared: false } } },
    ]);
    assert.equal(decision.mode, "structural");
    assert.deepEqual(decision.uuids.sort(), ["a", "b", "c"]);
});

test("flattenChangedPaths handles dotted and nested update shapes", () => {
    assert.deepEqual(
        flattenChangedPaths({ "system.uses.value": 1, system: { equipped: 0 } }).sort(),
        ["system.equipped", "system.uses.value"]
    );
});
