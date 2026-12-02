// DOM-state transition for a reused hotbar cell. Clearing happens before the
// new item is applied so stale preparation/level/feat/2H state cannot survive a
// slot swap (for example pact spell -> weapon).

const CELL_DATASET_KEYS = [
    "itemUuid",
    "actionType",
    "activationTypes",
    "activityActionTypes",
    "itemType",
    "preparationMode",
    "level",
    "featType",
];

export function clearCellState(element, parentElement = null) {
    if (!element) return;
    const dataset = element.dataset ?? {};
    for (const key of CELL_DATASET_KEYS) delete dataset[key];
    element.classList?.remove?.("has-2h");
    parentElement?.style?.removeProperty?.("--bg-2h");
}

/**
 * @param {{
 *   element: HTMLElement,
 *   parentElement?: HTMLElement|null,
 *   itemData?: object|null,
 *   activationTypes?: string[],
 *   twoHandedBackground?: string|null
 * }} input
 */
export function applyCellState({
    element,
    parentElement = null,
    itemData = null,
    activationTypes = [],
    twoHandedBackground = null,
} = {}) {
    if (!element) return;
    clearCellState(element, parentElement);
    if (!itemData) return;

    const dataset = element.dataset ?? (element.dataset = {});
    const types = Array.isArray(activationTypes) ? activationTypes.filter(Boolean) : [];
    const actionType = itemData.system?.activation?.type?.toLowerCase()
        ?? itemData.activation?.type?.toLowerCase()
        ?? types[0]
        ?? null;

    if (typeof itemData.uuid === "string") dataset.itemUuid = itemData.uuid;
    if (actionType) dataset.actionType = actionType;
    if (types.length > 0) {
        dataset.activationTypes = types.join(",");
        dataset.activityActionTypes = types.join(",");
    }
    if (itemData.type) dataset.itemType = itemData.type;

    if (itemData.type === "spell") {
        const preparationMode = itemData.system?.method ?? itemData.system?.preparation?.mode;
        if (preparationMode !== undefined && preparationMode !== null) {
            dataset.preparationMode = String(preparationMode);
        }
        const level = itemData.system?.level;
        if (level !== undefined && level !== null) dataset.level = String(level);
    } else if (itemData.type === "feat") {
        dataset.featType = itemData.system?.type?.value || "default";
    }

    if (twoHandedBackground) {
        element.classList?.add?.("has-2h");
        parentElement?.style?.setProperty?.("--bg-2h", twoHandedBackground);
    }
}
