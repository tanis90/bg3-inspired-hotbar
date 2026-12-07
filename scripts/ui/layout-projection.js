// Pure projection of the layout core's `effective` payload into the
// container/slot shape the existing BG3 components render.
//
// The core owns placement rules. This module never decides *which* item is
// shown; it only maps the core's ordered sections/entries to grid slots.

const CONTAINER_TYPES = new Set(["hotbar", "weapon", "combat"]);

const DEFAULT_BASE_SPEC = {
    hotbar: [
        { cols: 5, rows: 3 },
        { cols: 5, rows: 3 },
        { cols: 5, rows: 3 },
    ],
    weapon: [
        { cols: 2, rows: 1 },
        { cols: 2, rows: 1 },
        { cols: 2, rows: 1 },
    ],
    combat: [{ cols: 2, rows: 3 }],
};

function firstFiniteNumber(values) {
    for (const value of values) {
        const n = Number(value);
        if (Number.isFinite(n)) return n;
    }
    return null;
}

function sectionTokens(raw) {
    return String(raw ?? "")
        .toLowerCase()
        .replace(/[_:/.\\]+/g, "-")
        .split("-")
        .filter(Boolean);
}

/**
 * Resolve a section descriptor to a render container.
 * Accepts both explicit `{ container, index }` and id conventions such as
 * `hotbar-0`, `weapon:1`, `combat`, `passive-features`.
 */
export function resolveSectionTarget(section = {}) {
    const rawId = section.id ?? section.section ?? section.key ?? "";
    const tokens = sectionTokens(rawId);

    const explicitContainer = String(
        section.container ?? section.containerType ?? section.kind ?? section.type ?? ""
    ).toLowerCase();
    const explicitIndex = firstFiniteNumber([section.index, section.containerIndex, section.setIndex]);

    const hasPassive = explicitContainer === "passive" ||
        tokens.includes("passive") || tokens.includes("passives");
    const hasActive = explicitContainer === "active" ||
        tokens.includes("active") || tokens.includes("actives") || tokens.includes("effects");

    if (hasPassive) return { kind: "passive", container: null, index: null };
    if (hasActive) return { kind: "active", container: null, index: null };

    let container = CONTAINER_TYPES.has(explicitContainer) ? explicitContainer : null;
    if (!container) {
        if (tokens.includes("combat") || tokens.includes("common")) {
            container = "combat";
        } else if (tokens.includes("weapon") || tokens.includes("weapons")) {
            container = "weapon";
        } else if (tokens.includes("hotbar")) {
            container = "hotbar";
        }
    }
    if (!container) return { kind: "unknown", container: null, index: null };

    const tokenIndex = firstFiniteNumber(tokens.filter((t) => /^\d+$/.test(t)).map(Number));
    return {
        kind: "grid",
        container,
        index: Math.max(0, tokenIndex ?? explicitIndex ?? 0),
    };
}

function normalizeUuid(entry) {
    const value = typeof entry === "string" ? entry : entry?.uuid;
    return typeof value === "string" && value.length > 0 ? value : null;
}

function parseSlot(slot) {
    if (typeof slot !== "string") return null;
    const match = slot.match(/(\d+)\s*-\s*(\d+)\s*$/);
    if (!match) return null;
    return { col: Number(match[1]), row: Number(match[2]) };
}

function slotKey(col, row) {
    return `${col}-${row}`;
}

function slotFromLinear(index, cols, rows) {
    if (!Number.isFinite(index) || index < 0) return null;
    const row = Math.floor(index / cols);
    const col = index % cols;
    if (row >= rows) return null;
    return slotKey(col, row);
}

function normalizeBaseSpec(baseSpec) {
    const spec = baseSpec ?? DEFAULT_BASE_SPEC;
    const normalized = { hotbar: [], weapon: [], combat: [] };
    for (const type of Object.keys(normalized)) {
        const entries = spec?.[type];
        if (!Array.isArray(entries)) continue;
        normalized[type] = entries.map((entry) => ({
            cols: Math.max(1, Number(entry?.cols) || 1),
            rows: Math.max(1, Number(entry?.rows) || 1),
        }));
    }
    if (normalized.hotbar.length === 0) normalized.hotbar = DEFAULT_BASE_SPEC.hotbar.map((e) => ({ ...e }));
    if (normalized.weapon.length === 0) normalized.weapon = DEFAULT_BASE_SPEC.weapon.map((e) => ({ ...e }));
    if (normalized.combat.length === 0) normalized.combat = DEFAULT_BASE_SPEC.combat.map((e) => ({ ...e }));
    return normalized;
}

function containerMeta(spec, type, index) {
    const list = spec[type] ?? [];
    return list[index] ?? null;
}

/**
 * @param {object} read - result of `layout.read(actor)`, or `{ effective, readState, layout }`.
 * @param {{ baseSpec?: object }} [options]
 * @returns {{
 *   items: Record<string, Record<string, {uuid: string}>>,
 *   snapshot: Record<string, Array<{container: string, index: number, slot: string}>>,
 *   sections: Array<{id: string, container: string, index: number}>,
 *   passiveUuids: string[],
 *   hasPassiveSection: boolean,
 *   activeUuids: string[],
 *   hasActiveSection: boolean,
 *   hidden: string[],
 *   activeSet: number,
 *   signature: string|null,
 *   hasLayout: boolean
 * }}
 */
export function projectEffective(read, { baseSpec } = {}) {
    const spec = normalizeBaseSpec(baseSpec);
    const items = {};
    for (const type of Object.keys(spec)) {
        spec[type].forEach((_, index) => {
            items[`${type}:${index}`] = {};
        });
    }

    const snapshot = {};
    const sections = [];
    const passiveUuids = [];
    const activeUuids = [];
    let hasPassiveSection = false;
    let hasActiveSection = false;

    const addSnapshot = (uuid, location) => {
        const list = snapshot[uuid] ?? (snapshot[uuid] = []);
        const exists = list.some((l) =>
            l.container === location.container &&
            l.index === location.index &&
            l.slot === location.slot
        );
        if (!exists) list.push(location);
    };

    const placeEntry = (entry, target, cursor) => {
        const uuid = normalizeUuid(entry);
        if (!uuid) return false;
        const meta = containerMeta(spec, target.container, target.index);
        if (!meta) return false;
        const bucket = items[`${target.container}:${target.index}`];
        if (!bucket) return false;
        // A single UUID is rendered once per container even when the item has
        // multiple activities (activityUuid must not duplicate the cell).
        const alreadyPresent = Object.values(bucket).some((value) => value?.uuid === uuid);
        if (alreadyPresent) return false;

        let key = null;
        const explicitSlot = parseSlot(entry?.slot);
        if (explicitSlot && explicitSlot.col < meta.cols && explicitSlot.row < meta.rows) {
            const candidate = slotKey(explicitSlot.col, explicitSlot.row);
            if (!bucket[candidate]) key = candidate;
        }
        // `entry.index` in the core effective payload is the container index,
        // not a slot index; only an explicit slot or the sequential cursor may
        // choose a grid position here.
        if (!key) {
            while (cursor.value < meta.cols * meta.rows) {
                const candidate = slotFromLinear(cursor.value, meta.cols, meta.rows);
                cursor.value += 1;
                if (candidate && !bucket[candidate]) {
                    key = candidate;
                    break;
                }
            }
        }
        if (!key) return false;

        bucket[key] = { uuid };
        addSnapshot(uuid, { container: target.container, index: target.index, slot: key });
        return true;
    };

    const effective = read?.effective ?? {};
    const rawSections = Array.isArray(effective?.sections) ? effective.sections : [];
    let unknownHotbarCursor = 0;

    for (const section of rawSections) {
        if (!section || typeof section !== "object") continue;
        const resolved = resolveSectionTarget(section);
        const entries = Array.isArray(section.entries) ? section.entries : [];

        if (resolved.kind === "passive") {
            hasPassiveSection = true;
            for (const entry of entries) {
                const uuid = normalizeUuid(entry);
                if (uuid && !passiveUuids.includes(uuid)) passiveUuids.push(uuid);
            }
            continue;
        }
        if (resolved.kind === "active") {
            hasActiveSection = true;
            for (const entry of entries) {
                const uuid = normalizeUuid(entry);
                if (uuid && !activeUuids.includes(uuid)) activeUuids.push(uuid);
            }
            continue;
        }

        let target = resolved;
        if (resolved.kind === "unknown") {
            // Unknown section ids still need to render somewhere. Keep them
            // ordered in the hotbar rather than dropping data silently.
            const count = spec.hotbar.length;
            if (count === 0) continue;
            target = { kind: "grid", container: "hotbar", index: unknownHotbarCursor % count };
            unknownHotbarCursor += 1;
        }

        const cursor = { value: 0 };
        for (const entry of entries) {
            // Entry-level container/index wins when present. This lets the core
            // return one `hotbar` section with explicit placements.
            const entryContainer = String(entry?.container ?? "").toLowerCase();
            const entryTarget = CONTAINER_TYPES.has(entryContainer)
                ? {
                    kind: "grid",
                    container: entryContainer,
                    index: Math.max(0, Number(entry?.containerIndex ?? entry?.indexContainer ?? target.index ?? 0)),
                }
                : target;
            placeEntry(entry, entryTarget, cursor);
        }

        sections.push({
            id: String(section.id ?? section.section ?? ""),
            container: target.container,
            index: target.index,
        });
    }

    const layout = read?.layout ?? null;
    const hidden = Array.isArray(layout?.hidden) ? layout.hidden.filter((uuid) => typeof uuid === "string") : [];

    return {
        items,
        snapshot,
        sections,
        passiveUuids,
        hasPassiveSection,
        activeUuids,
        hasActiveSection,
        hidden,
        activeSet: Number.isFinite(Number(layout?.activeSet)) ? Number(layout.activeSet) : 0,
        signature: read?.readState?.signature ?? null,
        hasLayout: !!layout,
    };
}

/**
 * Convert projected items into the shape stored on HotbarManager containers.
 * Mutates each container's `items` but preserves rows/cols and other UI data.
 */
export function applyProjectionToContainers(containers, projection) {
    for (const type of ["hotbar", "weapon", "combat"]) {
        const list = containers?.[type];
        if (!Array.isArray(list)) continue;
        list.forEach((container, index) => {
            const next = projection?.items?.[`${type}:${index}`] ?? {};
            container.items = next;
        });
    }
    return containers;
}

export { DEFAULT_BASE_SPEC };
