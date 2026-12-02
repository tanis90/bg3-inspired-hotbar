// Pure slot-map diff used by GridContainer to patch only changed cells.

function normalizeItem(value) {
    if (!value || typeof value !== "object") return null;
    const uuid = typeof value.uuid === "string" ? value.uuid : null;
    if (!uuid) return null;
    return {
        uuid,
        activityUuid: typeof value.activityUuid === "string" ? value.activityUuid : null,
    };
}

function entryIdentity(value) {
    const normalized = normalizeItem(value);
    return normalized ? `${normalized.uuid}::${normalized.activityUuid ?? ""}` : null;
}

/**
 * @param {Record<string, object>} previous
 * @param {Record<string, object>} next
 * @returns {{
 *   added: string[],
 *   removed: string[],
 *   changed: string[],
 *   unchanged: string[],
 *   dirtySlots: string[],
 *   next: Record<string, object>
 * }}
 */
export function diffSlotMaps(previous = {}, next = {}) {
    const added = [];
    const removed = [];
    const changed = [];
    const unchanged = [];
    const dirtySlots = new Set();

    const prevKeys = new Set(Object.keys(previous ?? {}));
    const nextKeys = new Set(Object.keys(next ?? {}));

    for (const key of nextKeys) {
        const prevIdentity = entryIdentity(previous?.[key]);
        const nextIdentity = entryIdentity(next?.[key]);
        if (!prevKeys.has(key) || !prevIdentity) {
            added.push(key);
            dirtySlots.add(key);
        } else if (prevIdentity !== nextIdentity) {
            changed.push(key);
            dirtySlots.add(key);
        } else {
            unchanged.push(key);
        }
    }

    for (const key of prevKeys) {
        if (!nextKeys.has(key) || !entryIdentity(next?.[key])) {
            removed.push(key);
            dirtySlots.add(key);
        }
    }

    return {
        added,
        removed,
        changed,
        unchanged,
        dirtySlots: [...dirtySlots],
        next: { ...(next ?? {}) },
    };
}

export function normalizeSlotMap(items = {}) {
    const result = {};
    for (const [slot, value] of Object.entries(items ?? {})) {
        if (normalizeItem(value)) result[slot] = value;
    }
    return result;
}
