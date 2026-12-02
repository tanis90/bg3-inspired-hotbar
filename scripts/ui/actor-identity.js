// Actor identity for the HUD.
//
// Foundry 13 unlinked tokens are a live base-Actor + delta merge, not a snapshot.
// While a synthetic token actor is rendered, a base Actor event can therefore
// change the inherited part of the synthetic view. The event may drive a
// refresh, but the projection must always be read from `manager.actor` (the
// simulated actor), never from the base object carried by the hook.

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

    // Fallback for stubs/older documents without UUIDs.
    if (isSyntheticActor(left) !== isSyntheticActor(right)) return false;
    if (isSyntheticActor(left)) {
        const leftToken = tokenId(left);
        return !!leftToken && leftToken === tokenId(right);
    }
    return !!left.id && left.id === right.id;
}

function syntheticBase(actor) {
    return actor?.baseActor
        ?? actor?.token?.baseActor
        ?? actor?.token?.document?.baseActor
        ?? null;
}

function syntheticBaseId(actor) {
    return syntheticBase(actor)?.id
        ?? actor?.token?.actorId
        ?? actor?.token?.document?.actorId
        ?? null;
}

/** True when `candidate` is the base document behind a rendered synthetic actor. */
export function isSyntheticBaseOf(synthetic, candidate) {
    if (!isSyntheticActor(synthetic) || !candidate || isSyntheticActor(candidate)) return false;
    const base = syntheticBase(synthetic);
    if (base) return isSameActorIdentity(base, candidate);
    const baseId = syntheticBaseId(synthetic);
    if (baseId) return String(candidate.id ?? "") === String(baseId);
    // Last-resort fallback for thin stubs: a base actor sharing the synthetic id
    // is still the delta source, not a different Actor.
    return !!candidate.id && String(candidate.id) === String(synthetic.id);
}

/**
 * Whether an update from `candidate` may drive the currently rendered actor.
 * - rendered synthetic: its own synthetic document, or its base Actor (delta
 *   merge may inherit uncovered paths)
 * - rendered base: only that base document
 */
export function canDriveRenderedActor(current, candidate) {
    if (!current || !candidate) return false;
    if (isSyntheticActor(current)) {
        if (isSyntheticActor(candidate)) return isSameActorIdentity(current, candidate);
        return isSyntheticBaseOf(current, candidate);
    }
    return !isSyntheticActor(candidate) && isSameActorIdentity(current, candidate);
}

/** Resolve the object that must be passed to layout.read/apply. */
export function resolveRenderedUpdateActor(current, candidate) {
    return canDriveRenderedActor(current, candidate) ? current : null;
}

// Backwards-compatible name used by the HUD: "can this candidate drive the
// currently rendered actor?" Including the base behind a synthetic actor.
export function isSameRenderedActor(current, candidate) {
    return canDriveRenderedActor(current, candidate);
}
