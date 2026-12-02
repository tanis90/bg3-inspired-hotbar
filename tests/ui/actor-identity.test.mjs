import test from "node:test";
import assert from "node:assert/strict";

import {
    canDriveRenderedActor,
    isSameActorIdentity,
    isSameRenderedActor,
    isSyntheticActor,
    isSyntheticBaseOf,
    resolveRenderedUpdateActor,
} from "../../scripts/ui/actor-identity.js";

const base = {
    id: "actor-1",
    uuid: "Actor.actor-1",
    isToken: false,
};

const synthetic = {
    id: "actor-1",
    uuid: "Scene.scene-1.Token.token-1.Actor.actor-1",
    isToken: true,
    token: { id: "token-1", actorId: "actor-1" },
};

const otherBase = {
    id: "actor-2",
    uuid: "Actor.actor-2",
    isToken: false,
};

test("base and synthetic uuid remain distinct identities", () => {
    assert.equal(isSyntheticActor(base), false);
    assert.equal(isSyntheticActor(synthetic), true);
    assert.equal(isSameActorIdentity(base, synthetic), false);
    assert.equal(isSameActorIdentity(synthetic, base), false);
});

test("a rendered synthetic actor accepts its base as a live-merge driver", () => {
    assert.equal(isSyntheticBaseOf(synthetic, base), true);
    assert.equal(isSameRenderedActor(synthetic, synthetic), true);
    assert.equal(isSameRenderedActor(synthetic, base), true);
    assert.equal(canDriveRenderedActor(synthetic, base), true);
    assert.equal(isSameRenderedActor(synthetic, otherBase), false);
});

test("base-driven synthetic updates target the manager synthetic object", () => {
    const resolved = resolveRenderedUpdateActor(synthetic, base);
    assert.equal(resolved, synthetic);
    assert.notEqual(resolved, base);
});

test("a linked/base hotbar only accepts its own base actor", () => {
    assert.equal(isSameRenderedActor(base, base), true);
    assert.equal(isSameRenderedActor(base, synthetic), false);
    assert.equal(isSameRenderedActor(base, otherBase), false);
});

test("another token synthetic actor is never accepted", () => {
    const otherSynthetic = {
        ...synthetic,
        uuid: "Scene.scene-1.Token.token-2.Actor.actor-1",
        token: { id: "token-2", actorId: "actor-1" },
    };
    assert.equal(isSameRenderedActor(synthetic, otherSynthetic), false);
    assert.equal(canDriveRenderedActor(synthetic, otherSynthetic), false);
});

test("fallback without uuid still accepts the matching base for a synthetic actor", () => {
    const baseNoUuid = { id: "actor-1", isToken: false };
    const syntheticNoUuid = { id: "actor-1", isToken: true, token: { id: "token-1", actorId: "actor-1" } };
    assert.equal(isSameRenderedActor(baseNoUuid, syntheticNoUuid), false);
    assert.equal(isSameRenderedActor(syntheticNoUuid, syntheticNoUuid), true);
    assert.equal(isSameRenderedActor(syntheticNoUuid, baseNoUuid), true);
    assert.equal(isSameRenderedActor(baseNoUuid, baseNoUuid), true);
});

test("item parent base actors may drive a rendered synthetic HUD", () => {
    assert.equal(isSameRenderedActor(synthetic, base), true);
    assert.equal(isSameRenderedActor(synthetic, synthetic), true);
});
