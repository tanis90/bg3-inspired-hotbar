// Lifecycle coordinator for the BG3 HUD.
//
// It owns the derive-vs-patch decision and delegates DOM work to the host
// (BG3Hotbar). It deliberately has no Foundry imports so the decision tree can
// be exercised with Node built-ins and a tiny DOM/host stub.

import { HudDiagnostics } from "./diagnostics.js";
import { ItemEventBatcher } from "./event-batch.js";
import { projectEffective } from "./layout-projection.js";
import { classifyActorChanges, classifyItemEvents } from "./item-changes.js";

function call(host, name, ...args) {
    const fn = host?.[name];
    if (typeof fn !== "function") return undefined;
    return fn.apply(host, args);
}

export class HudController {
    /**
     * @param {{
     *   layout: { read: Function, apply: Function },
     *   host: object,
     *   diagnostics?: HudDiagnostics,
     *   batcher?: ItemEventBatcher
     * }} options
     */
    constructor({ layout, host, diagnostics, batcher } = {}) {
        this.layout = layout;
        this.host = host;
        this.diagnostics = diagnostics ?? new HudDiagnostics();
        this.batcher = batcher ?? new ItemEventBatcher((events) => this.handleItemEvents(events));
        this.lastRead = null;
        this.lastProjection = null;
        this._applying = false;
    }

    get counters() {
        return this.diagnostics.snapshot();
    }

    get isApplying() {
        return this._applying;
    }

    _requireLayout() {
        if (!this.layout || typeof this.layout.read !== "function") {
            throw new Error("BG3 Hotbar layout API is unavailable");
        }
        return this.layout;
    }

    /**
     * Read the core layout and project it. This is the only place that counts
     * a derive. Resource-only updates never reach it.
     */
    async readProjection(actor, reason = "derive", options = {}) {
        if (!actor) throw new Error("HudController.readProjection requires an actor");
        const layout = this._requireLayout();
        this.diagnostics.derive(reason);
        const read = await layout.read(actor);
        const projection = projectEffective(read, { baseSpec: options.baseSpec });
        this.lastRead = read;
        this.lastProjection = projection;
        call(this.host, "onLayoutRead", read, projection);
        return { read, projection };
    }

    async initial(actor, options = {}) {
        const { read, projection } = await this.readProjection(actor, options.reason ?? "initial", options);
        call(this.host, "applyProjection", projection, { read });
        this.diagnostics.fullRender(options.reason ?? "initial");
        await call(this.host, "fullRender");
        return { read, projection };
    }

    async reactivate(actor, options = {}) {
        return this.syncLayout(actor, options.reason ?? "reactivate", options);
    }

    async syncLayout(actor, reason = "layout-sync", options = {}) {
        if (!actor) return null;
        const { read, projection } = await this.readProjection(actor, reason, options);
        call(this.host, "applyProjection", projection, { read });
        await call(this.host, "syncProjection", projection, {
            read,
            reason,
            changedUuids: options.changedUuids ?? null,
        });
        return { read, projection };
    }

    queueItemEvent(event) {
        return this.batcher.push(event);
    }

    async flushItemEvents() {
        return this.batcher.flushNow();
    }

    async onActorUpdate(actor, changes) {
        const decision = classifyActorChanges(changes);

        if (decision.layoutChanged) {
            // Our own layout.apply already synced after the write; ignore the
            // echo hook while it is in flight.
            if (this._applying) return decision;
            await this.syncLayout(actor, "layout-flag", {
                baseSpec: this.host?.getBaseSpec?.(),
            });
            return decision;
        }

        if (decision.resources.length > 0) {
            this.diagnostics.resourceRefresh(decision.resources.join(","));
            call(this.host, "refreshResources", decision.resources);
        }

        if (decision.itemSummary) {
            this.queueItemEvent({ kind: "actorItems", actor });
        }

        return decision;
    }

    async handleItemEvents(events = []) {
        const relevant = events.filter((event) => {
            if (typeof this.host?.isEventRelevant !== "function") return true;
            return this.host.isEventRelevant(event);
        });
        if (relevant.length === 0) return { mode: "none", uuids: [], reasons: [] };

        this.diagnostics.itemBatch(relevant.length, "item-events");
        const decision = classifyItemEvents(relevant);

        if (decision.mode === "uses") {
            this.diagnostics.resourceRefresh("uses");
            await call(this.host, "patchUses", decision.uuids);
            return decision;
        }
        if (decision.mode === "cosmetic") {
            await call(this.host, "patchCells", decision.uuids);
            return decision;
        }
        if (decision.mode === "structural") {
            const actor = call(this.host, "getActor") ?? relevant.find((e) => e?.actor)?.actor ?? null;
            if (actor) {
                await this.syncLayout(actor, "item-events", {
                    baseSpec: this.host?.getBaseSpec?.(),
                    changedUuids: decision.uuids,
                });
            }
        }
        return decision;
    }

    /**
     * Persist explicit user operations through the core, then refresh the UI
     * from the core's authoritative state. Display/render paths never call this.
     */
    async apply(actor, operations, options = {}) {
        if (!actor) throw new Error("HudController.apply requires an actor");
        const layout = this._requireLayout();
        if (typeof layout.apply !== "function") {
            throw new Error("BG3 Hotbar layout API cannot apply operations");
        }
        this._applying = true;
        try {
            const result = await layout.apply(actor, operations, options);
            this.diagnostics.layoutApply(Array.isArray(operations) ? operations.map((op) => op?.op).join(",") : null);
            if (!options.dryRun) {
                // The core already read the actor back before resolving apply;
                // project that authoritative result instead of deriving again.
                const read = {
                    actorUuid: result.actorUuid,
                    effective: result.after,
                    layout: result?.diff?.layout?.after ?? null,
                    readState: result.readState,
                };
                const projection = projectEffective(read, { baseSpec: this.host?.getBaseSpec?.() });
                this.lastRead = read;
                this.lastProjection = projection;
                call(this.host, "onLayoutRead", read, projection);
                call(this.host, "applyProjection", projection, { read });
                await call(this.host, "syncProjection", projection, {
                    read,
                    reason: "layout-apply",
                    changedUuids: null,
                });
            }
            return result;
        } finally {
            this._applying = false;
        }
    }
}
