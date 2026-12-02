import { BG3CONFIG } from "../../utils/config.js";
import { BG3Component } from "../component.js";
import { GridContainer } from "./GridContainer.js";

export class WeaponContainer extends BG3Component {
    constructor(data) {
        super(data);
        this.components = {
            combat: [],
            weapon: []
        }
        this.grids = new Map();
        this._activeSetOverride = null;
    }

    get classes() {
        return ["bg3-weapon-container"]
    }

    get activeSet() {
        if (Number.isFinite(this._activeSetOverride)) return this._activeSetOverride;
        const manager = ui.BG3HOTBAR?.manager;
        if (manager?.layout) return Number(manager.layoutActiveSet) || 0;
        // Legacy flag is read-only compatibility when no hudLayout exists.
        const legacy = this.actor?.getFlag?.(BG3CONFIG.MODULE_NAME, 'activeSet');
        return Number.isFinite(Number(legacy)) ? Number(legacy) : 0;
    }

    applyActiveSet(index) {
        this._activeSetOverride = index;
        this.element.setAttribute('data-active-set', index);
        for(let i = 0; i < this.components.weapon.length; i++) {
            const container = this.components.weapon[i].element;
            if(i === index) container.removeAttribute('data-tooltip');
            else {
                container.dataset.tooltip = `Click: Switch to weapon set #${i+1}`;
                container.dataset.tooltipDirection = i === index + 1 || (index === this.components.weapon.length - 1 && i === 0) ? 'UP' : 'DOWN';
            };
        }
    }

    /**
     * Weapon set switching is a layout preference only. It must never change
     * Actor item equipment state.
     */
    async switchSet(c) {
        if (!c || c.index === this.activeSet) return;
        const actor = this.actor;
        if (!actor) {
            this.applyActiveSet(c.index);
            return;
        }
        try {
            const controller = ui.BG3HOTBAR?.controller;
            if (!controller) throw new Error('layout controller unavailable');
            await controller.apply(actor, [{ op: 'activeSet', index: c.index }], {
                baseSpec: ui.BG3HOTBAR.manager.getBaseSpec(),
            });
            this.applyActiveSet(c.index);
        } catch (error) {
            console.warn('BG3 Hotbar | Weapon set switch failed:', error);
        }
    }

    async render() {
        await super.render();
        this.applyActiveSet(this.activeSet);
        return this.element;
    }

    async _buildGrid(gridData, type, index) {
        const container = new GridContainer(gridData);
        container.index = index;
        container.id = type;
        return container;
    }

    async _renderInner() {
        await super._renderInner();
        this.components = {
            combat: [],
            weapon: []
        };
        this.grids = new Map();
        this.element.innerHTML = '';
        // Weapons Containers
        this.components.weapon = this.data.weapon.map((gridData, i) => {
            const container = new GridContainer(gridData);
            container.index = i;
            container.id = 'weapon';
            container.element.setAttribute('data-container-index', i);
            container._parent = this;
            this.grids.set(`weapon:${i}`, container);

            return container;
        });
        for(const cell of this.components.weapon) this.element.appendChild(cell.element);
        await Promise.all(this.components.weapon.map((cell) => cell.render()));

        // Combat Container
        const combatContainer = new GridContainer(this.data.combat[0]);
        combatContainer.locked = game.settings.get(BG3CONFIG.MODULE_NAME, 'lockCombatContainer');
        combatContainer.id = 'combat';
        this.components.combat.push(combatContainer);
        this.grids.set('combat:0', combatContainer);
        this.element.appendChild(combatContainer.element);
        await combatContainer.render();
        combatContainer.element.classList.toggle('hidden', !game.settings.get(BG3CONFIG.MODULE_NAME, 'showCombatContainer'));

        this.components.weapon.forEach(c => {
            if (c.element.dataset.weaponClickBound) return;
            c.element.dataset.weaponClickBound = 'true';
            c.element.addEventListener('click', async () => this.switchSet(c));
        });
    }

    /**
     * Keyed sync of weapon sets and the combat container. No equipment writes,
     * no activeSet write unless the user explicitly clicked a set.
     */
    async sync(containers) {
        const weaponData = containers?.weapon ?? [];
        const combatData = containers?.combat ?? [];
        let patched = 0;

        // The core's projection is authoritative on every sync; drop any
        // click-time override so remote activeSet changes win.
        this._activeSetOverride = null;

        for (let i = 0; i < weaponData.length; i++) {
            let grid = this.grids.get(`weapon:${i}`);
            if (!grid) {
                grid = await this._buildGrid(weaponData[i], 'weapon', i);
                grid.element.setAttribute('data-container-index', i);
                grid.element.addEventListener('click', async () => this.switchSet(grid));
                this.grids.set(`weapon:${i}`, grid);
                this.components.weapon[i] = grid;
                this.element.appendChild(grid.element);
                await grid.render();
                patched += grid.cells.size;
                continue;
            }
            grid.data = weaponData[i];
            if (grid._renderedShape !== grid._gridShape()) {
                await grid.render();
                patched += grid.cells.size;
            } else {
                patched += await grid.syncItems(weaponData[i].items);
            }
        }

        if (combatData[0]) {
            let combat = this.grids.get('combat:0');
            if (!combat) {
                combat = await this._buildGrid(combatData[0], 'combat', 0);
                combat.locked = game.settings.get(BG3CONFIG.MODULE_NAME, 'lockCombatContainer');
                this.grids.set('combat:0', combat);
                this.components.combat[0] = combat;
                this.element.appendChild(combat.element);
                await combat.render();
                patched += combat.cells.size;
            } else {
                combat.data = combatData[0];
                if (combat._renderedShape !== combat._gridShape()) {
                    await combat.render();
                    patched += combat.cells.size;
                } else {
                    patched += await combat.syncItems(combatData[0].items);
                }
            }
            combat.element.classList.toggle('hidden', !game.settings.get(BG3CONFIG.MODULE_NAME, 'showCombatContainer'));
        }

        this.applyActiveSet(this.activeSet);
        return patched;
    }
}
