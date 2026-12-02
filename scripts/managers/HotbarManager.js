// Hotbar Manager Component
//
// Owns the in-memory container shape used by the components. The Actor source
// of truth is always `layout.read(actor).effective`; this class only stores the
// projection and turns explicit UI edits into `layout.apply` operations.

import { BG3CONFIG } from '../utils/config.js';
import { applyProjectionToContainers } from '../ui/layout-projection.js';
import { buildLayoutOperations } from '../ui/layout-diff.js';

export class HotbarManager {
    constructor() {
        this.containers = {};
        this.currentTokenId = null;
        this.layoutRead = null;
        this.layout = null;
        this.projection = null;
        this.layoutActiveSet = 0;
        this._committedLocations = {};
        this._gmSnapshot = null;

        this.globalMenu = null;

        this._initializeContainers();
    }

    get token() {
        return canvas?.tokens?.get(this.currentTokenId) ?? null;
    }

    get actor() {
        return this.token?.actor ?? null;
    }

    get isGMHotbar() {
        return !this.actor && this.canGMHotbar();
    }

    _initializeContainers() {
        Object.entries(BG3CONFIG.CONTAINERSDATA).forEach(([index, data]) => {
            this.containers[index] = [];
            for (let i = 0; i < data.count; i++) {
                const config = data.config ?? {};
                this.containers[index].push({
                    cols: config.cols,
                    rows: config.rows,
                    items: {},
                    ...(config.class ? { class: [...config.class] } : {}),
                    ...(config.type ? { type: config.type } : {}),
                    ...(config.for ? { for: config.for } : {}),
                    ...(config.delOnly !== undefined ? { delOnly: config.delOnly } : {}),
                    ...(config.allowDuplicate !== undefined ? { allowDuplicate: config.allowDuplicate } : {}),
                    id: `${index}-container`,
                    index: i,
                });
            }
        });
    }

    getBaseSpec() {
        const spec = {};
        for (const type of ['hotbar', 'weapon', 'combat']) {
            spec[type] = (this.containers[type] ?? []).map((container) => ({
                cols: container.cols,
                rows: container.rows,
            }));
        }
        return spec;
    }

    convertOldFormat(savedData) {
        return [foundry.utils.deepClone(savedData.containers), foundry.utils.deepClone(savedData.weaponsContainers), foundry.utils.deepClone(savedData.combatContainer)];
    }

    canGMHotbar() {
        return !this.actor && game.user.isGM && game.settings.get(BG3CONFIG.MODULE_NAME, 'enableGMHotbar') && game.settings.get(BG3CONFIG.MODULE_NAME, 'uiEnabled');
    }

    /**
     * Replace the rendered items from the core projection. Rows/cols and other
     * UI-only fields stay untouched.
     */
    applyProjection(projection, { read = null } = {}) {
        if (!projection) return;
        const extras = new Map();
        for (const type of ['hotbar', 'weapon', 'combat']) {
            for (const container of this.containers[type] ?? []) {
                for (const entry of Object.values(container.items ?? {})) {
                    if (entry?.uuid && entry.containerLayout) extras.set(entry.uuid, entry.containerLayout);
                }
            }
        }
        applyProjectionToContainers(this.containers, projection);
        if (extras.size > 0) {
            for (const type of ['hotbar', 'weapon', 'combat']) {
                for (const container of this.containers[type] ?? []) {
                    for (const entry of Object.values(container.items ?? {})) {
                        if (entry?.uuid && extras.has(entry.uuid)) entry.containerLayout = extras.get(entry.uuid);
                    }
                }
            }
        }
        this.projection = projection;
        this.layoutRead = read ?? this.layoutRead;
        this.layout = read ? (read.layout ?? null) : this.layout;
        this.layoutActiveSet = Number.isFinite(Number(projection.activeSet)) ? Number(projection.activeSet) : 0;
        this._committedLocations = JSON.parse(JSON.stringify(projection.snapshot ?? {}));
    }

    /**
     * Display never calls this. Explicit user edits (drag/drop, remove, clear,
     * sort, auto-populate) call it; differences are persisted through the core.
     */
    async persist() {
        if (!this.actor) return this._persistGMHotbar();

        const actorUuids = new Set(Array.from(this.actor.items ?? [], (item) => item.uuid));
        const current = this._collectLocations(actorUuids);
        const operations = buildLayoutOperations({
            locations: current,
            committed: this._committedLocations ?? {},
            actorUuids,
            isPersistable: (location) => this._isPersistableLocation(location),
        });

        if (operations.length === 0) return null;

        const controller = ui.BG3HOTBAR?.controller;
        if (!controller) {
            console.warn('BG3 Hotbar | Layout controller unavailable; edit kept in memory only.');
            return null;
        }
        try {
            return await controller.apply(this.actor, operations, { baseSpec: this.getBaseSpec() });
        } catch (error) {
            console.error('BG3 Hotbar | Layout apply failed:', error);
            ui.notifications?.warn?.('Hotbar layout change could not be saved.');
            // Re-read the authoritative state so the UI does not keep a
            // speculative local edit.
            await controller.reactivate(this.actor, {
                reason: 'apply-recovery',
                baseSpec: this.getBaseSpec(),
            }).catch(() => {});
            return null;
        }
    }

    async _persistGMHotbar() {
        if (!this.canGMHotbar()) return null;
        // GM hotbar has no Actor/hudLayout. Keep its legacy settings payload,
        // but only when an explicit user edit changed something.
        const payload = foundry.utils.deepClone(this.containers);
        const serialized = JSON.stringify(payload);
        if (serialized === this._gmSnapshot) return null;
        this._gmSnapshot = serialized;
        return game.settings.set(BG3CONFIG.MODULE_NAME, 'gmHotbarData', payload);
    }

    _collectLocations(allowedUuids = null) {
        const locations = [];
        for (const type of ['hotbar', 'weapon', 'combat']) {
            const containers = this.containers[type] ?? [];
            containers.forEach((container, index) => {
                for (const [slot, entry] of Object.entries(container.items ?? {})) {
                    const uuid = entry?.uuid;
                    if (typeof uuid !== 'string' || !uuid) continue;
                    if (allowedUuids && !allowedUuids.has(uuid)) continue;
                    locations.push({ uuid, container: type, index, slot });
                }
            });
        }
        return locations;
    }

    isActorItemUuid(uuid) {
        if (!this.actor) return true;
        if (typeof uuid !== 'string' || !uuid) return false;
        return Array.from(this.actor.items ?? []).some((item) => item.uuid === uuid);
    }

    _isPersistableLocation(location) {
        const config = BG3CONFIG.CONTAINERSDATA?.[location.container]?.config;
        if (!config) return false;
        const match = String(location.slot ?? '').match(/^(\d+)-(\d+)$/);
        if (!match) return false;
        const col = Number(match[1]);
        const row = Number(match[2]);
        return col >= 0 && col < config.cols && row >= 0 && row < config.rows;
    }

    /**
     * Read-only legacy loader for the GM hotbar. Actor layouts are loaded by
     * HudController through `layout.read`.
     */
    async _loadTokenData() {
        if (this.actor) return;
        await this._loadGMData();
    }

    async _loadGMData() {
        const saved = game.settings.get(BG3CONFIG.MODULE_NAME, 'gmHotbarData');
        this._initializeContainers();
        if (!saved) {
            this.layoutRead = null;
            this.layout = null;
            this.projection = null;
            this._gmSnapshot = JSON.stringify(this.containers);
            return;
        }

        const data = foundry.utils.deepClone(saved);
        if (data?.hotbar) {
            for (const type of ['hotbar', 'weapon', 'combat']) {
                if (!Array.isArray(data[type])) continue;
                data[type].forEach((container) => {
                    const target = this.containers[type]?.[container.index];
                    if (!target) return;
                    if (container.cols) target.cols = container.cols;
                    if (container.rows) target.rows = container.rows;
                    target.items = container.items ?? {};
                });
            }
        }
        this._gmSnapshot = JSON.stringify(this.containers);
    }

    // Legacy entry points retained for external callers. They must not delete
    // old flags or force a full render.
    async cleanupTokenData(tokenId) {
        console.debug('BG3 Hotbar | cleanupTokenData is a no-op; legacy config is read-only.');
    }

    async socketUpdateData() {
        // updateActor fires on every client; HudController handles layout changes.
    }
}
