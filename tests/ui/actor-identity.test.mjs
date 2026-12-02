import test from "node:test";
import assert from "node:assert/strict";

import {
    isSameActorIdentity,
    isSameRenderedActor,
    isSyntheticActor,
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
    token: { id: "token-1" },
};

test("base and synthetic actors with the same id are not the same identity", () => {
    assert.equal(isSyntheticActor(base), false);
    assert.equal(isSyntheticActor(synthetic), true);
    assert.equal(isSameActorIdentity(base, synthetic), false);
    assert.equal(isSameActorIdentity(synthetic, base), false);
});

test("an unlinked token only accepts updates from its synthetic actor", () => {
    assert.equal(isSameRenderedActor(synthetic, synthetic), true);
    assert.equal(isSameRenderedActor(synthetic, base), false);
    assert.equal(isSameRenderedActor(synthetic, {
        ...synthetic,
        uuid: "Scene.scene-1.Token.token-2.Actor.actor-1",
        token: { id: "token-2" },
    }), false);
});

test("a linked/base hotbar only accepts base actor updates", () => {
    assert.equal(isSameRenderedActor(base, base), true);
    assert.equal(isSameRenderedActor(base, synthetic), false);
    assert.equal(isSameRenderedActor(base, { ...base, uuid: "Actor.actor-2" }), false);
});

test("fallback without uuid still separates base from synthetic", () => {
    const baseNoUuid = { id: "actor-1", isToken: false };
    const syntheticNoUuid = { id: "actor-1", isToken: true, token: { id: "token-1" } };
    assert.equal(isSameRenderedActor(baseNoUuid, syntheticNoUuid), false);
    assert.equal(isSameRenderedActor(syntheticNoUuid, syntheticNoUuid), true);
    assert.equal(isSameRenderedActor(baseNoUuid, baseNoUuid), true);
});

test("item parent actors follow the same rendered-actor rule", () => {
    // ItemUpdateManager passes item.parent here; the base item parent must not
    // update an unlinked token hotbar.
    assert.equal(isSameRenderedActor(synthetic, base), false);
    assert.equal(isSameRenderedActor(synthetic, synthetic), true);
});
