// Actor identity for the HUD. Synthetic (unlinked token) actors can share an
// `id` with their base actor while having a different `uuid`; the currently
// rendered actor is the only one whose items/layout may be projected.

export function isSyntheticActor(actor) {
    return !!(actor && (actor.isToken === true || actor.token));
}

function tokenId(actor) {
    return actor?.token?.id ?? actor?.token?.document?.id ?? null;
}

export function isSameActorIdentity(left, right) {
    if (!left || !right) return false;

    const leftUuid = typeof left.uuid === "string" ? left.uuid : "";
    const rightUuid = typeof right.uuid === "string" ? right.uuid : "";
    if (leftUuid && rightUuid) return leftUuid === rightUuid;

    // Fallback for stubs/older documents without UUIDs: never let a base actor
    // and a synthetic actor match just because their ids are equal.
    if (isSyntheticActor(left) !== isSyntheticActor(right)) return false;
    if (isSyntheticActor(left)) {
        const leftToken = tokenId(left);
        return !!leftToken && leftToken === tokenId(right);
    }
    return !!left.id && left.id === right.id;
}

/**
 * True only when `candidate` is the actor currently rendered by the HUD.
 * - rendered synthetic actor: only its own synthetic document matches
 * - rendered base actor: only the base document matches
 */
export function isSameRenderedActor(current, candidate) {
    if (!current || !candidate) return false;
    if (isSyntheticActor(current)) {
        return isSyntheticActor(candidate) && isSameActorIdentity(current, candidate);
    }
    return !isSyntheticActor(candidate) && isSameActorIdentity(current, candidate);
}
