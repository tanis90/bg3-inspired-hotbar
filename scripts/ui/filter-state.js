// Filter matching for every rendered hotbar/weapon cell. Cells are evaluated
// once, so an item with multiple activities cannot be counted twice.

function splitTypes(dataset = {}) {
    const raw = dataset.activationTypes ?? dataset.activityActionTypes ?? "";
    return String(raw).split(",").map((value) => value.trim()).filter(Boolean);
}

export function matchesCellFilter(filter, dataset = {}) {
    if (!filter) return false;
    switch (filter.id) {
        case "spell":
            if (filter.isPact) return dataset.preparationMode === "pact";
            if (filter.isApothecary) return dataset.preparationMode === "apothecary";
            return Number(dataset.level) === Number(filter.level);
        case "feature":
            return dataset.itemType === "feat";
        default: {
            const types = splitTypes(dataset);
            return filter.id === dataset.actionType || types.includes(filter.id);
        }
    }
}

/**
 * @param {{
 *   filters: Array<{data?: object} & object>,
 *   used: Array<object>,
 *   highlighted: object|null,
 *   dataset: object
 * }} input
 * @returns {{isUsed: boolean, isHighlighted: boolean, highlight: string|boolean}}
 */
export function cellFilterFlags({ filters = [], used = [], highlighted = null, dataset = {} }) {
    const filterData = filters.map((filter) => filter?.data ?? filter);
    const usedData = used.map((filter) => filter?.data ?? filter);
    const highlightedData = highlighted ? (highlighted.data ?? highlighted) : null;

    const isUsed = filterData.some((filter) => matchesCellFilter(filter, dataset) && usedData.includes(filter));
    const isHighlighted = matchesCellFilter(highlightedData, dataset);
    const highlight = highlightedData
        ? (isHighlighted && !isUsed ? "highlight" : "excluded")
        : false;
    return { isUsed, isHighlighted, highlight };
}

export function applyCellFilterFlags(element, { isUsed, highlight } = {}) {
    if (!element) return;
    element.classList?.toggle?.("used", !!isUsed);
    element.dataset.highlight = highlight;
}

/**
 * Apply the same filter transaction to all rendered hotbar + weapon cells.
 * Each element is visited exactly once; multi-activity items are still one cell.
 */
export function collectFilterElements(grids = []) {
    const elements = [];
    for (const grid of grids ?? []) {
        for (const cell of grid?.cells?.values?.() ?? []) {
            const element = cell?.element;
            if (element?.classList?.contains?.("has-item")) elements.push(element);
        }
    }
    return elements;
}

export function applyFilterStateToElements(elements, options = {}) {
    const visited = new Set();
    let count = 0;
    for (const element of elements ?? []) {
        if (!element || visited.has(element)) continue;
        visited.add(element);
        applyCellFilterFlags(element, cellFilterFlags({
            ...options,
            dataset: element.dataset ?? {},
        }));
        count += 1;
    }
    return count;
}
