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

function unescapePointerToken(token) {
    return String(token).replace(/~1/g, "/").replace(/~0/g, "~");
}

/**
 * Normalize a JSON Patch path from the remote bridge (`/foundry/...`) to the
 * same dotted path shape used by local Foundry `changes` objects.
 */
export function patchPathToPath(path) {
    let raw = String(path ?? "");
    if (raw === "/foundry") return "";
    if (raw.startsWith("/foundry/")) raw = raw.slice("/foundry/".length);
    else if (raw.startsWith("/")) raw = raw.slice(1);
    return raw.split("/")
        .filter(Boolean)
        .map(unescapePointerToken)
        .join(".");
}

function isPatchArray(value) {
    return Array.isArray(value)
        && value.length > 0
        && value.every((entry) => entry && typeof entry === "object"
            && typeof entry.op === "string" && typeof entry.path === "string");
}

function flattenPatchPaths(operations) {
    const paths = [];
    for (const operation of operations) {
        const path = patchPathToPath(operation.path);
        if (path) paths.push(path);
        if (typeof operation.from === "string") {
            const from = patchPathToPath(operation.from);
            if (from) paths.push(from);
        }
    }
    return [...new Set(paths)];
}

export function flattenChangedPaths(changes, prefix = "") {
    if (!changes || typeof changes !== "object") return [];
    if (isPatchArray(changes)) {
        const paths = flattenPatchPaths(changes);
        return prefix ? paths.map((path) => `${prefix}.${path}`) : paths;
    }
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

function isHudLayoutPath(path) {
    const root = `flags.${MODULE_ID}.hudLayout`;
    return path === `flags.${MODULE_ID}`
        || path === root
        || path.startsWith(`${root}.`)
        || path === `flags.${MODULE_ID}.-=hudLayout`
        || path.startsWith(`flags.${MODULE_ID}.-=hudLayout.`);
}

function classifyItemPaths(paths) {
    let structural = false;
    let uses = false;
    for (const path of paths) {
        if (path !== "items" && !path.startsWith("items.")) continue;
        if (path === "items") {
            structural = true;
            continue;
        }
        const rest = path.slice("items.".length);
        const dot = rest.indexOf(".");
        const itemPath = dot === -1 ? "" : rest.slice(dot + 1);
        if (!itemPath) {
            // Whole item add/replace/remove at /foundry/items/<index> or "-".
            structural = true;
        } else if (matchesAny([itemPath], STRUCTURAL_ITEM_PATHS)) {
            structural = true;
        } else if (matchesAny([itemPath], USES_ITEM_PATHS)) {
            uses = true;
        } else {
            // Name/image/flags changes still need the cell refreshed; deriving
            // is safe and avoids guessing the UUID from an array index.
            structural = true;
        }
    }
    return { structural, uses };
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
    const patch = isPatchArray(changes);

    const moduleFlags = !patch ? changes?.flags?.[MODULE_ID] : null;
    const layoutChanged = !!(
        (moduleFlags && ("hudLayout" in moduleFlags || "-=hudLayout" in moduleFlags)) ||
        (!patch && (changes?.[`flags.${MODULE_ID}.hudLayout`] !== undefined
            || changes?.[`flags.${MODULE_ID}.-=hudLayout`] !== undefined)) ||
        paths.some((path) => isHudLayoutPath(path))
    );

    const resources = [];
    if (matchesAny(paths, HP_PATHS)) resources.push("hp");
    if (matchesAny(paths, SPELL_PATHS)) resources.push("spells");
    if (matchesAny(paths, RESOURCE_PATHS)) resources.push("resources");
    if (matchesAny(paths, PORTRAIT_PATHS)) resources.push("portrait");
    if ((!patch && (changes?.effects || changes?.statuses))
        || paths.some((path) => path === "effects" || path.startsWith("effects.")
            || path === "statuses" || path.startsWith("statuses."))) {
        resources.push("activeEffects");
    }

    const itemPaths = classifyItemPaths(paths);
    if (itemPaths.uses && !itemPaths.structural) resources.push("uses");

    // Direct structural actor fields (e.g. a patch targeting system.identifier)
    // also require a derive; patch values are never treated as snapshots.
    const directStructural = paths.some((path) =>
        matchesAny([path], STRUCTURAL_ITEM_PATHS) && !path.startsWith("items."));
    const itemSummary = !!(!patch && changes?.items) || itemPaths.structural || directStructural;
    const unique = [...new Set(resources)];

    return {
        layoutChanged,
        resources: unique,
        itemSummary,
        onlyResources: !layoutChanged && !itemSummary && unique.length > 0,
        patch,
        paths,
    };
}
