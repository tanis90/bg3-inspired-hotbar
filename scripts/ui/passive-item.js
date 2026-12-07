// Passive-feature predicate shared with the layout core's classification rule.
// The UI receives raw Foundry Items, while the core may expose `isPassiveItem`
// for its normalized item shape; this wrapper keeps both paths consistent.

import * as LayoutClassify from "../layout/classify.js";

const coreIsPassiveItem = typeof LayoutClassify.isPassiveItem === "function"
    ? LayoutClassify.isPassiveItem
    : null;

function activityValues(activities) {
    if (!activities) return [];
    if (Array.isArray(activities)) return activities;
    if (typeof activities.values === "function") return Array.from(activities.values());
    if (typeof activities === "object") return Object.values(activities);
    return [];
}

function activeType(activity) {
    const type = activity?.activation?.type ?? activity?.activationType;
    return typeof type === "string" && type.trim() !== "" && type.toLowerCase() !== "none";
}

/**
 * Raw Foundry Item version of the core's passive rule: a feat is passive when
 * it has no active activation. Activities are allowed to exist as long as all
 * of their activation types are `none` (or absent).
 */
export function rawIsPassiveItem(item) {
    const itemType = item?.itemType ?? item?.type;
    if (itemType !== "feat") return false;

    if (typeof item?.hasActiveActivation === "boolean") {
        return !item.hasActiveActivation;
    }

    for (const activity of activityValues(item?.system?.activities)) {
        if (activeType(activity)) return false;
    }

    const legacy = item?.system?.activation?.type ?? item?.activation?.type;
    if (typeof legacy === "string" && legacy.trim() !== "" && legacy.toLowerCase() !== "none") {
        return false;
    }
    return true;
}

export function isPassiveItem(item) {
    if (coreIsPassiveItem) {
        try {
            // Trust the core only when it positively identifies a passive; the
            // raw fallback covers the normalized-vs-raw shape difference.
            if (coreIsPassiveItem(item) === true) return true;
        } catch (error) {
            // Fall through to the raw predicate.
        }
    }
    return rawIsPassiveItem(item);
}
