import test from "node:test";
import assert from "node:assert/strict";

import { createLayoutApi } from "../../scripts/layout/index.js";
import { HudController } from "../../scripts/ui/hud-controller.js";
import { activities, makeActor, makeItem } from "../layout/fixtures.js";

const baseSpec = {
    hotbar: [{ cols: 5, rows: 3 }, { cols: 5, rows: 3 }, { cols: 5, rows: 3 }],
    weapon: [{ cols: 2, rows: 1 }, { cols: 2, rows: 1 }, { cols: 2, rows: 1 }],
    combat: [{ cols: 2, rows: 3 }],
};

function realHarness(actor) {
    const layout = createLayoutApi();
    const calls = { fullRender: 0, syncProjection: 0, applyProjection: 0, resources: [] };
    let latestProjection = null;
    const host = {
        getActor: () => actor,
        getBaseSpec: () => baseSpec,
        isEventRelevant: () => true,
        applyProjection(projection) {
            calls.applyProjection += 1;
            latestProjection = projection;
        },
        async fullRender() { calls.fullRender += 1; },
        async syncProjection(projection) {
            calls.syncProjection += 1;
            latestProjection = projection;
        },
        async refreshResources(kinds) { calls.resources.push(kinds); },
        async patchCells() {},
        async patchUses() {},
    };
    const controller = new HudController({ layout, host });
    return { layout, controller, calls, projection: () => latestProjection };
}

const feat = (id, name, activationType = "action") => makeItem(id, "feat", name, {
    identifier: id,
    activation: { type: activationType },
    activities: activities({ id: `${id}-a`, type: "utility", activation: { type: activationType } }),
});

test("remote grant patch produces a new cell without createItem hook", async () => {
    const actor = makeActor({ items: [] });
    const h = realHarness(actor);
    await h.controller.initial(actor, { baseSpec });
    assert.deepEqual(h.projection().items["hotbar:0"], {});

    const granted = feat("granted", "Granted", "action");
    actor.items.push(granted);
    await h.controller.onActorUpdate(actor, [
        { op: "add", path: "/foundry/items/-", value: granted },
    ]);
    await h.controller.flushItemEvents();

    assert.equal(h.controller.counters.deriveCount, 2); // initial + one grant transaction
    assert.equal(h.calls.syncProjection, 1);
    assert.equal(h.calls.fullRender, 1);
    assert.deepEqual(h.projection().items["hotbar:0"]["0-0"], { uuid: granted.uuid });
});

test("remote hudLayout patch re-projects the new slot with one derive", async () => {
    const item = feat("slot", "Slot", "action");
    const actor = makeActor({ items: [item] });
    const h = realHarness(actor);
    await h.controller.initial(actor, { baseSpec });

    const before = h.controller.counters;
    await h.layout.apply(actor, [{ op: "move", uuid: item.uuid, container: "hotbar", index: 0, slot: "4-2" }]);
    await h.controller.onActorUpdate(actor, [
        { op: "add", path: "/foundry/flags/bg3-inspired-hotbar/hudLayout/placements/0/slot", value: "4-2" },
    ]);

    assert.equal(h.controller.counters.deriveCount, before.deriveCount + 1);
    assert.equal(h.calls.syncProjection, 1);
    assert.deepEqual(h.projection().items["hotbar:0"]["4-2"], { uuid: item.uuid });
    assert.equal(h.projection().items["hotbar:0"]["0-0"], undefined);
});

test("remote HP patch with real layout only refreshes resources", async () => {
    const actor = makeActor({ items: [feat("hp", "HP")] });
    const h = realHarness(actor);
    await h.controller.initial(actor, { baseSpec });
    const before = h.controller.counters;

    await h.controller.onActorUpdate(actor, [
        { op: "replace", path: "/foundry/system/attributes/hp/value", value: 9 },
    ]);

    assert.equal(h.controller.counters.deriveCount, before.deriveCount);
    assert.equal(h.calls.syncProjection, 0);
    assert.deepEqual(h.calls.resources, [["hp"]]);
});

test("remote item uses patch only refreshes uses resources", async () => {
    const actor = makeActor({ items: [feat("uses", "Uses")] });
    const h = realHarness(actor);
    await h.controller.initial(actor, { baseSpec });
    const before = h.controller.counters;

    await h.controller.onActorUpdate(actor, [
        { op: "replace", path: "/foundry/items/0/system/uses/value", value: 1 },
    ]);

    assert.equal(h.controller.counters.deriveCount, before.deriveCount);
    assert.equal(h.calls.syncProjection, 0);
    assert.deepEqual(h.calls.resources, [["uses"]]);
});

test("a batch layout+item patch applies once and sees the granted item", async () => {
    const actor = makeActor({ items: [] });
    const h = realHarness(actor);
    await h.controller.initial(actor, { baseSpec });
    const granted = feat("batch", "Batch", "bonus");
    actor.items.push(granted);
    await h.layout.apply(actor, [{ op: "move", uuid: granted.uuid, container: "hotbar", index: 1, slot: "1-1" }]);
    const before = h.controller.counters;

    await h.controller.onActorUpdate(actor, [
        { op: "add", path: "/foundry/flags/bg3-inspired-hotbar/hudLayout/placements/0/uuid", value: granted.uuid },
        { op: "add", path: "/foundry/items/-", value: granted },
    ]);
    await h.controller.flushItemEvents();

    assert.equal(h.controller.counters.deriveCount, before.deriveCount + 1);
    assert.equal(h.calls.syncProjection, 1);
    assert.deepEqual(h.projection().items["hotbar:1"]["1-1"], { uuid: granted.uuid });
});
