// Structured activation types for filtering. An item with multiple activities
// still produces one entry per hotbar cell; callers only use this set to decide
// whether the cell matches the action/bonus/reaction filters.

export function collectActivationTypes(item) {
    const types = new Set();

    const add = (value) => {
        if (typeof value !== "string") return;
        const normalized = value.trim().toLowerCase();
        if (!normalized || normalized === "none") return;
        types.add(normalized);
    };

    const activities = item?.system?.activities;
    if (activities) {
        let values = [];
        if (typeof activities.values === "function") {
            values = Array.from(activities.values());
        } else if (Array.isArray(activities)) {
            values = activities;
        } else if (typeof activities === "object") {
            values = Object.values(activities);
        }
        for (const activity of values) {
            add(activity?.activation?.type);
            add(activity?.activationType);
        }
    }

    add(item?.system?.activation?.type);
    add(item?.activation?.type);

    return [...types];
}
