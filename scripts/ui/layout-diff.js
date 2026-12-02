// Pure diff between the rendered container locations and the last committed
// effective projection. Explicit UI edits are translated to the only write
// operations hudLayout v1 supports: move / hide.

function groupByUuid(locations = []) {
    const map = new Map();
    for (const location of locations) {
        if (!location?.uuid) continue;
        if (!map.has(location.uuid)) map.set(location.uuid, []);
        map.get(location.uuid).push(location);
    }
    return map;
}

/**
 * @param {{
 *   locations: Array<{uuid: string, container: string, index: number, slot: string}>,
 *   committed: Record<string, Array<{container: string, index: number, slot: string}>>,
 *   actorUuids: Set<string>|string[],
 *   isPersistable?: (location: object) => boolean
 * }} input
 * @returns {Array<{op: "move"|"hide", uuid: string, container?: string, index?: number, slot?: string}>}
 */
export function buildLayoutOperations({
    locations = [],
    committed = {},
    actorUuids = [],
    isPersistable = () => true,
} = {}) {
    const owned = actorUuids instanceof Set ? actorUuids : new Set(actorUuids);
    const currentByUuid = groupByUuid(locations);
    const operations = [];

    for (const [uuid, currentLocations] of currentByUuid) {
        if (!owned.has(uuid)) continue;
        const previous = Array.isArray(committed[uuid]) ? committed[uuid] : [];
        const same = previous.some((oldLoc) =>
            currentLocations.some((newLoc) =>
                oldLoc.container === newLoc.container &&
                oldLoc.index === newLoc.index &&
                oldLoc.slot === newLoc.slot
            )
        );
        if (same) continue;

        // hudLayout v1 stores one placement per uuid. Combat is derived and
        // cannot be moved; prefer a persistable hotbar/weapon location.
        const target = currentLocations.find((loc) =>
            (loc.container === "hotbar" || loc.container === "weapon") && isPersistable(loc)
        );
        if (!target) continue;
        operations.push({
            op: "move",
            uuid,
            container: target.container,
            index: target.index,
            slot: target.slot,
        });
    }

    for (const uuid of Object.keys(committed ?? {})) {
        if (!currentByUuid.has(uuid) && owned.has(uuid)) {
            operations.push({ op: "hide", uuid });
        }
    }

    return operations;
}
