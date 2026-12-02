// Strict hudLayout v1 import. Validation and dry-runs happen before the first
// write; reset is never issued before every operation has been accepted.

import { CONTAINERS, LAYOUT_VERSION, MAX_OPERATIONS } from "../layout/constants.js";

export class LayoutImportError extends Error {
    constructor(code, message) {
        super(message);
        this.name = "LayoutImportError";
        this.code = code;
    }
}

const SLOT_PATTERN = /^(\d+)-(\d+)$/;

function fail(code, message) {
    throw new LayoutImportError(code, message);
}

function validatePlacement(placement, index, ownedUuids, seenUuids, seenCells) {
    if (!placement || typeof placement !== "object" || Array.isArray(placement)) {
        fail("INVALID_PLACEMENT", `placements[${index}] must be an object`);
    }
    const uuid = placement.uuid;
    if (typeof uuid !== "string" || !uuid) fail("INVALID_UUID", `placements[${index}].uuid is required`);
    if (!ownedUuids.has(uuid)) fail("FOREIGN_UUID", `placements[${index}] does not belong to this Actor`);
    if (seenUuids.has(uuid)) fail("DUPLICATE_UUID", `placements[${index}] duplicates ${uuid}`);
    seenUuids.add(uuid);

    const container = placement.container;
    if (container !== "hotbar" && container !== "weapon") {
        fail("INVALID_CONTAINER", `placements[${index}].container must be hotbar or weapon`);
    }
    const config = CONTAINERS[container];
    if (!Number.isInteger(placement.index) || placement.index < 0 || placement.index >= config.count) {
        fail("INVALID_INDEX", `placements[${index}].index is outside ${container}`);
    }
    const slot = placement.slot;
    const match = typeof slot === "string" ? slot.match(SLOT_PATTERN) : null;
    if (!match) fail("INVALID_SLOT", `placements[${index}].slot is invalid`);
    const col = Number(match[1]);
    const row = Number(match[2]);
    if (col >= config.cols || row >= config.rows) {
        fail("INVALID_SLOT", `placements[${index}].slot is outside ${container}`);
    }
    const cell = `${container}:${placement.index}:${slot}`;
    if (seenCells.has(cell)) fail("DUPLICATE_CELL", `placements[${index}] targets an occupied cell`);
    seenCells.add(cell);

    return {
        op: "move",
        uuid,
        container,
        index: placement.index,
        slot,
    };
}

/**
 * @param {object} data - parsed hudLayout JSON
 * @param {{ownedUuids: Set<string>|string[]}} options
 * @returns {{operations: Array<object>, layout: object}}
 */
export function parseHudLayoutImport(data, { ownedUuids = [] } = {}) {
    if (!data || typeof data !== "object" || Array.isArray(data)) {
        fail("INVALID_LAYOUT", "layout JSON must be an object");
    }
    const version = data.v ?? LAYOUT_VERSION;
    if (version !== LAYOUT_VERSION) fail("INVALID_VERSION", `layout.v must be ${LAYOUT_VERSION}`);
    if (!Array.isArray(data.placements)) fail("INVALID_LAYOUT", "layout.placements must be an array");
    if (data.hidden !== undefined && !Array.isArray(data.hidden)) {
        fail("INVALID_LAYOUT", "layout.hidden must be an array");
    }
    if (data.activeSet !== undefined) {
        if (!Number.isInteger(data.activeSet) || data.activeSet < 0 || data.activeSet >= CONTAINERS.weapon.count) {
            fail("INVALID_ACTIVE_SET", "layout.activeSet is outside the weapon container range");
        }
    }

    const owned = ownedUuids instanceof Set ? ownedUuids : new Set(ownedUuids);
    const seenUuids = new Set();
    const seenCells = new Set();
    const operations = [];

    data.placements.forEach((placement, index) => {
        operations.push(validatePlacement(placement, index, owned, seenUuids, seenCells));
    });

    const hiddenSeen = new Set();
    for (const uuid of data.hidden ?? []) {
        if (typeof uuid !== "string" || !uuid) fail("INVALID_UUID", "layout.hidden contains a non-string uuid");
        if (!owned.has(uuid)) fail("FOREIGN_UUID", `layout.hidden contains ${uuid}, which is not owned by this Actor`);
        if (hiddenSeen.has(uuid)) continue;
        hiddenSeen.add(uuid);
        operations.push({ op: "hide", uuid });
    }

    if (data.activeSet !== undefined) {
        operations.push({ op: "activeSet", index: data.activeSet });
    }

    if (operations.length > MAX_OPERATIONS) {
        fail("TOO_MANY_OPERATIONS", `layout import requires more than ${MAX_OPERATIONS} operations`);
    }

    return {
        operations,
        layout: {
            v: LAYOUT_VERSION,
            placements: data.placements.map((placement) => ({ ...placement })),
            hidden: [...hiddenSeen],
            activeSet: data.activeSet ?? 0,
        },
    };
}

/**
 * Validate everything with dry-runs, then commit. No write happens if parsing,
 * ownership checks, operation counts, or dry-runs fail.
 */
export async function importHudLayout({
    actor,
    data,
    controller,
    hasCurrentLayout = false,
    baseSpec = undefined,
} = {}) {
    if (!actor) fail("INVALID_ACTOR", "an Actor is required");
    if (!controller || typeof controller.apply !== "function") {
        fail("CAPABILITY_UNAVAILABLE", "layout controller is unavailable");
    }
    const ownedUuids = new Set(Array.from(actor.items ?? [], (item) => item.uuid));
    const parsed = parseHudLayoutImport(data, { ownedUuids });
    const options = { baseSpec };

    // Dry-run validation first. In particular, never reset before the target
    // operations have been accepted by the core.
    if (hasCurrentLayout) {
        await controller.apply(actor, [{ op: "reset" }], { ...options, dryRun: true });
    }
    if (parsed.operations.length > 0) {
        await controller.apply(actor, parsed.operations, { ...options, dryRun: true });
    }

    // Commit only after every check passed.
    if (hasCurrentLayout) {
        await controller.apply(actor, [{ op: "reset" }], options);
    }
    if (parsed.operations.length > 0) {
        await controller.apply(actor, parsed.operations, options);
    }
    return parsed;
}
