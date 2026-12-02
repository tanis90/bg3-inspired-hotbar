import test from "node:test";
import assert from "node:assert/strict";

import { HudController } from "../../scripts/ui/hud-controller.js";

const baseSpec = {
    hotbar: [{ cols: 3, rows: 2 }, { cols: 3, rows: 2 }],
    weapon: [{ cols: 2, rows: 1 }],
    combat: [{ cols: 2, rows: 1 }],
};

function fakeLayout() {
    const calls = { read: 0, apply: 0 };
    const read = async (actor) => {
        calls.read += 1;
        return {
            actorUuid: actor.uuid,
            effective: { sections: [] },
            layout: null,
            readState: { signature: `sig-${calls.read}` },
        };
    };
    const apply = async (actor, operations) => {
        calls.apply += 1;
        return {
            actorUuid: actor.uuid,
            before: { sections: [] },
            after: { sections: [] },
            diff: { operations },
            readState: { signature: `applied-${calls.apply}` },
            written: true,
        };
    };
    return { calls, read, apply };
}

function fakeHost() {
    const calls = {
        fullRender: 0,
        applyProjection: 0,
        syncProjection: 0,
        patchCells: 0,
        patchUses: 0,
        refreshResources: [],
    };
    const host = {
        calls,
        getActor() {
            return { uuid: "Actor.test" };
        },
        getBaseSpec() {
            return baseSpec;
        },
        isEventRelevant() {
            return true;
        },
        applyProjection() {
            calls.applyProjection += 1;
        },
        async fullRender() {
            calls.fullRender += 1;
        },
        async syncProjection() {
            calls.syncProjection += 1;
        },
        async patchCells() {
            calls.patchCells += 1;
        },
        async patchUses() {
            calls.patchUses += 1;
        },
        async refreshResources(kinds) {
            calls.refreshResources.push(kinds);
        },
    };
    return host;
}

test("first control is one derive and one full render", async () => {
    const layout = fakeLayout();
    const host = fakeHost();
    const controller = new HudController({ layout, host, diagnostics: undefined });

    await controller.initial({ uuid: "Actor.test" }, { baseSpec });

    assert.equal(layout.calls.read, 1);
    assert.equal(host.calls.fullRender, 1);
    assert.equal(host.calls.applyProjection, 1);
    assert.equal(controller.counters.deriveCount, 1);
    assert.equal(controller.counters.fullRenderCount, 1);
});

test("re-selecting the same actor is incremental, not a full render", async () => {
    const layout = fakeLayout();
    const host = fakeHost();
    const controller = new HudController({ layout, host });

    await controller.initial({ uuid: "Actor.test" }, { baseSpec });
    await controller.reactivate({ uuid: "Actor.test" }, { baseSpec });

    assert.equal(layout.calls.read, 2);
    assert.equal(host.calls.fullRender, 1);
    assert.equal(host.calls.syncProjection, 1);
    assert.equal(controller.counters.fullRenderCount, 1);
});

test("HP update refreshes portrait only: derive 0, full render 0, cell patch 0", async () => {
    const layout = fakeLayout();
    const host = fakeHost();
    const controller = new HudController({ layout, host });
    await controller.initial({ uuid: "Actor.test" }, { baseSpec });

    const before = controller.counters;
    const decision = await controller.onActorUpdate(
        { uuid: "Actor.test" },
        { system: { attributes: { hp: { value: 3 } } } }
    );

    assert.equal(decision.layoutChanged, false);
    assert.deepEqual(host.calls.refreshResources, [["hp"]]);
    assert.equal(host.calls.patchCells, 0);
    assert.equal(host.calls.patchUses, 0);
    assert.equal(host.calls.fullRender, 1);
    assert.equal(controller.counters.deriveCount, before.deriveCount);
    assert.equal(controller.counters.cellPatchCount, before.cellPatchCount);
});

test("turn/round-only updates do not derive or render", async () => {
    const layout = fakeLayout();
    const host = fakeHost();
    const controller = new HudController({ layout, host });
    await controller.initial({ uuid: "Actor.test" }, { baseSpec });

    const before = controller.counters;
    await controller.onActorUpdate({ uuid: "Actor.test" }, { turn: 2, round: 3 });

    assert.equal(controller.counters.deriveCount, before.deriveCount);
    assert.equal(host.calls.fullRender, 1);
    assert.equal(host.calls.syncProjection, 0);
});

test("uses-only item batch patches badges without deriving or rebuilding cells", async () => {
    const layout = fakeLayout();
    const host = fakeHost();
    const controller = new HudController({ layout, host });
    await controller.initial({ uuid: "Actor.test" }, { baseSpec });
    const before = controller.counters;

    controller.queueItemEvent({
        kind: "update",
        item: { uuid: "Actor.test.Item.sword" },
        changes: { system: { uses: { value: 1 } } },
    });
    await controller.flushItemEvents();

    assert.equal(host.calls.patchUses, 1);
    assert.equal(host.calls.patchCells, 0);
    assert.equal(host.calls.syncProjection, 0);
    assert.equal(controller.counters.deriveCount, before.deriveCount);
    assert.equal(host.calls.fullRender, 1);
});

test("a burst of structural item events coalesces into one derive and one sync", async () => {
    const layout = fakeLayout();
    const host = fakeHost();
    const controller = new HudController({ layout, host });
    await controller.initial({ uuid: "Actor.test" }, { baseSpec });
    const before = controller.counters;

    controller.queueItemEvent({ kind: "create", item: { uuid: "Actor.test.Item.a" } });
    controller.queueItemEvent({ kind: "update", item: { uuid: "Actor.test.Item.b" }, changes: { system: { prepared: true } } });
    controller.queueItemEvent({ kind: "delete", item: { uuid: "Actor.test.Item.c" } });
    await controller.flushItemEvents();

    assert.equal(controller.counters.deriveCount, before.deriveCount + 1);
    assert.equal(controller.counters.itemEventBatches, before.itemEventBatches + 1);
    assert.equal(host.calls.syncProjection, 1);
    assert.equal(host.calls.fullRender, 1);
});

test("explicit layout.apply persists through the core, then syncs incrementally", async () => {
    const layout = fakeLayout();
    const host = fakeHost();
    const controller = new HudController({ layout, host });
    await controller.initial({ uuid: "Actor.test" }, { baseSpec });

    const result = await controller.apply(
        { uuid: "Actor.test" },
        [{ op: "move", uuid: "Actor.test.Item.a", container: "hotbar", index: 0, slot: "0-0" }],
        { baseSpec }
    );

    assert.equal(layout.calls.apply, 1);
    assert.equal(result.written, true);
    assert.equal(host.calls.fullRender, 1);
    assert.equal(host.calls.syncProjection, 1);
    assert.equal(controller.counters.layoutApplyCount, 1);
});

test("dryRun never syncs UI or writes", async () => {
    const layout = fakeLayout();
    const host = fakeHost();
    const controller = new HudController({ layout, host });
    await controller.initial({ uuid: "Actor.test" }, { baseSpec });

    await controller.apply({ uuid: "Actor.test" }, [{ op: "reset" }], { dryRun: true, baseSpec });

    assert.equal(layout.calls.apply, 1);
    assert.equal(host.calls.syncProjection, 0);
});
