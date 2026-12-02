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

test("remote JSON Patch add for hudLayout is recognized", () => {
    const decision = classifyActorChanges([
        { op: "add", path: "/foundry/flags/bg3-inspired-hotbar/hudLayout/placements/0/uuid", value: "Actor.a.Item.x" },
    ]);
    assert.equal(decision.patch, true);
    assert.equal(decision.layoutChanged, true);
    assert.equal(decision.itemSummary, false);
    assert.equal(decision.onlyResources, false);
});

test("remote JSON Patch remove for hudLayout is recognized", () => {
    assert.equal(classifyActorChanges([
        { op: "remove", path: "/foundry/flags/bg3-inspired-hotbar/hudLayout" },
    ]).layoutChanged, true);
});

test("remote item add/replace and item collection patches require a derive", () => {
    assert.equal(classifyActorChanges([
        { op: "add", path: "/foundry/items/-", value: { _id: "new", type: "feat" } },
    ]).itemSummary, true);

    assert.equal(classifyActorChanges([
        { op: "replace", path: "/foundry/items/3", value: { _id: "replaced", type: "feat" } },
    ]).itemSummary, true);

    assert.equal(classifyActorChanges([
        { op: "add", path: "/foundry/items", value: [{ _id: "a" }, { _id: "b" }] },
    ]).itemSummary, true);
});

test("remote item identifier/activities/equipment patches are structural", () => {
    for (const path of [
        "/foundry/items/2/system/identifier",
        "/foundry/items/2/system/activities/add",
        "/foundry/items/2/system/equipped",
        "/foundry/items/2/system/prepared",
    ]) {
        assert.equal(classifyActorChanges([{ op: "replace", path, value: true }]).itemSummary, true, path);
    }
});

test("remote item uses patch is a resource refresh, not a derive", () => {
    const decision = classifyActorChanges([
        { op: "replace", path: "/foundry/items/4/system/uses/value", value: 1 },
    ]);
    assert.equal(decision.itemSummary, false);
    assert.equal(decision.layoutChanged, false);
    assert.deepEqual(decision.resources, ["uses"]);
    assert.equal(decision.onlyResources, true);
});

test("remote HP/spell patches stay resource-only", () => {
    const hp = classifyActorChanges([
        { op: "replace", path: "/foundry/system/attributes/hp/value", value: 7 },
    ]);
    assert.deepEqual(hp.resources, ["hp"]);
    assert.equal(hp.itemSummary, false);
    assert.equal(hp.layoutChanged, false);
    assert.equal(hp.onlyResources, true);

    const spells = classifyActorChanges([
        { op: "replace", path: "/foundry/system/spells/spell1/value", value: 0 },
    ]);
    assert.deepEqual(spells.resources, ["spells"]);
    assert.equal(spells.onlyResources, true);
});

test("a batch patch containing layout and items is one derive transaction", () => {
    const decision = classifyActorChanges([
        { op: "add", path: "/foundry/flags/bg3-inspired-hotbar/hudLayout/placements/0/slot", value: "0-0" },
        { op: "add", path: "/foundry/items/-", value: { _id: "granted", type: "feat" } },
    ]);
    assert.equal(decision.layoutChanged, true);
    assert.equal(decision.itemSummary, true);
    assert.equal(decision.onlyResources, false);
});

test("patch.value is never treated as an actor snapshot", () => {
    const decision = classifyActorChanges([
        {
            op: "replace",
            path: "/foundry/system/details/level",
            value: {
                flags: { "bg3-inspired-hotbar": { hudLayout: { placements: [{ uuid: "Fake.Item" }] } } },
                items: [{ _id: "fake" }],
                system: { attributes: { hp: { value: 0 } } },
            },
        },
    ]);
    assert.equal(decision.layoutChanged, false);
    assert.equal(decision.itemSummary, false);
    assert.deepEqual(decision.resources, ["portrait"]);
});

test("JSON Pointer escaping is normalized", () => {
    assert.deepEqual(
        flattenChangedPaths([{ op: "add", path: "/foundry/flags/bg3~1x/info", value: "a" }]),
        ["flags.bg3/x.info"]
    );
    assert.deepEqual(
        flattenChangedPaths([{ op: "add", path: "/foundry/flags/bg3-inspired-hotbar/hudLayout/hidden/0", value: "a" }]),
        ["flags.bg3-inspired-hotbar.hudLayout.hidden.0"]
    );
});
