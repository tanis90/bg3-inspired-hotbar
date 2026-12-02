// Auto-populate defaults dialog.
// Automatic token/actor population is intentionally disabled; see
// AutoPopulateCreateToken at the bottom of this file.

import { BG3CONFIG } from '../utils/config.js';

export class AutoPopulateDefaults extends FormApplication {
    static get defaultOptions() {
        return foundry.utils.mergeObject(super.defaultOptions, {
            id: "bg3-hotbar-auto-populate-defaults",
            title: game.i18n.localize("BG3.Settings.ContainerAutoPopulate.DefaultsTitle"),
            template: `modules/${BG3CONFIG.MODULE_NAME}/templates/dialog/auto-populate-defaults.html`,
            width: 800,
            height: "auto",
            closeOnSubmit: true,
            submitOnClose: false
        });
    }

    render() {
        // Retired from the reachable UI. Keep the class registered for
        // compatibility but fail closed instead of exposing an auto-populate
        // settings page.
        ui.notifications?.warn?.("Auto-population settings are retired.");
        return this;
    }

    getData() {
        // Get current settings for each container
        const containerSettings = {
            container1: game.settings.get(BG3CONFIG.MODULE_NAME, 'container1AutoPopulate'),
            container2: game.settings.get(BG3CONFIG.MODULE_NAME, 'container2AutoPopulate'),
            container3: game.settings.get(BG3CONFIG.MODULE_NAME, 'container3AutoPopulate'),
            allowPassive: game.settings.get(BG3CONFIG.MODULE_NAME, 'noActivityAutoPopulate')
        };

        // Define available choices
        const choices = {
            weapon: game.i18n.localize("BG3.Settings.ContainerAutoPopulate.Weapons"),
            feat: game.i18n.localize("BG3.Settings.ContainerAutoPopulate.Features"),
            spell: game.i18n.localize("BG3.Settings.ContainerAutoPopulate.Spells"),
            equipment: game.i18n.localize("BG3.Settings.ContainerAutoPopulate.Equipment"),
            // Replace single "consumable" with individual subtypes
            "consumable:potion": game.i18n.localize("BG3.Settings.ContainerAutoPopulate.Potions"),
            "consumable:scroll": game.i18n.localize("BG3.Settings.ContainerAutoPopulate.Scrolls"),
            "consumable:ammo": game.i18n.localize("BG3.Settings.ContainerAutoPopulate.Ammunition"),
            "consumable:food": game.i18n.localize("BG3.Settings.ContainerAutoPopulate.Food"),
            "consumable:wand": game.i18n.localize("BG3.Settings.ContainerAutoPopulate.Wands"),
            "consumable:rod": game.i18n.localize("BG3.Settings.ContainerAutoPopulate.Rods"),
            "consumable:poison": game.i18n.localize("BG3.Settings.ContainerAutoPopulate.Poisons"),
            "consumable:trinket": game.i18n.localize("BG3.Settings.ContainerAutoPopulate.Trinkets"),
            tool: game.i18n.localize("BG3.Settings.ContainerAutoPopulate.Tools"),
            loot: game.i18n.localize("BG3.Settings.ContainerAutoPopulate.Loot")
        };

        // Register the includes helper if it doesn't exist
        if (!Handlebars.helpers.includes) {
            Handlebars.registerHelper('includes', function(array, value) {
                return array?.includes(value) ?? false;
            });
        }

        return {
            containerSettings,
            choices
        };
    }

    async _updateObject(event, formData) {
        try {
            // Update all container settings
            const containers = ['container1', 'container2', 'container3'];
            for (const container of containers) {
                const selectedTypes = Array.from(this.element[0].querySelectorAll(`.container-chips[data-container="${container}"] .chip.active`))
                    .map(chip => chip.dataset.value);
                
                await game.settings.set(BG3CONFIG.MODULE_NAME, `${container}AutoPopulate`, selectedTypes);
            }
            await game.settings.set(BG3CONFIG.MODULE_NAME, `noActivityAutoPopulate`, this.element[0].querySelector("#passive-populate-checkbox").checked);
            ui.notifications.info(game.i18n.localize("BG3.Settings.ContainerAutoPopulate.SaveSuccess"));
        } catch (error) {
            console.error("Error saving container settings:", error);
            ui.notifications.error("Error saving container settings");
        }
    }

    activateListeners(html) {
        super.activateListeners(html);

        // Handle chip clicks
        html.find('.chip').on('click', event => {
            event.preventDefault();
            const chip = event.currentTarget;
            chip.classList.toggle('active');
        });
    }
}

export class AutoPopulateCreateToken {
    /**
     * Automatic token/actor population is disabled. Display is derived from
     * Actor.items + hudLayout at render time; creation must not write flags,
     * selectedPassives, containersConfig or equipment state.
     */
    static async populateUnlinkedToken() {
        return false;
    }
}
