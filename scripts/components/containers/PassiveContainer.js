import { BG3CONFIG } from '../../utils/config.js';
import { PassiveButton } from '../buttons/passiveButton.js';
import { BG3Component } from "../component.js";

export class PassiveContainer extends BG3Component {
    constructor(data) {
        super(data);
    }

    get classes() {
        return ['bg3-passives-container'];
    }

    get dataTooltip() {
        return {type: 'simple', content: "Right-click to configure passive features"};
    }

    get allPassives() {
        if(!this.actor?.items) return [];
        return this.actor.items.filter(item =>
            item.type === "feat" &&
            item.system.activities instanceof Map &&
            item.system.activities.size === 0
        );
    }

    /**
     * Passives are derived by default. Explicit user choices are stored as
     * `hide`/`unhide` operations in hudLayout, never in selectedPassives.
     */
    get hiddenSet() {
        const projection = ui.BG3HOTBAR?.manager?.projection;
        if (projection?.hasLayout && Array.isArray(projection.hidden)) return new Set(projection.hidden);

        const layout = ui.BG3HOTBAR?.manager?.layout;
        if (Array.isArray(layout?.hidden)) return new Set(layout.hidden);

        // Legacy read-only compatibility: only consulted when no hudLayout
        // exists. No new writes are made to this flag.
        const legacy = this.actor?.getFlag?.(BG3CONFIG.MODULE_NAME, "selectedPassives");
        if (!projection?.hasLayout && Array.isArray(legacy)) {
            const selected = new Set(legacy);
            const all = this.allPassives.map((item) => item.uuid);
            return new Set(all.filter((uuid) => !selected.has(uuid)));
        }
        return new Set();
    }

    get passivesList() {
        if(!this.token && !this.actor) return null;
        const projection = ui.BG3HOTBAR?.manager?.projection;
        const all = this.allPassives;

        // If the core explicitly projects a passive section, that ordering and
        // membership wins (including an intentionally empty section).
        if (projection?.hasPassiveSection) {
            const byUuid = new Map(all.map((item) => [item.uuid, item]));
            const projected = projection.passiveUuids.map((uuid) => byUuid.get(uuid)).filter(Boolean);
            // Legacy read-only selection: honour it only when no hudLayout has
            // been written yet.
            if (!projection.hasLayout) {
                const legacy = this.actor?.getFlag?.(BG3CONFIG.MODULE_NAME, "selectedPassives");
                if (Array.isArray(legacy)) {
                    const selected = new Set(legacy);
                    return projected.filter((item) => selected.has(item.uuid));
                }
            }
            return projected;
        }

        const hidden = this.hiddenSet;
        return all.filter((item) => !hidden.has(item.uuid));
    }

    async _registerEvents() {
        this.element.onmouseup = this._showPassivesDialog.bind(this);
    }

    async _showPassivesDialog(event) {
        event.preventDefault();
        event.stopPropagation();
        if (event.button !== 2) return;

        const visible = new Set((this.passivesList ?? []).map((item) => item.uuid));
        const availableFeatures = this.allPassives.map((item) => ({
            uuid: item.uuid,
            name: item.name,
            img: item.img,
            selected: visible.has(item.uuid)
        }));

        const dialog = new Dialog({
            title: "Configure Passive Features",
            content: await renderTemplate(`modules/${BG3CONFIG.MODULE_NAME}/templates/dialog/passives-dialog.hbs`, {
                features: availableFeatures
            }),
            buttons: {
                save: {
                    icon: '<i class="fas fa-save"></i>',
                    label: "Save",
                    callback: async (html) => {
                        const $dialogContent = $(html);
                        const newSelection = new Set();
                        $dialogContent.find("input.passives-checkbox").each(function() {
                            if ($(this).is(":checked")) {
                                newSelection.add($(this).val());
                            }
                        });

                        const operations = [];
                        for (const item of this.allPassives) {
                            const wasVisible = visible.has(item.uuid);
                            const nowVisible = newSelection.has(item.uuid);
                            if (wasVisible && !nowVisible) operations.push({ op: "hide", uuid: item.uuid });
                            if (!wasVisible && nowVisible) operations.push({ op: "unhide", uuid: item.uuid });
                        }
                        if (operations.length === 0) return;

                        try {
                            const controller = ui.BG3HOTBAR?.controller;
                            if (!controller) throw new Error('layout controller unavailable');
                            await controller.apply(this.actor, operations, {
                                baseSpec: ui.BG3HOTBAR.manager.getBaseSpec(),
                            });
                        } catch (error) {
                            console.error("BG3 Hotbar | Failed to save passive selection:", error);
                            ui.notifications.error("Failed to save passive selection.");
                        }
                    }
                },
                cancel: {
                    icon: '<i class="fas fa-times"></i>',
                    label: "Cancel"
                }
            },
            default: "save"
        }, {
            classes: ["configure-passives", "bg3-hud-dialog"],
            resizable: false
        });

        dialog.render(true);

        setTimeout(() => {
            const $rows = $('.passives-row');
            $rows.on('click', function(e) {
                if (!$(e.target).is('input')) {
                    const checkbox = $(this).find('input[type="checkbox"]');
                    checkbox.prop('checked', !checkbox.prop('checked'));
                }
            });
        }, 100);
    }

    async render() {
        await super.render();
        const passivesList = this.passivesList;

        this.element.innerHTML = '';

        if (passivesList && passivesList.length > 0) {
            const passives = passivesList.map((passive) => new PassiveButton({item: passive}, this));
            for(const passive of passives) this.element.appendChild(passive.element);
            await Promise.all(passives.map((passive) => passive.render()));
        }

        return this.element;
    }
}
