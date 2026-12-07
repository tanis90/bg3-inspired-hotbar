import { BG3Component } from "../component.js";
import { GridCell } from "./GridCell.js";
import { ContainerPopover } from "./ContainerPopover.js";
import { diffSlotMaps, normalizeSlotMap } from "../../ui/cell-diff.js";

export class GridContainer extends BG3Component {
    constructor(data, parent) {
        super(data, parent);
        this.index = 0;
        this.id = null;
        this.targetItem = null;
        this.locked = false;
        this.cells = new Map();
        this._itemsSnapshot = {};
        this._renderedShape = null;
    }

    get classes() {
        return [...['bg3-hotbar-subcontainer'], ...(this.data?.class ?? [])];
    }

    async menuItemAction(action) {
        switch (action) {
            case 'populate':
            case 'sort':
                // Retired from reachable UI. Keep the action name fail-closed
                // for old callers instead of silently rewriting items.
                console.warn(`BG3 Hotbar | "${action}" is retired and was skipped.`);
                return false;
            case 'clear':
                // Handle both regular containers and container popovers
                if (this.id.startsWith('container_')) {
                    // Container popover - save empty layout to parent item
                    const popover = ContainerPopover.activePopover;
                    if (popover) {
                        this.data.items = {};
                        await this.render();
                        await popover.saveContainerLayout({});
                    }
                } else if (ui.BG3HOTBAR.manager.containers[this.id]) {
                    // Regular containers
                    ui.BG3HOTBAR.manager.containers[this.id][this.index].items = {};
                    this.data.items = {};
                    await this.render();
                    await ui.BG3HOTBAR.manager.persist();
                }
                break;
            default:
                break;
        }
    }

    _gridShape() {
        return `${this.data.cols}x${this.data.rows}`;
    }

    async render() {
        await super.render();
        // Full render is only used for first paint or an explicit row/col
        // change. Normal item updates go through syncItems().
        this.element.innerHTML = '';
        this.components = [];
        this.cells.clear();
        this.element.style.setProperty('--cols', this.data.cols);
        this.element.style.setProperty('--rows', this.data.rows);
        for(let r = 0; r < this.data.rows; r++) {
            for(let c = 0; c < this.data.cols; c++) {
                const slot = `${c}-${r}`;
                const item = this.data?.items?.[slot] ?? null;
                const cell = new GridCell({row: r, col: c, item: item}, this);
                this.cells.set(slot, cell);
                this.addComponent(cell);
            }
        }
        for(const cell of this.components) this.element.appendChild(cell.element);
        await Promise.all(this.components.map((cell) => cell.render()));
        this._itemsSnapshot = normalizeSlotMap(this.data?.items ?? {});
        this._renderedShape = this._gridShape();

        // A full section re-render replaces cell elements; restore the current
        // filter marks immediately for hotbar/weapon/popover grids.
        ui.BG3HOTBAR?.components?.container?.components?.filterContainer?.updateCellFilterState?.();

        return this.element;
    }

    /**
     * Patch only the slots whose uuid changed. Existing cell elements (and
     * therefore focus/drag listeners) are preserved.
     * @returns {Promise<number>} number of patched cells
     */
    async syncItems(items) {
        const nextItems = normalizeSlotMap(items ?? {});
        this.data.items = items ?? {};

        if (this._renderedShape !== this._gridShape()) {
            await this.render();
            return this.cells.size;
        }

        const diff = diffSlotMaps(this._itemsSnapshot, nextItems);
        let patched = 0;
        for (const slot of diff.dirtySlots) {
            const cell = this.cells.get(slot);
            if (!cell) continue;
            cell.setItem(this.data.items?.[slot] ?? null);
            await cell.render();
            patched++;
        }
        this._itemsSnapshot = nextItems;
        return patched;
    }

    /**
     * Re-render cells that currently show one of the supplied UUIDs. Used for
     * cosmetic item changes that stay in the same slot.
     */
    async patchUuids(uuids) {
        const wanted = uuids instanceof Set ? uuids : new Set(uuids ?? []);
        if (wanted.size === 0) return 0;
        let patched = 0;
        for (const cell of this.cells.values()) {
            const uuid = cell.data?.item?.uuid;
            if (!uuid || !wanted.has(uuid)) continue;
            await cell.render();
            patched++;
        }
        return patched;
    }

    /**
     * Refresh uses/quantity badges in place; the cell DOM node is not replaced.
     */
    async patchUses(uuids) {
        const wanted = uuids instanceof Set ? uuids : new Set(uuids ?? []);
        if (wanted.size === 0) return 0;
        let patched = 0;
        for (const cell of this.cells.values()) {
            const uuid = cell.data?.item?.uuid;
            if (!uuid || !wanted.has(uuid)) continue;
            const changed = await cell.refreshUses();
            if (changed) patched++;
        }
        return patched;
    }
}
