// Item update manager
//
// Converts Item document hooks into coalesced UI transactions. It never
// mutates actor flags, never auto-adds items to the hotbar, and never persists
// containersConfig. Structural item changes re-derive the layout once per
// batch; uses/quantity changes patch only the affected cell badges.

export class ItemUpdateManager {
    constructor() {
        this._registerHooks();
    }

    _registerHooks() {
        Hooks.on("updateItem", this._handleItemUpdate.bind(this));
        Hooks.on("createItem", this._handleItemCreate.bind(this));
        Hooks.on("deleteItem", this._handleItemDelete.bind(this));
    }

    _handleItemUpdate(item, changes, options, userId) {
        this._queue('update', item, changes, options);
    }

    _handleItemCreate(item, options, userId) {
        this._queue('create', item, null, options);
    }

    _handleItemDelete(item, options, userId) {
        this._queue('delete', item, null, options);
    }

    _queue(kind, item, changes, options) {
        const hotbar = ui.BG3HOTBAR;
        if (!hotbar?.controller || !hotbar?.manager) return;
        const actor = item?.parent;
        if (!actor) return;
        if (typeof hotbar._isItemActorCurrent === 'function' && !hotbar._isItemActorCurrent(actor)) return;

        hotbar.controller.queueItemEvent({ kind, item, actor, changes: changes ?? {}, options });
    }

    /**
     * Kept for compatibility with older call sites. Now just refreshes the
     * authoritative projection for the current actor; it does not delete flag
     * data or rebuild cells directly.
     */
    async cleanupInvalidItems(actor = ui.BG3HOTBAR?.manager?.actor) {
        if (!actor || !ui.BG3HOTBAR?.controller) return;
        await ui.BG3HOTBAR.controller.reactivate(actor, { reason: 'cleanup-invalid-items' });
    }
}
