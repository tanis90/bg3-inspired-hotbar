// Pure classifiers deciding whether an event needs a layout derive, a cell
// patch, or only a resource-component refresh. Keeping this decision pure is
// what lets the lifecycle tests assert e.g. "HP update => deriveCount 0".

const MODULE_ID = "bg3-inspired-hotbar";

const STRUCTURAL_ITEM_PATHS = [
    "type",
    "system.type",
    "system.identifier",
    "system.activities",
    "system.activation",
    "system.level",
    "system.method",
    "system.preparation",
    "system.prepared",
    "system.equipped",
    "system.properties",
    "system.armor",
    "system.attunement",
    "system.consume",
];

const USES_ITEM_PATHS = [
    "system.uses",
    "system.quantity",
];

const HP_PATHS = [
    "system.attributes.hp",
    "system.attributes.death",
    "system.attributes.exhaustion",
];

const SPELL_PATHS = [
    "system.spells",
];

const RESOURCE_PATHS = [
    "system.resources",
    "system.currency",
];

const PORTRAIT_PATHS = [
    "name",
    "img",
    "system.details",
    "system.attributes.ac",
    "system.attributes.prof",
    "system.abilities",
];

function isPlainObject(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const proto = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
}

export function flattenChangedPaths(changes, prefix = "") {
    if (!changes || typeof changes !== "object") return [];
    const paths = [];
    for (const [key, value] of Object.entries(changes)) {
        const path = prefix ? `${prefix}.${key}` : key;
        if (isPlainObject(value)) {
            // Foundry uses `-=key` / `==key` operator keys as leaves.
            if (key.startsWith("-=") || key.startsWith("==")) paths.push(path);
            else paths.push(...flattenChangedPaths(value, path));
        } else {
            paths.push(path);
        }
    }
    return paths;
}

function matchesPath(path, root) {
    return path === root || path.startsWith(`${root}.`) || path.startsWith(`${root}-`);
}

function matchesAny(paths, roots) {
    return paths.some((path) => roots.some((root) => matchesPath(path, root)));
}

/**
 * @param {{kind: string, item?: object, changes?: object, uuids?: string[]}} event
 * @returns {{mode: "structural"|"uses"|"cosmetic"|"none", uuids: string[], reason: string}}
 */
export function classifyItemEvent(event = {}) {
    const kind = String(event.kind ?? "update");
    if (kind === "create" || kind === "delete" || kind === "actorItems") {
        return { mode: "structural", uuids: [], reason: kind };
    }

    const paths = flattenChangedPaths(event.changes ?? {});
    if (paths.length === 0) return { mode: "none", uuids: [], reason: "empty" };

    if (matchesAny(paths, STRUCTURAL_ITEM_PATHS)) {
        return { mode: "structural", uuids: [], reason: "structural-field" };
    }
    if (matchesAny(paths, USES_ITEM_PATHS)) {
        return { mode: "uses", uuids: [], reason: "uses" };
    }
    return { mode: "cosmetic", uuids: [], reason: "cosmetic" };
}

/**
 * @param {Array<{kind: string, item?: object, changes?: object, uuids?: string[]}>} events
 * @returns {{mode: "structural"|"uses"|"cosmetic"|"none", uuids: string[], reasons: string[]}}
 */
export function classifyItemEvents(events = []) {
    const uuids = new Set();
    const reasons = [];
    let mode = "none";
    const rank = { none: 0, cosmetic: 1, uses: 2, structural: 3 };

    for (const event of events) {
        const classified = classifyItemEvent(event);
        reasons.push(classified.reason);
        const uuid = event?.item?.uuid ?? (Array.isArray(event?.uuids) ? event.uuids[0] : null);
        if (typeof uuid === "string" && uuid) uuids.add(uuid);
        if (rank[classified.mode] > rank[mode]) mode = classified.mode;
    }

    return { mode, uuids: [...uuids], reasons };
}

/**
 * @param {object} changes - updateActor changes
 * @returns {{
 *   layoutChanged: boolean,
 *   resources: string[],
 *   itemSummary: boolean,
 *   onlyResources: boolean
 * }}
 */
export function classifyActorChanges(changes = {}) {
    const paths = flattenChangedPaths(changes);

    const moduleFlags = changes?.flags?.[MODULE_ID];
    const layoutChanged = !!(
        (moduleFlags && ("hudLayout" in moduleFlags || "-=hudLayout" in moduleFlags)) ||
        changes?.[`flags.${MODULE_ID}.hudLayout`] !== undefined ||
        changes?.[`flags.${MODULE_ID}.-=hudLayout`] !== undefined
    );

    const resources = [];
    if (matchesAny(paths, HP_PATHS)) resources.push("hp");
    if (matchesAny(paths, SPELL_PATHS)) resources.push("spells");
    if (matchesAny(paths, RESOURCE_PATHS)) resources.push("resources");
    if (matchesAny(paths, PORTRAIT_PATHS)) resources.push("portrait");
    if (changes?.effects || changes?.statuses) resources.push("activeEffects");

    const itemSummary = !!changes?.items;
    const unique = [...new Set(resources)];

    return {
        layoutChanged,
        resources: unique,
        itemSummary,
        onlyResources: !layoutChanged && !itemSummary && unique.length > 0,
    };
}
