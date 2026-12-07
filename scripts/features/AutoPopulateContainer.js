import { BG3CONFIG } from "../utils/config.js";

export class AutoPopulateContainer {
  static async populateContainer() {
    console.warn("BG3 Hotbar | Auto-populate is retired; use drag/drop or Actor item grants.");
    ui.notifications?.warn?.("Auto-populate is retired. Drag items onto the hotbar instead.");
    return 0;
  }

  static _getExistingUuids() {
    const existingUuids = new Set();
    if (!ui.BG3HOTBAR?.components?.container?.components?.hotbar) return existingUuids;
    
    for (const gridContainer of ui.BG3HOTBAR.components.container.components.hotbar) {
      for (const slotKey in gridContainer.data.items) {
        const item = gridContainer.data.items[slotKey];
        if (item && item.uuid) {
          existingUuids.add(item.uuid);
        }
      }
    }
    return existingUuids;
  }

  static async _addItemsToContainer(items, container) {
    let addedCount = 0;
    
    try {
      // Check if we have permission to modify the actor
      if (!ui.BG3HOTBAR.manager.actor?.canUserModify(game.user, "update")) {
        console.debug("BG3 Inspired Hotbar | User lacks permission to modify token actor");
        return 0;
      }

      const cols = Number(container.data?.cols ?? 0);
      const rows = Number(container.data?.rows ?? 0);
      const capacity = Math.max(0, cols * rows);
      const used = Object.keys(container.data?.items ?? {}).length;
      if (items.length > capacity - used) {
        console.warn("BG3 Hotbar | Auto-populate skipped: not enough free slots.");
        ui.notifications?.warn?.("Auto-populate skipped: not enough free slots.");
        return 0;
      }
      addedCount = await this._addItemsExpandingContainer(items, container);
      
      // Render container and persist changes if we still have permission
      if (container.render) {
        container.render();
      }
      if (ui.BG3HOTBAR?.manager?.persist && ui.BG3HOTBAR.manager.actor?.canUserModify(game.user, "update")) {
        await ui.BG3HOTBAR.manager.persist();
      }
      
      return addedCount;
    } catch (error) {
      console.error("Error adding items to container:", error);
      return 0;
    }
  }

  static async _addItemsExpandingContainer(items, container) {
    let addedCount = 0;
    const cols = container.data?.cols;
    const rows = container.data?.rows;
    
    // Ensure container has proper data structure
    if (!container.data) {
      container.data = { items: {}, cols, rows };
    }
    if (!container.data.items) {
      container.data.items = {};
    }
    
    let r = 0;
    let c = 0;
    
    while (addedCount < items.length) {
      const slotKey = `${c}-${r}`;
      
      if (!container.data.items[slotKey]) {
        container.data.items[slotKey] = items[addedCount];
        addedCount++;
      }
      
      // Move right first, then down (rows first)
      c++;
      if (c >= cols) {
        c = 0;
        r++;
      }
    }
    
    return addedCount;
  }
}

export class AutoPopulateDialog extends Dialog {
    constructor(container) {
        const dialogData = {
            title: game.i18n.localize("BG3.Settings.ContainerAutoPopulate.DialogTitle"),
            content: "",
            buttons: {
            submit: {
                icon: '<i class="fas fa-save"></i>',
                label: game.i18n.localize("BG3.Settings.ContainerAutoPopulate.Populate"),
                callback: async (html) => {
                const selectedTypes = Array.from(html.find('.chip.active')).map(chip => chip.dataset.value);
                
                if (selectedTypes.length === 0) {
                    ui.notifications.warn("Please select at least one item type to populate.");
                    return;
                }
    
                try {
                    ui.notifications.info("Populating container...");
                    await this._populateContainer(selectedTypes);
                    ui.notifications.info("Container populated successfully.");
                } catch (error) {
                    console.error("Error populating container:", error);
                    ui.notifications.error("Failed to populate container. See console for details.");
                }
                }
            },
            cancel: {
                icon: '<i class="fas fa-times"></i>',
                label: game.i18n.localize("BG3.Settings.ContainerAutoPopulate.Cancel")
            }
            },
            default: "submit"
        };
    
        const options = {
            classes: ["bg3-hotbar-dialog", "auto-populate-dialog"],
            width: 800,
            height: "auto",
            jQuery: true,
            template: `modules/${BG3CONFIG.MODULE_NAME}/templates/dialog/auto-populate-container.html`
        };

        super(dialogData, options);
        this.actor = ui.BG3HOTBAR.manager.actor;
        this.container = container;
    }

    getData(options={}) {
        const data = super.getData(options);
        data.itemTypes = [
            { value: "weapon", label: game.i18n.localize("BG3.Settings.ContainerAutoPopulate.Weapons") },
            { value: "feat", label: game.i18n.localize("BG3.Settings.ContainerAutoPopulate.Features") },
            { value: "spell", label: game.i18n.localize("BG3.Settings.ContainerAutoPopulate.Spells") },
            { value: "equipment", label: game.i18n.localize("BG3.Settings.ContainerAutoPopulate.Equipment") },
            // Replace single "consumable" with individual subtypes
            { value: "consumable:potion", label: game.i18n.localize("BG3.Settings.ContainerAutoPopulate.Potions") },
            { value: "consumable:scroll", label: game.i18n.localize("BG3.Settings.ContainerAutoPopulate.Scrolls") },
            { value: "consumable:ammo", label: game.i18n.localize("BG3.Settings.ContainerAutoPopulate.Ammunition") },
            { value: "consumable:food", label: game.i18n.localize("BG3.Settings.ContainerAutoPopulate.Food") },
            { value: "consumable:wand", label: game.i18n.localize("BG3.Settings.ContainerAutoPopulate.Wands") },
            { value: "consumable:rod", label: game.i18n.localize("BG3.Settings.ContainerAutoPopulate.Rods") },
            { value: "consumable:poison", label: game.i18n.localize("BG3.Settings.ContainerAutoPopulate.Poisons") },
            { value: "consumable:trinket", label: game.i18n.localize("BG3.Settings.ContainerAutoPopulate.Trinkets") },
            { value: "tool", label: game.i18n.localize("BG3.Settings.ContainerAutoPopulate.Tools") },
            { value: "loot", label: game.i18n.localize("BG3.Settings.ContainerAutoPopulate.Loot") }
        ];
        return data;
    }

    activateListeners(html) {
        super.activateListeners(html);
        
        // Handle chip clicks
        html.find('.chip').on('click', function() {
            $(this).toggleClass('active');
        });
    }
    
    async _populateContainer() {
        console.warn("BG3 Hotbar | Auto-populate is retired; no items were changed.");
        ui.notifications?.warn?.("Auto-populate is retired. Drag items onto the hotbar instead.");
        return 0;
    }
}
