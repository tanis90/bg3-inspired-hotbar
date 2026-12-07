// Internal, observable counters. No __MT_* globals are introduced; the live
// snapshot is exposed read-only through `ui.BG3HOTBAR.diagnostics`.

const EMPTY = Object.freeze({
    deriveCount: 0,
    fullRenderCount: 0,
    cellPatchCount: 0,
    sectionPatchCount: 0,
    resourceRefreshCount: 0,
    itemEventBatches: 0,
    itemEventCount: 0,
    layoutApplyCount: 0,
    lastReason: null,
});

export class HudDiagnostics {
    constructor() {
        this._values = { ...EMPTY };
    }

    increment(name, amount = 1, reason = null) {
        if (!(name in this._values)) return;
        this._values[name] += amount;
        if (reason) this._values.lastReason = reason;
        return this._values[name];
    }

    derive(reason = null) {
        return this.increment("deriveCount", 1, reason);
    }

    fullRender(reason = null) {
        return this.increment("fullRenderCount", 1, reason);
    }

    cellPatches(count = 1, reason = null) {
        return this.increment("cellPatchCount", count, reason);
    }

    sectionPatches(count = 1, reason = null) {
        return this.increment("sectionPatchCount", count, reason);
    }

    resourceRefresh(kind = null) {
        return this.increment("resourceRefreshCount", 1, kind);
    }

    layoutApply(reason = null) {
        return this.increment("layoutApplyCount", 1, reason);
    }

    itemBatch(count = 0, reason = null) {
        this.increment("itemEventBatches", 1, reason);
        this.increment("itemEventCount", count);
    }

    reset() {
        this._values = { ...EMPTY };
    }

    snapshot() {
        return Object.freeze({ ...this._values });
    }
}

export { EMPTY as EMPTY_DIAGNOSTICS };
