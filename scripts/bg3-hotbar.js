// BG3 Inspired Hotbar Module - Main Entry Point

import { HotbarContainer } from './components/containers/HotbarContainer.js';
import { PortraitContainer } from './components/containers/PortraitContainer.js';
import { RestTurnContainer } from './components/containers/RestTurnContainer.js';
import { WeaponContainer } from './components/containers/WeaponContainer.js';
import { ThemeSettingDialog } from './components/dialog/ThemeSettingDialog.js';
import { ControlsManager } from './managers/ControlsManager.js';
import { DragDropManager } from './managers/DragDropManager.js';
import { HotbarManager } from './managers/HotbarManager.js';
import { ItemUpdateManager } from './managers/ItemUpdateManager.js';
import { BG3CONFIG, preloadHandlebarsTemplates } from './utils/config.js';
import { BG3TooltipManager } from './managers/TooltipManager.js';
import { AdvContainer } from './components/containers/AdvContainer.js';
import { createLayoutApi } from './layout/index.js';
import { HudController } from './ui/hud-controller.js';
import { isSameRenderedActor, isSyntheticActor, resolveRenderedUpdateActor } from './ui/actor-identity.js';

export class BG3Hotbar extends Application {
    constructor() {
        super();

        this._manager = null;
        this.dragDropManager = null;
        this.itemUpdateManager = null;
        this.menuManager = null;
        this.tooltipManager = null;
        this.combat = [];
        this.components = {};
        this.macroBarTimeout = null;
        this.combatActionsArray = [];
        // this.enabled = game.settings.get(BG3CONFIG.MODULE_NAME, 'uiEnabled');
        this.generateTimeout = null;
        this.colorPicker = null;
        this.overrideGMHotbar = false;

        // Public layout API consumed by compat (`ui.BG3HOTBAR.layout`).
        this.layout = createLayoutApi();
        this.controller = new HudController({
            layout: this.layout,
            host: this._createControllerHost(),
        });
        this._renderedIdentity = null;

        /** Hooks Event **/
        // Hooks.once("canvasReady", this._onCanvasReady.bind(this));
        Hooks.on("createToken", this._onCreateToken.bind(this));
        Hooks.on("controlToken", this._onControlToken.bind(this));
        Hooks.on("deleteToken", this._onDeleteToken.bind(this));
        Hooks.on("updateToken", this._onUpdateToken.bind(this));
        Hooks.on("updateActor", this._onUpdateActor.bind(this));
        Hooks.on("createActor", this._onCreateActor.bind(this));
        // Hooks.on("deleteScene", this._onDeleteScene.bind(this));
        Hooks.on("updateCombat", this._onUpdateCombat.bind(this));
        Hooks.on("deleteCombat", this._onDeleteCombat.bind(this));
        Hooks.on("createActiveEffect", this._onUpdateActive.bind(this));
        Hooks.on("deleteActiveEffect", this._onUpdateActive.bind(this));
        Hooks.on("updateActiveEffect", this._onUpdateActive.bind(this));
        
        // Hook into activity usage for target selector
        Hooks.on("renderApplicationV2", this._onRenderActivityDialog.bind(this));

        Hooks.on("pickerDone", this._onPickerDone.bind(this));

        this._init();

        // Preload Handlebars templates
        preloadHandlebarsTemplates();
    }

    static get defaultOptions() {
        return {
            ...super.defaultOptions,
            id: BG3CONFIG.MODULE_NAME,
            template: `modules/${BG3CONFIG.MODULE_NAME}/templates/bg3-hud.hbs`,
            popOut: false,
            dragDrop: [{ dragSelector: null, dropSelector: null }],
        };
    }

    async getData(data) {
        return {};
    }

    _createControllerHost() {
        return {
            getActor: () => this.manager?.actor ?? null,
            getBaseSpec: () => this.manager?.getBaseSpec?.() ?? null,
            isEventRelevant: (event) => this._isItemEventRelevant(event),
            applyProjection: (projection, meta) => this.manager?.applyProjection(projection, meta),
            fullRender: () => this.render(true),
            syncProjection: (projection, meta) => this._syncProjection(projection, meta),
            patchCells: (uuids) => this._patchCells(uuids),
            patchUses: (uuids) => this._patchUses(uuids),
            refreshResources: (kinds) => this._refreshResources(kinds),
        };
    }

    get diagnostics() {
        return this.controller?.diagnostics?.snapshot?.() ?? Object.freeze({});
    }

    _isItemActorCurrent(actor) {
        return isSameRenderedActor(this.manager?.actor, actor);
    }

    _isItemEventRelevant(event) {
        const actor = event?.actor ?? event?.item?.parent ?? null;
        return this._isItemActorCurrent(actor);
    }

    _allGrids() {
        const grids = [];
        const hotbar = this.components?.container;
        if (hotbar?.grids) grids.push(...hotbar.grids.values());
        const weapon = this.components?.weapon;
        if (weapon?.grids) grids.push(...weapon.grids.values());
        return grids;
    }

    async _patchCells(uuids) {
        const wanted = new Set(uuids ?? []);
        if (wanted.size === 0) return 0;
        let patched = 0;
        for (const grid of this._allGrids()) {
            patched += await grid.patchUuids(wanted);
        }
        this.controller?.diagnostics?.cellPatches(patched, 'cosmetic');
        this.components?.container?.components?.filterContainer?.updateCellFilterState?.();
        return patched;
    }

    async _patchUses(uuids) {
        const wanted = new Set(uuids ?? []);
        if (wanted.size === 0) return 0;
        let patched = 0;
        for (const grid of this._allGrids()) {
            patched += await grid.patchUses(wanted);
        }
        // Uses can also appear in the extended filter pills; refresh that
        // section without touching hotbar cells.
        await this.components?.container?.components?.filterContainer?.updateExtendedFilter?.();
        return patched;
    }

    async _syncProjection(projection, { reason = null, changedUuids = null } = {}) {
        let patched = 0;
        patched += await this.components?.container?.sync?.(this.manager.containers) ?? 0;
        patched += await this.components?.weapon?.sync?.(this.manager.containers) ?? 0;

        // Structural item updates can keep the same slot while changing
        // activation data or styles. Refresh just those UUIDs after the keyed
        // slot diff.
        const changed = new Set(changedUuids ?? []);
        if (changed.size > 0) {
            for (const grid of this._allGrids()) {
                patched += await grid.patchUuids(changed);
            }
        }

        // Apply filter marks only after both hotbar and weapon grids have
        // their final cells for this transaction.
        this.components?.container?.components?.filterContainer?.updateCellFilterState?.();

        if (reason !== 'uses' && reason !== 'cosmetic') {
            await this.components?.container?.components?.passiveContainer?.render?.();
            await this.components?.container?.components?.filterContainer?.updateExtendedFilter?.();
        }

        this.controller?.diagnostics?.cellPatches(patched, reason);
        return patched;
    }

    async _refreshResources(kinds = []) {
        const set = new Set(kinds);
        if (set.has('hp') || set.has('death') || set.has('portrait')) {
            await this.components?.portrait?._renderInner?.();
        }
        if (set.has('spells')) {
            await this.components?.container?.components?.filterContainer?.render?.();
        }
        if (set.has('resources') || set.has('uses')) {
            await this.components?.container?.components?.filterContainer?.updateExtendedFilter?.();
        }
        if (set.has('uses')) {
            // Remote item-use patches only carry an array index, not a UUID.
            // Refresh badges in place; never derive or rebuild cells.
            for (const grid of this._allGrids()) {
                for (const cell of grid?.cells?.values?.() ?? []) {
                    await cell.refreshUses?.();
                }
            }
        }
        if (set.has('activeEffects')) {
            await this.components?.container?.components?.activeContainer?.render?.();
        }
    }

    async _init() {

        this._applyTheme();

        TooltipManager.TOOLTIP_ACTIVATION_MS = game.settings.get(BG3CONFIG.MODULE_NAME, 'tooltipDelay');

        // Initialize the hotbar manager
        this.manager = new HotbarManager();
        this.dragDropManager = new DragDropManager();
        this.itemUpdateManager = new ItemUpdateManager();
        this.tooltipManager = new BG3TooltipManager();

        await this._onCanvasReady.bind(this)();
        
        // Apply macrobar collapse setting immediately if it's enabled
        this._applyMacrobarCollapseSetting();
        document.body.dataset.playerList = game.settings.get(BG3CONFIG.MODULE_NAME, 'playerListVisibility');
    }

    isV13orHigher() {
        return Number(game.version) > 13;
    }

    isDnDPrev4 () {
        return Number(game.system.version.split('.')[0]) < 4;
    }

    async _onCanvasReady() {
        const token = canvas.tokens.controlled?.[0];
        if(token) await this._onControlToken(token, canvas.tokens.controlled);
        else if(this.manager.canGMHotbar()) await this.generate(null);
    }

    async _onCreateToken(token) {
        // Automatic token population is disabled. The projection is derived
        // from Actor.items when the token is selected.
    }

    async _onControlToken(token, controlled) {
        if (this.overrideGMHotbar && game.settings.get(BG3CONFIG.MODULE_NAME, 'enableGMHotbar')) {
            return;
        }
        if (!this.manager) return;

        if(this.generateTimeout) {
            clearTimeout(this.generateTimeout);
            this.generateTimeout = null;
        }

        if(this.manager.canGMHotbar() && ControlsManager.isSettingLocked('deselect')) return;
        this.generateTimeout = setTimeout(async () => {
            if (((!controlled && !canvas.tokens.controlled.length) || canvas.tokens.controlled.length > 1) && !ControlsManager.isSettingLocked('deselect')) {
                if (!canvas.tokens.controlled.length || canvas.tokens.controlled.length > 1) this.generate(null);
            }
            if (!controlled || !canvas.tokens.controlled.length || canvas.tokens.controlled.length > 1) return;

            if(game.settings.get(BG3CONFIG.MODULE_NAME, 'uiEnabled')) await this.generate(token);
        });
    }

    async _onUpdateToken(token, changes, options, userId) {
        if (!this.manager) return;
        if (token.id !== this.manager.currentTokenId) return;

        // Only identity changes require a fresh projection. Token movement and
        // other cosmetic token updates must not recalculate the layout.
        if (changes?.actorId || changes?.actorData || changes?.actorLink !== undefined) {
            await this.generate(token);
        }
    }

    async _onDeleteToken(tokenData, scene) {
        if (!this.manager) return;
        const isCurrentToken = tokenData._id === this.manager.currentTokenId;
        if (isCurrentToken) {
            const isPlayerCharacter = tokenData?.actor?.hasPlayerOwner;
            const isLocked = ControlsManager.isSettingLocked('deselect');
            if (!isPlayerCharacter || !isLocked) {
                await this.generate(null);
            }
        }
    }

    async _onCreateActor(actor, options, userId) {
        // No duplicated-actor flag rewriting: legacy config is read-only and
        // display never persists UUID fixes.
    }

    async _onUpdateActor(actor, changes, options, userId) {
        if(!this.manager) return;

        // Actor identity is the only full-render trigger; resource updates are
        // routed to the specific component and never derive the layout.
        if (changes?.prototypeToken?.actorLink === false) {
            const currentToken = this.manager.token;
            const rendered = this.manager.actor;
            if (rendered && !isSyntheticActor(rendered) && isSameRenderedActor(rendered, actor) && currentToken) {
                await this.generate(currentToken);
            }
            return;
        }

        // Base updates can drive an unlinked token HUD (live base+delta merge),
        // but the projection target is always the currently rendered actor.
        const target = resolveRenderedUpdateActor(this.manager.actor, actor);
        if (!target) return;
        await this.controller.onActorUpdate(target, changes, { sourceActor: actor });
    }

    async _onUpdateActive(effect) {
        if (!isSameRenderedActor(this.manager?.actor, effect?.parent)) return;
        try {
            const container = this.components?.container?.components?.activeContainer;
            if (container) await container.render();
            const fc = this.components?.container?.components?.filterContainer;
            if (fc && ['dnd5ebonusaction', 'dnd5ereaction000'].includes(effect.id)) fc._checkBonusReactionUsed();
        } catch (e) {
            // no-op
        }
    }

    _onUpdateCombat(combat, updates) {
        this.combat.forEach(e => e.setComponentsVisibility());
        if (combat === true || (updates && ("round" in updates || "turn" in updates))) this.hide();
        // Turn/round changes never recalculate layout or rebuild cells.
        if (updates && updates.round === 1 && updates.turn === 0) this._onStartCombat(combat);
    }

    async _onStartCombat(combat) {
        this.combat.forEach(e => e.setComponentsVisibility());
        this.hide();
    }

    _onDeleteCombat(combat) {
        if(!ui.BG3HOTBAR.element) return;
        this.combat.forEach(e => e.setComponentsVisibility());
        this.hide();
        if(!this.components.container?.components?.filterContainer) return;
        this.components.container.components.filterContainer.resetUsedActions();
    }

    _onPickerDone(element, done) {
        const $input =  $(element).parent().find('input[is="colorpicker-input2"]');
        if($input) $input.trigger('change');
    }

    /**
     * Hook into activity dialog rendering to handle target selection
     * @param {Application} app - The rendered application
     * @param {HTMLElement} html - The rendered HTML
     */
    async _onRenderActivityDialog(app, html) {


        // Only handle if target selector is enabled
        const targetSelectorEnabled = game.settings.get('bg3-inspired-hotbar', 'enableTargetSelector') ?? true;

        if (!targetSelectorEnabled) return;

        // Check if this is an activity choice dialog
        const isDnd5e2 = app.options?.classes?.includes?.('dnd5e2');
        const hasActivityElements = html.querySelectorAll('[data-activity-id]').length > 0;

        if (!isDnd5e2 || !hasActivityElements) return;

        

        // Import targeting utilities
                    const { needsActivityTargeting, getActivityTargetRequirements } = await import('./utils/targetingRules.js');
        const { TargetSelector } = await import('./managers/TargetSelector.js');

        // Hook into button clicks instead of submit method
        setTimeout(() => {
            const buttons = html.querySelectorAll('button[data-activity-id]');
            
            buttons.forEach(button => {
                const activityId = button.dataset.activityId;
                
                // Add our own click listener with higher priority
                button.addEventListener('click', async (event) => {
                    
                    
                    // Stop the event from propagating to prevent normal execution
                    event.preventDefault();
                    event.stopPropagation();
                    event.stopImmediatePropagation();
                    
                    // Get the item and activity
                    const item = app.item || app.object;
                    const activity = item?.system?.activities?.get(activityId);

                    

                    if (!activity) {
                        
                        return true; // Allow default behavior
                    }

                    const needsTargeting = needsActivityTargeting(activity);
                    

                    if (!needsTargeting) {
                        
                        // Re-trigger the original click without our listener
                        button.removeEventListener('click', arguments.callee);
                        button.click();
                        return;
                    }

                    // Get current token
                    const currentToken = ui.BG3HOTBAR.manager.token;
                    if (!currentToken) {
                        ui.notifications.warn("No token selected for targeting");
                        return;
                    }

                    // Close the activity dialog first
                    
                    await app.close();

                    // Get targeting requirements for this activity
                    const requirements = getActivityTargetRequirements(activity, item);

                    // Create and show target selector
                    
                    const targetSelector = new TargetSelector({
                        token: currentToken,
                        requirements: requirements
                    });

                    // Wait for target selection
                    
                    const selectedTargets = await targetSelector.select();

                    

                    // If no targets selected (cancelled), don't proceed
                    if (!selectedTargets || selectedTargets.length === 0) {
                        return;
                    }

                    // Set targets for the activity execution
                    const targetIds = selectedTargets.map(t => t.id);
                    canvas.tokens.setTargets(targetIds, { mode: "replace" });

                    // Now execute the activity directly
                    
                    await activity.use();

                    // Clear targets after a short delay
                    setTimeout(() => {
                        
                        canvas.tokens.setTargets([], { mode: "replace" });
                    }, 100);
                    
                }, true); // Use capture phase to intercept before other listeners
            });
        }, 100); // Small delay to ensure dialog is fully rendered
    }

    _applyMacrobarCollapseSetting() {
        // We need to wait for the UI to be ready before collapsing the hotbar
        if (!ui.hotbar) {
            // UI not ready, deferring macrobar collapse
            Hooks.once('renderHotbar', () => this._applyMacrobarCollapseSetting());
            return;
        }
        
        const collapseMacrobar = game.settings.get(BG3CONFIG.MODULE_NAME, 'collapseFoundryMacrobar');
        if(collapseMacrobar !== 'full' && document.querySelector("#hotbar").style.display != 'flex') document.querySelector("#hotbar").style.display = 'flex';
        // Applying macrobar collapse setting
        if (collapseMacrobar === 'always' || collapseMacrobar === 'true') {
            this.isV13orHigher() ? ui.hotbar.element.classList.add('hidden') : ui.hotbar.collapse();
        } else if (collapseMacrobar === 'never' || collapseMacrobar === 'false') {
            this.isV13orHigher() ? ui.hotbar.element.classList.remove('hidden') : ui.hotbar.expand();
        } else if(collapseMacrobar === 'select') {
            if(this.macroBarTimeout) clearTimeout(this.macroBarTimeout);
            if(ui.BG3HOTBAR?._element) {
                this.isV13orHigher() ? ui.hotbar.element.classList.add('hidden') : ui.hotbar.collapse();
            } else {
                this.macroBarTimeout = setTimeout(() => {
                    this.isV13orHigher() ? ui.hotbar.element.classList.remove('hidden') : ui.hotbar.expand();
                }, 100);
            }
        } else if(collapseMacrobar === 'full' && document.querySelector("#hotbar").style.display != 'none') document.querySelector("#hotbar").style.display = 'none';
    }

    async _applyTheme() {
        const theme = game.settings.get(BG3CONFIG.MODULE_NAME, 'themeOption'),
            currentTheme = document.head.querySelector('[custom-theme]'),
            themeFile = game.settings.get(BG3CONFIG.MODULE_NAME, 'themeOption') && game.settings.get(BG3CONFIG.MODULE_NAME, 'themeOption') !== 'custom' ? await ThemeSettingDialog.loadThemeFile(game.settings.get(BG3CONFIG.MODULE_NAME, 'themeOption')) : game.settings.get(BG3CONFIG.MODULE_NAME, 'themeCustom'),
            themeConfig = {...BG3CONFIG.BASE_THEME, ...themeFile};
        if(themeConfig) {
            const styleContent = `:root{${Object.entries(themeConfig).map(([k, v]) => `${k}:${v};`).join('\n')}}`;
            if(currentTheme) currentTheme.innerHTML = styleContent;
            else {
                const style = document.createElement('style');
                style.setAttribute('type', 'text/css');
                style.setAttribute('custom-theme', theme)
                style.textContent = styleContent;
                document.head.appendChild(style);
            }
        }
    }
    
    updateUIScale() {
        let scale = 1;
        if(game.settings.get(BG3CONFIG.MODULE_NAME, 'autoScale')) scale = window.innerHeight / 1500;
        else scale = game.settings.get(BG3CONFIG.MODULE_NAME, 'uiScale') / 100;
        return scale;
    }

    toggle(state) {
        game.settings.set(BG3CONFIG.MODULE_NAME, 'uiEnabled', state);
        this.generate(state ? (canvas.tokens?.controlled?.length > 1 ? null : canvas.tokens?.controlled?.[0]) : null);
    }

    hide() {
        const autoHideSetting = game.settings.get(BG3CONFIG.MODULE_NAME, 'autoHideCombat');
        let state = false;
        if (autoHideSetting !== 'false') {
            const actor = this.manager.actor;
            if(!actor) return;
            state = (autoHideSetting == 'true' && !game.combat?.started) || (autoHideSetting == 'init' && (!game.combat?.started || !(game.combat?.started && game.combat?.combatant?.actor === actor)));
            if ( !state ) this.maximize();
            else this.minimize();
        }
    }

    async minimize() {
        if ( !this.rendered || [true, null].includes(this._minimized) ) return;
        this._minimized = null;

        return new Promise(resolve => {
            ui.BG3HOTBAR.element.addClass('minimized');
            setTimeout(() => {
                this._minimized = true;
                resolve();
            }, 300);
        });
    }

    async maximize() {
        if ( [false, null].includes(this._minimized) ) return;
        this._minimized = null;

        // Expand window
        return new Promise(resolve => {
            ui.BG3HOTBAR.element.removeClass('minimized');
            setTimeout(() => {
                this._minimized = false;
                resolve();
            }, 300);
        });
    }

    _identityForToken(token) {
        const actor = token?.actor;
        if (!actor) return null;
        const scope = actor.isToken ? (actor.token?.id ?? token?.id ?? 'token') : 'linked';
        return `${actor.uuid}|${scope}`;
    }

    async generate(token) {
        if (!this.manager) return;

        if(!token) {
            this.manager.currentTokenId = null;
            if(!this.manager.canGMHotbar()) {
                await this.close();
                this._renderedIdentity = null;
                if(game.settings.get(BG3CONFIG.MODULE_NAME, 'collapseFoundryMacrobar') === 'select') this._applyMacrobarCollapseSetting();
                return;
            }
            const identity = 'gm';
            if (this.rendered && this._renderedIdentity === identity) {
                await this.manager._loadGMData();
                await this._syncProjection(null, { reason: 'gm-reactivate' });
                return;
            }
            await this.manager._loadGMData();
            this._renderedIdentity = identity;
            this.controller.diagnostics.fullRender('gm');
            this.render(true);
            return;
        }

        const actor = token.actor;
        if (!actor) return;
        this.manager.currentTokenId = token.id;

        const identity = this._identityForToken(token);
        if (this.rendered && this._renderedIdentity === identity) {
            // Same actor/token: incremental refresh, never a full render.
            await this.controller.reactivate(actor, {
                reason: 'reactivate',
                baseSpec: this.manager.getBaseSpec(),
            });
            return;
        }

        // First control of this actor identity: one full generate.
        await this.controller.initial(actor, {
            reason: 'initial',
            baseSpec: this.manager.getBaseSpec(),
        });
        this._renderedIdentity = identity;
    }

    async _render(force=false, options={}) {
        await super._render(force, options);
        if(this.components?.container?.components?.filterContainer) this.components.container.components.filterContainer._checkBonusReactionUsed();
        if(game.settings.get(BG3CONFIG.MODULE_NAME, 'collapseFoundryMacrobar') === 'select') this._applyMacrobarCollapseSetting();
    }

    async _renderInner(data) {        
        const element = await super._renderInner(data),
            html = element[0];

        // Apply setting
        html.style.setProperty('--bg3-scale-ui', this.updateUIScale());
        html.dataset.position = game.settings.get(BG3CONFIG.MODULE_NAME, 'uiPosition');
        html.dataset.underPause = game.settings.get(BG3CONFIG.MODULE_NAME, 'underPause');
        html.style.setProperty('--position-padding', `${game.settings.get(BG3CONFIG.MODULE_NAME, 'posPadding')}px`);
        html.style.setProperty('--position-bottom', `${game.settings.get(BG3CONFIG.MODULE_NAME, 'posPaddingBottom')}px`);
        html.style.setProperty('--bg3-normal-opacity', game.settings.get(BG3CONFIG.MODULE_NAME, 'normalOpacity'));
        if(game.settings.get(BG3CONFIG.MODULE_NAME, 'fadedOpacity') !== 1) html.style.setProperty('--bg3-faded-opacity', game.settings.get(BG3CONFIG.MODULE_NAME, 'fadedOpacity'));
        html.style.setProperty('--bg3-faded-delay', `${game.settings.get(BG3CONFIG.MODULE_NAME, 'fadeOutDelay')}s`);
        html.setAttribute('theme-option', game.settings.get(BG3CONFIG.MODULE_NAME, 'themeOption'));
        // html.style.setProperty('--position-bottom', `${game.settings.get(BG3CONFIG.MODULE_NAME, 'posPaddingBottom')}px`);
        html.dataset.itemName = game.settings.get(BG3CONFIG.MODULE_NAME, 'showItemNames');
        html.dataset.itemUse = game.settings.get(BG3CONFIG.MODULE_NAME, 'showItemUses');
        html.dataset.cellHighlight = game.settings.get(BG3CONFIG.MODULE_NAME, 'highlightStyle');
        html.dataset.cellHighlight = game.settings.get(BG3CONFIG.MODULE_NAME, 'highlightStyle');
        html.dataset.filterHover = game.settings.get(BG3CONFIG.MODULE_NAME, 'hoverFilterShow');
        html.dataset.abilityHover = game.settings.get(BG3CONFIG.MODULE_NAME, 'abilityButtonHover');
        document.body.dataset.showMaterials = game.settings.get(BG3CONFIG.MODULE_NAME, 'showMaterialDescription');
        ControlsManager.updateUIDataset(html);

        if(this.manager.currentTokenId && this.manager.actor) {
            this.components = {
                portrait: new PortraitContainer(),
                weapon: new WeaponContainer({weapon: this.manager.containers.weapon, combat: this.manager.containers.combat}),
                advantage: new AdvContainer(),
                container: new HotbarContainer(this.manager.containers.hotbar),
                restTurn: new RestTurnContainer()
            }
        } else if(this.manager.canGMHotbar()) {
            this.components = {
                container: new HotbarContainer(this.manager.containers.hotbar),
                restTurn: new RestTurnContainer()
            }
        }

        // Capture stable references for this render and propagate to components
        const stableToken = this.manager.token ?? null;
        const stableActor = this.manager.actor ?? null;
        Object.values(this.components).forEach((component) => {
            if (component && !Array.isArray(component)) {
                component._stableToken = stableToken;
                component._stableActor = stableActor;
            }
        });

        Object.values(this.components).forEach((component) => {
            if (component && !Array.isArray(component)) html.appendChild(component.element);
        });
        this.components.container._parent = this;
        this.combat = [];
        this.combat.push(this.components.restTurn);

        const promises = [];
        Object.values(this.components).forEach((component) => {
            if (component && !Array.isArray(component)) promises.push(component.render());
        });

        await Promise.all(promises);
        this.components.container.components.filterContainer?.updateCellFilterState?.();
        
        return element;
    }

    refresh() {
        if (!this.rendered) return;
        if (this.manager.actor) {
            return this.controller.reactivate(this.manager.actor, {
                reason: 'refresh',
                baseSpec: this.manager.getBaseSpec(),
            });
        }
        if (this.manager.currentTokenId) return this.generate(this.manager.token);
        return this.generate(null);
    }
}