import test from "node:test";
import assert from "node:assert/strict";

import {
    LayoutImportError,
    importHudLayout,
    parseHudLayoutImport,
} from "../../scripts/ui/layout-import.js";

const actor = {
    uuid: "Actor.test",
    items: [
        { uuid: "Actor.test.Item.a" },
        { uuid: "Actor.test.Item.b" },
    ],
};

function fakeController() {
    const calls = [];
    return {
        calls,
        async apply(_actor, operations, options = {}) {
            calls.push({ operations, dryRun: options.dryRun === true });
            if (options.dryRun !== true && operations.some((op) => op.op === "reset") === false) {
                return { written: true };
            }
            return { written: options.dryRun !== true };
        },
    };
}

const validLayout = {
    v: 1,
    placements: [
        { uuid: "Actor.test.Item.a", container: "hotbar", index: 0, slot: "0-0" },
        { uuid: "Actor.test.Item.b", container: "weapon", index: 1, slot: "1-0" },
    ],
    hidden: ["Actor.test.Item.b"],
    activeSet: 2,
};

test("valid import dry-runs first, then commits reset+operations", async () => {
    const controller = fakeController();
    await importHudLayout({
        actor,
        data: validLayout,
        controller,
        hasCurrentLayout: true,
    });

    assert.equal(controller.calls.length, 4);
    assert.deepEqual(controller.calls[0], { operations: [{ op: "reset" }], dryRun: true });
    assert.equal(controller.calls[1].dryRun, true);
    assert.deepEqual(controller.calls[2], { operations: [{ op: "reset" }], dryRun: false });
    assert.equal(controller.calls[3].dryRun, false);
    assert.deepEqual(controller.calls[3].operations.map((op) => op.op), ["move", "move", "hide", "activeSet"]);
});

test("foreign UUID fails before any controller call", async () => {
    const controller = fakeController();
    await assert.rejects(
        importHudLayout({
            actor,
            data: { v: 1, placements: [{ uuid: "Actor.other.Item.x", container: "hotbar", index: 0, slot: "0-0" }], hidden: [] },
            controller,
            hasCurrentLayout: true,
        }),
        (error) => error instanceof LayoutImportError && error.code === "FOREIGN_UUID"
    );
    assert.deepEqual(controller.calls, []);
});

test("invalid slot fails before reset or any write", async () => {
    const controller = fakeController();
    await assert.rejects(
        importHudLayout({
            actor,
            data: { v: 1, placements: [{ uuid: "Actor.test.Item.a", container: "hotbar", index: 0, slot: "9-9" }], hidden: [] },
            controller,
            hasCurrentLayout: true,
        }),
        (error) => error.code === "INVALID_SLOT"
    );
    assert.deepEqual(controller.calls, []);
});

test("too many operations fails before reset or any write", async () => {
    const hidden = Array.from({ length: 201 }, (_, index) => `Actor.test.Item.${index}`);
    const ownedActor = { uuid: "Actor.test", items: hidden.map((uuid) => ({ uuid })) };
    const controller = fakeController();
    await assert.rejects(
        importHudLayout({
            actor: ownedActor,
            data: { v: 1, placements: [], hidden },
            controller,
            hasCurrentLayout: true,
        }),
        (error) => error.code === "TOO_MANY_OPERATIONS"
    );
    assert.deepEqual(controller.calls, []);
});

test("duplicate cell fails during parsing", () => {
    assert.throws(() => parseHudLayoutImport({
        v: 1,
        placements: [
            { uuid: "Actor.test.Item.a", container: "hotbar", index: 0, slot: "0-0" },
            { uuid: "Actor.test.Item.b", container: "hotbar", index: 0, slot: "0-0" },
        ],
        hidden: [],
    }, { ownedUuids: actor.items.map((item) => item.uuid) }), (error) => error.code === "DUPLICATE_CELL");
});

test("invalid activeSet fails before writes", async () => {
    const controller = fakeController();
    await assert.rejects(
        importHudLayout({
            actor,
            data: { v: 1, placements: [], hidden: [], activeSet: 9 },
            controller,
            hasCurrentLayout: true,
        }),
        (error) => error.code === "INVALID_ACTIVE_SET"
    );
    assert.deepEqual(controller.calls, []);
});
