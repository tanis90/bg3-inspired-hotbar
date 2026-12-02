import test from "node:test";
import assert from "node:assert/strict";

import {
    projectEffective,
    resolveSectionTarget,
    DEFAULT_BASE_SPEC,
} from "../../scripts/ui/layout-projection.js";

const baseSpec = {
    hotbar: [{ cols: 3, rows: 2 }, { cols: 3, rows: 2 }],
    weapon: [{ cols: 2, rows: 1 }],
    combat: [{ cols: 2, rows: 1 }],
};

test("resolves common section id conventions", () => {
    assert.deepEqual(resolveSectionTarget({ id: "hotbar-1" }), { kind: "grid", container: "hotbar", index: 1 });
    assert.deepEqual(resolveSectionTarget({ id: "weapon:0" }), { kind: "grid", container: "weapon", index: 0 });
    assert.deepEqual(resolveSectionTarget({ id: "combat" }), { kind: "grid", container: "combat", index: 0 });
    assert.deepEqual(resolveSectionTarget({ id: "common-actions" }), { kind: "grid", container: "combat", index: 0 });
    assert.equal(resolveSectionTarget({ id: "passive-features" }).kind, "passive");
    assert.equal(resolveSectionTarget({ id: "active-effects" }).kind, "active");
});

test("projects sections into ordered grid slots without duplicating multi-activity items", () => {
    const read = {
        effective: {
            sections: [
                {
                    id: "hotbar-0",
                    entries: [
                        { uuid: "Actor.a.Item.fire", activityUuid: "act-1" },
                        { uuid: "Actor.a.Item.fire", activityUuid: "act-2" },
                        { uuid: "Actor.a.Item.heal", slot: "1-1" },
                    ],
                },
                {
                    id: "weapon-0",
                    entries: [{ uuid: "Actor.a.Item.sword", slot: "1-0" }],
                },
                {
                    id: "combat",
                    entries: [{ uuid: "Actor.a.Item.dash" }],
                },
                {
                    id: "passive",
                    entries: [{ uuid: "Actor.a.Item.passive" }],
                },
            ],
        },
        layout: { v: 1, hidden: ["Actor.a.Item.hidden"], activeSet: 1 },
        readState: { signature: "sig-1" },
    };

    const projection = projectEffective(read, { baseSpec });

    assert.deepEqual(projection.items["hotbar:0"], {
        "0-0": { uuid: "Actor.a.Item.fire" },
        "1-1": { uuid: "Actor.a.Item.heal" },
    });
    assert.deepEqual(projection.items["weapon:0"], {
        "1-0": { uuid: "Actor.a.Item.sword" },
    });
    assert.deepEqual(projection.items["combat:0"], {
        "0-0": { uuid: "Actor.a.Item.dash" },
    });
    assert.deepEqual(projection.passiveUuids, ["Actor.a.Item.passive"]);
    assert.equal(projection.hasPassiveSection, true);
    assert.deepEqual(projection.hidden, ["Actor.a.Item.hidden"]);
    assert.equal(projection.activeSet, 1);
    assert.equal(projection.signature, "sig-1");
    assert.deepEqual(projection.snapshot["Actor.a.Item.fire"], [
        { container: "hotbar", index: 0, slot: "0-0" },
    ]);
});

test("unknown sections are kept in hotbar order rather than dropped", () => {
    const projection = projectEffective({
        effective: {
            sections: [
                { id: "core-special", entries: [{ uuid: "Actor.a.Item.x" }] },
            ],
        },
    }, { baseSpec });
    assert.deepEqual(projection.items["hotbar:0"], { "0-0": { uuid: "Actor.a.Item.x" } });
});

test("empty sections still produce empty containers", () => {
    const projection = projectEffective({ effective: { sections: [] } }, { baseSpec });
    assert.deepEqual(projection.items["hotbar:0"], {});
    assert.deepEqual(projection.items["hotbar:1"], {});
    assert.deepEqual(projection.items["weapon:0"], {});
    assert.deepEqual(projection.items["combat:0"], {});
});

test("default base spec remains the historical 3x hotbar / weapon / combat shape", () => {
    const projection = projectEffective({ effective: { sections: [] } });
    assert.equal(Object.keys(projection.items).length, DEFAULT_BASE_SPEC.hotbar.length + DEFAULT_BASE_SPEC.weapon.length + 1);
    assert.ok(projection.items["hotbar:2"]);
    assert.ok(projection.items["weapon:2"]);
    assert.ok(projection.items["combat:0"]);
});
