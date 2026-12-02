import test from "node:test";
import assert from "node:assert/strict";

import { AutoSort } from "../../scripts/features/AutoSort.js";

function installFoundryStubs() {
    const previous = {
        fromUuid: globalThis.fromUuid,
        ui: globalThis.ui,
    };
    globalThis.fromUuid = async (uuid) => ({
        type: "feat",
        name: uuid,
        system: { type: { value: "class" }, level: 0 },
    });
    const calls = { persist: 0, warn: 0 };
    globalThis.ui = {
        notifications: {
            info() {},
            warn() { calls.warn += 1; },
            error() {},
        },
        BG3HOTBAR: {
            manager: {
                async persist() { calls.persist += 1; },
            },
        },
    };
    return {
        calls,
        restore() {
            if (previous.fromUuid === undefined) delete globalThis.fromUuid;
            else globalThis.fromUuid = previous.fromUuid;
            if (previous.ui === undefined) delete globalThis.ui;
            else globalThis.ui = previous.ui;
        },
    };
}

function itemsMap(count) {
    const items = {};
    for (let i = 0; i < count; i += 1) {
        const col = i % 5;
        const row = Math.floor(i / 5);
        items[`${col}-${row}`] = { uuid: `Actor.a.Item.${i}` };
    }
    return items;
}

test("sort fails closed instead of truncating items that do not fit", async () => {
    const stubs = installFoundryStubs();
    try {
        const items = itemsMap(10); // 5x1 capacity = 5
        const container = {
            data: { cols: 5, rows: 1, items },
            id: "hotbar",
            render() { throw new Error("render must not run"); },
        };
        const result = await AutoSort.sortContainer(container);
        assert.equal(result, false);
        assert.deepEqual(container.data.items, items);
        assert.equal(stubs.calls.persist, 0);
        assert.equal(stubs.calls.warn, 1);
    } finally {
        stubs.restore();
    }
});

test("sort still works when every item fits", async () => {
    const stubs = installFoundryStubs();
    try {
        const container = {
            data: { cols: 5, rows: 1, items: itemsMap(3) },
            id: "hotbar",
            rendered: 0,
            render() { this.rendered += 1; },
        };
        const result = await AutoSort.sortContainer(container);
        assert.equal(result, true);
        assert.equal(container.rendered, 1);
        assert.equal(stubs.calls.persist, 1);
        assert.equal(Object.keys(container.data.items).length, 3);
    } finally {
        stubs.restore();
    }
});
