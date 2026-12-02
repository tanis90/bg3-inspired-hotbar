import { BG3Component } from "../component.js";
import { ActiveContainer } from "./ActiveContainer.js";
import { ControlContainer } from "./ControlContainer.js";
import { DragBar } from "./DragBar.js";
import { FilterContainer } from "./FilterContainer.js";
import { GridContainer } from "./GridContainer.js";
import { PassiveContainer } from "./PassiveContainer.js";

export class HotbarContainer extends BG3Component {
    constructor(data) {
        super(data);
        this.components = {hotbar:[]};
        this.grids = new Map();
    }

    get classes() {
        return ["bg3-hotbar-container"]
    }

    async render() {
        await super.render();
        this.components = {};
        this.grids = new Map();

        if(ui.BG3HOTBAR.manager.actor) {
            this.components.passiveContainer = new PassiveContainer();
            this.components.activeContainer = new ActiveContainer();
            this.components.filterContainer = new FilterContainer();
        }
        this.components.controlContainer = new ControlContainer();

        const toRender = Object.values(this.components);
        this.components.hotbar = [];

        for(let i = 0; i < this.data.length; i++) {
            const gridData = this.data[i],
                container = new GridContainer(gridData);
            container.index = i;
            container.id = 'hotbar';
            this.grids.set(i, container);
            this.components.hotbar.push(container);
            toRender.push(container);
            if(i < this.data.length - 1) {
                const dragBar = new DragBar({index: i}, this);
                toRender.push(dragBar);
            }
        }

        // propagate stable references to child components created here
        for (const c of toRender) {
            if (c && !Array.isArray(c)) {
                c._stableToken = this._stableToken ?? ui.BG3HOTBAR.manager.token ?? null;
                c._stableActor = this._stableActor ?? ui.BG3HOTBAR.manager.actor ?? null;
            }
        }

        for(const container of toRender) this.element.appendChild(container.element);
        await Promise.all(toRender.map((container) => container.render()));
        return this.element;
    }

    /**
     * Keyed section sync: reuse existing GridContainer/GridCell elements and
     * patch only changed slots. Never rebuilds the hotbar for item/resource
     * updates.
     */
    async sync(containers) {
        const data = containers?.hotbar ?? [];
        let patched = 0;

        for (let i = 0; i < data.length; i++) {
            let grid = this.grids.get(i);
            if (!grid) {
                grid = new GridContainer(data[i], this);
                grid.index = i;
                grid.id = 'hotbar';
                grid._stableToken = this._stableToken ?? ui.BG3HOTBAR.manager.token ?? null;
                grid._stableActor = this._stableActor ?? ui.BG3HOTBAR.manager.actor ?? null;
                this.grids.set(i, grid);
                this.components.hotbar[i] = grid;
                this.element.appendChild(grid.element);
                await grid.render();
                patched += grid.cells.size;
                continue;
            }
            grid.data = data[i];
            if (grid._renderedShape !== grid._gridShape()) {
                await grid.render();
                patched += grid.cells.size;
            } else {
                patched += await grid.syncItems(data[i].items);
            }
        }

        for (const [index, grid] of [...this.grids.entries()]) {
            if (index < data.length) continue;
            grid.element?.remove?.();
            this.grids.delete(index);
        }
        this.components.hotbar = [...this.grids.entries()]
            .sort(([a], [b]) => a - b)
            .map(([, grid]) => grid);

        this.components.filterContainer?.updateCellFilterState?.();
        return patched;
    }
}