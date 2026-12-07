import test from "node:test";
import assert from "node:assert/strict";

import { createLayoutApi } from "../../scripts/layout/index.js";
import { projectEffective } from "../../scripts/ui/layout-projection.js";
import { activities, makeActor, makeItem } from "../layout/fixtures.js";

const api = createLayoutApi();

const baseSpec = {
    hotbar: [
        { cols: 5, rows: 3 },
        { cols: 5, rows: 3 },
        { cols: 5, rows: 3 },
    ],
    weapon: [
        { cols: 2, rows: 1 },
        { cols: 2, rows: 1 },
        { cols: 2, rows: 1 },
    ],
    combat: [{ cols: 2, rows: 3 }],
};

function fighterActor() {
    return makeActor({
        items: [
            makeItem("longsword", "weapon", "Longsword", {
                identifier: "longsword",
                equipped: true,
                activation: { type: "action" },
                activities: activities({ id: "attack", type: "attack", activation: { type: "action" } }),
            }),
            makeItem("action-surge", "feat", "Action Surge", {
                identifier: "action-surge",
                activation: { type: "action" },
                activities: activities({ id: "surge", type: "utility", activation: { type: "action" } }),
            }),
            makeItem("second-wind", "feat", "Second Wind", {
                identifier: "second-wind",
                activation: { type: "bonus" },
            }),
            makeItem("riposte", "feat", "Riposte", {
                identifier: "riposte",
                activation: { type: "reaction" },
                activities: activities({ id: "counter", type: "attack", activation: { type: "reaction" } }),
            }),
            makeItem("fireball", "spell", "Fireball", {
                identifier: "fireball",
                level: 3,
                prepared: 1,
                method: "prepared",
                activation: { type: "action" },
                activities: activities({ id: "save", type: "save", activation: { type: "action" } }),
            }),
            makeItem("alert", "feat", "Alert", { identifier: "alert" }),
        ],
    });
}

test("real layout.read effective maps onto the existing render containers", async () => {
    const actor = fighterActor();
    const read = await api.read(actor);
    const projection = projectEffective(read, { baseSpec });

    assert.deepEqual(actor.writes, []);
    assert.deepEqual(projection.items["weapon:0"], { "0-0": { uuid: "Actor.test.Item.longsword" } });
    assert.deepEqual(projection.items["hotbar:0"], {
        "0-0": { uuid: "Actor.test.Item.action-surge" },
        "1-0": { uuid: "Actor.test.Item.second-wind" },
        "2-0": { uuid: "Actor.test.Item.riposte" },
        "3-0": { uuid: "Actor.test.Item.fireball" },
    });
    assert.deepEqual(projection.passiveUuids, ["Actor.test.Item.alert"]);
    assert.equal(projection.hasPassiveSection, true);
    assert.equal(projection.activeSet, 0);
    assert.equal(projection.signature, read.readState.signature);
});

test("layout.apply move is reflected by projection without touching containersConfig", async () => {
    const actor = fighterActor();
    const before = await api.read(actor);
    const result = await api.apply(actor, [{
        op: "move",
        uuid: "Actor.test.Item.action-surge",
        container: "hotbar",
        index: 1,
        slot: "0-0",
    }]);
    assert.equal(result.written, true);
    assert.equal(actor.flags["bg3-inspired-hotbar"].containersConfig, undefined);

    const projection = projectEffective({
        effective: result.after,
        layout: result.diff.layout.after,
        readState: result.readState,
    }, { baseSpec });
    assert.deepEqual(projection.items["hotbar:0"], {
        "0-0": { uuid: "Actor.test.Item.second-wind" },
        "1-0": { uuid: "Actor.test.Item.riposte" },
        "2-0": { uuid: "Actor.test.Item.fireball" },
    });
    assert.deepEqual(projection.items["hotbar:1"], {
        "0-0": { uuid: "Actor.test.Item.action-surge" },
    });
});

test("hidden and activeSet flow from hudLayout into projection", async () => {
    const actor = fighterActor();
    await api.apply(actor, [
        { op: "hide", uuid: "Actor.test.Item.riposte" },
        { op: "activeSet", index: 2 },
    ]);
    const read = await api.read(actor);
    const projection = projectEffective(read, { baseSpec });
    assert.deepEqual(projection.hidden, ["Actor.test.Item.riposte"]);
    assert.equal(projection.activeSet, 2);
    assert.equal(
        Object.values(projection.items["hotbar:0"]).some((entry) => entry.uuid === "Actor.test.Item.riposte"),
        false
    );
});

test("multi-activity item appears once with all activation types exposed", async () => {
    const actor = makeActor({
        items: [
            makeItem("mixed", "feat", "Mixed", {
                identifier: "mixed",
                activation: { type: "action" },
                activities: activities(
                    { id: "a1", type: "utility", activation: { type: "action" } },
                    { id: "a2", type: "utility", activation: { type: "bonus" } },
                    { id: "a3", type: "utility", activation: { type: "reaction" } }
                ),
            }),
        ],
    });
    const read = await api.read(actor);
    const projection = projectEffective(read, { baseSpec });
    const cells = Object.values(projection.items["hotbar:0"]);
    assert.equal(cells.length, 1);
    const item = read.items.find((entry) => entry.uuid === "Actor.test.Item.mixed");
    assert.deepEqual(item.activationTypes.sort(), ["action", "bonus", "reaction"]);
});
