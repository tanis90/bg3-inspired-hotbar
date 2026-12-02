import { BG3Component } from "../component.js";
import { fromUuid } from "../../utils/foundryUtils.js";
import { ControlsManager } from "../../managers/ControlsManager.js";
import { MenuContainer } from "./MenuContainer.js";
import { ContainerPopover } from "./ContainerPopover.js";
import { collectActivationTypes } from "../../ui/activation-types.js";

export class GridCell extends BG3Component {
    constructor(data, parent) {
        super(data, parent);
        this.type = null;
    }

    get classes() {
        // return ['hotbar-cell', 'drag-cursor', 'item-name', 'item-action', 'item-tooltip', 'rollable'];
        return ['hotbar-cell', 'drag-cursor'];
    }

    get slotKey() {
        return this.element.dataset.slot;
    }

    get locked() {
        return this._parent.locked;
    }

    get dataTooltip() {
        return {type: 'advanced'};
    }

    check2Handed(item) {
        return this._parent.id === 'weapon' && this.data.col === 0 && this.data.row === 0 && !!item?.labels?.properties?.find(p => p.abbr === 'two');
    }

    async getData() {
        let itemData = await this.item,
            data = super.getData();
        if(itemData) {
            const activationTypes = collectActivationTypes(itemData);
            data = {...data, ...{
                    uuid: itemData.uuid,
                    name: itemData.name,
                    icon: itemData.img ?? 'icons/svg/book.svg',
                    actionType: itemData.system?.activation?.type?.toLowerCase() ?? itemData.activation?.type?.toLowerCase() ?? activationTypes[0] ?? null,
                    activationTypes,
                    itemType: itemData.type,
                    quantity: itemData.system?.quantity && itemData.system?.quantity > 1 ? itemData.system?.quantity : false
                },
                ...await this.getItemUses()
            };
            if(itemData.type === "spell") {
                const method = itemData.system?.method ?? itemData.system?.preparation?.mode;
                data = {...data, ...{preparationMode: method, level: itemData.system?.level}};
            }
            if(itemData.type === 'feat') data = {...data, ...{featType: itemData.system?.type?.value || 'default'}};
        }
        return data;
    }

    setItem(item) {
        this.data.item = item ?? null;
        return this;
    }

    get item() {
        return (async () => {            
            if(!this.data.item) return;
            if(this.data.item.uuid) return await fromUuid(this.data.item.uuid);
            else return this.data.item;
            // if(!this.data.item?.uuid) return;
            // return await fromUuid(this.data.item.uuid);
        })();
    }

    async getItemUses() {
        const itemData = await this.item;
        if (itemData.hasLimitedUses && (game.user.isGM || !itemData.system.hasOwnProperty('identified') || itemData.system.identified)) {
            const uses = itemData.system.uses;
            const value = uses.value ?? 0;
            const max = uses.max ?? 0;

            // Only show uses if max > 0.
            if (max > 0) return {uses: {value: value, max: max}};
            else return null;
        } else return null;
    }

    getItemMenu() {
        return {
            // position: 'target',
            position: 'topright2',
            event: 'contextmenu',
            name: 'baseMenu',
            closeParent: true,
            standalone: true,
            buttons: {
                macro: {
                    label: game.i18n.format("SIDEBAR.Create", {type: 'Macro'}),
                    icon: 'fas fa-code',
                    visibility: !!this.data.item || !!ui.BG3HOTBAR.manager.actor || !ui.BG3HOTBAR.manager.canGMHotbar(),
                    click: () => {
                        this.menuItemAction('macro');
                    }
                },
                edit: {
                    label: game.i18n.localize("BG3.Hotbar.ContextMenu.EditItem"),
                    icon: 'fas fa-edit',
                    visibility: !this.data.item,
                    click: () => {
                        if(!this.data.item) return;
                        this.menuItemAction('edit');
                    }
                },
                activity: {
                    label: game.i18n.localize("BG3.Hotbar.ContextMenu.ConfigureActivities"),
                    icon: 'fas fa-cog',
                    visibility: !this.data.item,
                    click: () => {
                        if(!this.data.item) return;
                        this.menuItemAction('activity');
                    }
                },
                remove: {
                    label: game.i18n.localize("BG3.Hotbar.ContextMenu.Remove"),
                    icon: 'fas fa-trash',
                    visibility: !this.data.item,
                    click: async () => {
                        if(!this.data.item) return;
                        await this.menuItemAction('remove');
                        if(this._parent.id === 'weapon') this._parent._parent.switchSet(this._parent._parent.components.weapon[this._parent._parent.activeSet]);
                    }
                },
                divider: {visibility: !this.data.item},
                populate: {
                    label: 'Auto-Populate This Container', icon: 'fas fa-magic',
                    visibility: this.data.delOnly || (!ui.BG3HOTBAR.manager.actor && ui.BG3HOTBAR.manager.canGMHotbar()),
                    click: () => {
                        this._parent.menuItemAction('populate');
                    }
                },
                sort: {
                    label: 'Sort Items In This Container', icon: 'fas fa-sort',
                    visibility: this.data.delOnly || (!ui.BG3HOTBAR.manager.actor && ui.BG3HOTBAR.manager.canGMHotbar()),
                    click: () => {
                        this._parent.menuItemAction('sort');
                    }
                },
                clear: {
                    label: 'Clear Container', icon: 'fas fa-trash-alt',
                    click: () => {
                        this._parent.menuItemAction('clear');
                        if(this._parent.id === 'weapon') this._parent._parent.switchSet(this._parent._parent.components.weapon[this._parent._parent.activeSet]);
                    }
                }
            }
        };
    }

    async menuItemAction(action) {
        if(!this.data.item) return;
        switch (action) {
            case 'edit':
                try {
                    const itemData = await this.item;
                    if (itemData?.sheet) itemData.sheet.render(true);
                } catch (error) {
                    console.error("BG3 Inspired Hotbar | Error editing item:", error);
                    ui.notifications.error(`Error editing item: ${error.message}`);
                }
                break;
            case 'activity':
                try {
                    const itemData = await this.item;
                    if (itemData?.sheet) {
                        const sheet = itemData.sheet;
                        sheet.render(true);
                        setTimeout(() => {
                            try {
                                // Prefer sheet API when available
                                if (typeof sheet.activateTab === 'function') {
                                    sheet.activateTab('activities');
                                    return;
                                }
                                // Try tabs plugin on ApplicationV2
                                if (Array.isArray(sheet._tabs) && typeof sheet._tabs[0]?.activate === 'function') {
                                    sheet._tabs[0].activate('activities');
                                    return;
                                }
                                // Fallback: click the activities tab button if present
                                const root = sheet.element ?? sheet._element ?? sheet._html?.[0];
                                const tabBtn = root?.querySelector?.('[data-tab="activities"], button[data-tab="activities"], a[data-tab="activities"]');
                                if (tabBtn && typeof tabBtn.click === 'function') tabBtn.click();
                            } catch (err) {
                                // No activities tab found or activation failed
                            }
                        }, 150);
                    }
                } catch (error) {
                    console.error("BG3 Inspired Hotbar | Error configuring activities:", error);
                    ui.notifications.error(`Error configuring activities: ${error.message}`);
                }
                break;
            case 'remove':
                delete this.data.item;
                delete ui.BG3HOTBAR.manager.containers[this._parent.id][this._parent.index].items[this.slotKey];
                await this._renderInner();
                await ui.BG3HOTBAR.manager.persist();
                break;
            case 'macro':
                if (ui.BG3HOTBAR.manager.actor) {
                    ui.notifications.warn("Macros can only be placed on the GM hotbar.");
                    break;
                }
                try {
                    const cls = getDocumentClass("Macro"),
                        macro = new cls({name: cls.defaultName({type: "chat"}), type: "chat", scope: "global"}),
                        newMacro = macro.sheet.render(true),
                        saveSubmit = newMacro._onSubmit,
                        // currentContainer = this._parent,
                        currentSlot = this;
                    newMacro._onSubmit = async (...args) => {
                        await saveSubmit.bind(newMacro)(...args);
                        if(currentSlot && newMacro.object.uuid) {
                            const newItem = {uuid: newMacro.object.uuid};
                            currentSlot.data.item = newItem;
                            // Update manager stored data
                            ui.BG3HOTBAR.manager.containers[currentSlot._parent.id][currentSlot._parent.index].items[currentSlot.slotKey] = newItem;        
                            await currentSlot._renderInner();
                            await ui.BG3HOTBAR.manager.persist();
                        }
                    }                        
                } catch (error) {
                    console.error("BG3 Inspired Hotbar | Error new macro:", error);
                    ui.notifications.error(`Error new macro: ${error.message}`);
                }
                break;
            default:
                break;
        }
    }

    async _registerEvents() {
        if (this._eventsRegistered) return;
        this._eventsRegistered = true;
        this.element.addEventListener('click', async (e) => {
            e.preventDefault();
            // e.stopPropagation();
            const item = await this.item;
            if(!item) return;
            if(!item.uuid) {
                ChatMessage.create({
                user: game.user,
                speaker: {
                    actor: this.actor,
                    token: this.actor.token,
                    alias: this.actor.name
                },
                content: `\n<div class="dnd5e2 chat-card item-card" data-display-challenge="">\n\n<section class="card-header description collapsible">\n\n<header class="summary">\n<img class="gold-icon" src="${item.img ?? item.icon}">\n<div class="name-stacked border">\n<span class="title">${item.name}</span>\n<span class="subtitle">\nFeature\n</span>\n</div>\n<i class="fas fa-chevron-down fa-fw"></i>\n</header>\n\n<section class="details collapsible-content card-content">\n<div class="wrapper">\n${item.description}\n</div>\n</section>\n</section>\n\n\n</div>\n`
                });
                return;
            }
            if(item) {
                try {
                    // Check if item is a container - show popover instead of using it
                    if (ContainerPopover.isContainer(item)) {
                        const popover = new ContainerPopover(item, this);
                        await popover.show(this.element);
                        return;
                    }
                    
                    // Always use normal flow - target selector will be handled at activity level
                    await this.useItemDirectly(item, e);
                } catch (error) {
                    console.error("BG3 Inspired Hotbar | Error using item:", error);
                    ui.notifications.error(`Error using item: ${error.message}`);
                }
            } else {
                
            }
        });
        
        this.element.addEventListener('contextmenu', (e) => MenuContainer.toggle(this.getItemMenu(), this, e));
        
        this.element.addEventListener('mouseenter', (e) => {

        });
        
        this.element.addEventListener('mouseleave', (e) => {

        });
        
        this.element.addEventListener('dragstart', (e) => {
            if (ControlsManager.isSettingLocked('dragDrop') || this._parent?.locked || !this.data.item) {
                e.preventDefault();
                return;
            }

            document.body.classList.add('dragging-active');
            document.body.classList.add('drag-cursor');
            this.element.classList.add("dragging");
            if(game.tooltip) game.tooltip.deactivate()

            ui.BG3HOTBAR.dragDropManager.dragSourceCell = this;
        });
        
        this.element.addEventListener('dragover', (e) => {
            e.preventDefault();
            if (ControlsManager.isSettingLocked('dragDrop') || this._parent?.locked) return;
            e.dataTransfer.dropEffect = "move";
            this.element.classList.add("dragover");
        });
        
        this.element.addEventListener('drop', async (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (ControlsManager.isSettingLocked('dragDrop') || this._parent?.locked) return;

            this.element.classList.remove("dragover");

            await ui.BG3HOTBAR.dragDropManager.proceedDrop(this, e);

            if(this._parent.id === 'weapon') this._parent._parent.switchSet(this._parent);
        });
        
        this.element.addEventListener('dragenter', (e) => {
            e.preventDefault();
            if (ControlsManager.isSettingLocked('dragDrop') || this._parent?.locked) return;
            this.element.classList.add("dragover");
        });
        
        this.element.addEventListener('dragleave', (e) => {
            e.preventDefault();
            if (ControlsManager.isSettingLocked('dragDrop') || this._parent?.locked) return;
            this.element.classList.remove("dragover");
        });
        
        this.element.addEventListener('dragend', (e) => {
            document.body.classList.remove('dragging-active');
            document.body.classList.remove('drag-cursor');
            this.element.classList.remove("dragging");
            this.element.classList.remove("dragover");
        });
    }



    /**
     * Use item directly without targeting
     * @param {Item} item - The item to use
     * @param {Event} event - The triggering event
     * @param {Object} extraOptions - Additional options for item usage
     */
    async useItemDirectly(item, event, extraOptions = {}) {
        if(item.execute) {
            item.execute();
        } else if(item.use) {
            // Check if target selector is enabled
            const targetSelectorEnabled = game.settings.get('bg3-inspired-hotbar', 'enableTargetSelector') ?? true;
            
            // If target selector is enabled, check if this item needs targeting
            if (targetSelectorEnabled && item.system?.activities?.size === 1) {
                // Single activity item - check if it needs targeting
                const activity = Array.from(item.system.activities.values())[0];
                    const { needsActivityTargeting, getActivityTargetRequirements } = await import('../../utils/targetingRules.js');
                
                    if (needsActivityTargeting(activity)) {
                    
                    // Get current token
                    const currentToken = ui.BG3HOTBAR.manager.token;
                    if (!currentToken) {
                        ui.notifications.warn("No token selected for targeting");
                        return;
                    }
                    
                    // Get targeting requirements
                    const requirements = getActivityTargetRequirements(activity, item);
                    
                    // Create and show target selector
                    const { TargetSelector } = await import('../../managers/TargetSelector.js');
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
                    
                    if (this._renderInner) this._renderInner();
                    return;
                }
            }
            
            const options = {
                configureDialog: targetSelectorEnabled, // Enable activity selection when target selector is on
                legacy: false,
                event: event,
                ...extraOptions
            };
            if (event.ctrlKey) options.disadvantage = true;
            if (event.altKey) options.advantage = true;
            const used = await item.use(options, { event: event });
            if (used) this._renderInner();
        } else if(item.sheet?.render) {
            item.sheet.render(true);
        }
    }

    async _renderInner() {
        await super._renderInner();
        const slotKey = `${this.data.col}-${this.data.row}`;
        this.element.setAttribute('data-slot', slotKey);
        this.element.setAttribute('draggable', !!this.data.item);
        this.element.classList.toggle('has-item', !!this.data.item);
        if(this.data.item) {
            const itemData = await this.item;
            if(itemData) {
                const activationTypes = collectActivationTypes(itemData);
                this.element.dataset.itemUuid = itemData.uuid;
                this.element.dataset.actionType = itemData.system?.activation?.type?.toLowerCase() ?? itemData.activation?.type?.toLowerCase() ?? activationTypes[0] ?? null;
                this.element.dataset.activationTypes = activationTypes.join(',');
                this.element.dataset.activityActionTypes = activationTypes.join(',');
                this.element.dataset.itemType = itemData.type;

                switch (itemData.type) {
                    case 'spell':
                        this.element.dataset.preparationMode = itemData.system.method ?? itemData.system.preparation?.mode;
                        this.element.dataset.level = itemData.system.level;
                        break;
                    case 'feat':
                        this.element.dataset.featType = itemData.system?.type?.value || 'default';
                        break;
                    case 'weapon':
                        const is2h = this.check2Handed(itemData);
                        this.element.classList.toggle('has-2h', is2h);
                        if(is2h) this._parent.element.style.setProperty('--bg-2h', `url(${itemData.img.startsWith('http') ? '' : '/'}${itemData.img})`);
                        else this._parent.element.style.removeProperty('--bg-2h');
                        break;
                    default:
                        break;
                }
            }
        } else {
            delete this.element.dataset.itemUuid;
            delete this.element.dataset.actionType;
            delete this.element.dataset.activationTypes;
            delete this.element.dataset.activityActionTypes;
            delete this.element.dataset.itemType;
            delete this.element.dataset.preparationMode;
            delete this.element.dataset.level;
            delete this.element.dataset.featType;
            if($(this.element).hasClass('has-2h')) {
                this.element.classList.remove('has-2h');
                this._parent.element.style.removeProperty('--bg-2h');
            }
        }
    }

    /**
     * Refresh only the uses/quantity badges on an existing cell. Unlike
     * `_renderInner`, this never replaces the cell's DOM node.
     */
    async refreshUses() {
        const itemData = await this.item;
        if (!itemData) return false;

        const canShowUses = itemData.hasLimitedUses &&
            (game.user.isGM || !itemData.system?.hasOwnProperty('identified') || itemData.system.identified);
        const uses = itemData.system?.uses;
        const max = Number(uses?.max ?? 0);
        const value = Number(uses?.value ?? 0);

        let usesEl = this.element.querySelector('.hotbar-item-uses');
        if (canShowUses && max > 0) {
            if (!usesEl) {
                usesEl = document.createElement('div');
                usesEl.classList.add('hotbar-item-uses');
                const image = this.element.querySelector('.hotbar-item');
                if (image?.parentElement) image.parentElement.appendChild(usesEl);
                else this.element.appendChild(usesEl);
            }
            usesEl.textContent = `${value}/${max}`;
            usesEl.classList.toggle('depleted', value === 0);
            this.element.querySelector('.hotbar-item')?.classList.toggle('depleted', value === 0);
        } else if (usesEl) {
            usesEl.remove();
        }

        const quantity = itemData.system?.quantity;
        let quantityEl = this.element.querySelector('.hotbar-item-quantity');
        if (quantity && quantity > 1) {
            if (!quantityEl) {
                quantityEl = document.createElement('div');
                quantityEl.classList.add('hotbar-item-quantity');
                this.element.appendChild(quantityEl);
            }
            quantityEl.textContent = String(quantity);
        } else if (quantityEl) {
            quantityEl.remove();
        }

        return true;
    }
}

