export const MODULE_ID = "bg3-inspired-hotbar";
export const LAYOUT_FLAG = "hudLayout";
export const LEGACY_ACTIVE_SET_FLAG = "activeSet";
export const LEGACY_CONTAINERS_FLAG = "containersConfig";
export const RULES_VERSION = 1;
export const LAYOUT_VERSION = 1;

export const CONTAINER_IDS = Object.freeze(["hotbar", "weapon"]);

export const CONTAINERS = Object.freeze({
  hotbar: Object.freeze({
    id: "hotbar",
    count: 3,
    cols: 5,
    rows: 3,
    get capacity() {
      return this.count * this.cols * this.rows;
    }
  }),
  weapon: Object.freeze({
    id: "weapon",
    count: 3,
    cols: 2,
    rows: 1,
    get capacity() {
      return this.count * this.cols * this.rows;
    }
  })
});

export const MAX_PLACEMENTS = 500;
export const MAX_HIDDEN = 500;
export const MAX_OPERATIONS = 200;
export const MAX_UUID_LENGTH = 512;
export const MAX_STRING_LENGTH = 512;

export const ACTIVE_ACTIVATION_TYPES = Object.freeze([
  "action",
  "bonus",
  "reaction",
  "special",
  "legendary",
  "lair",
  "crew",
  "minute",
  "hour",
  "day",
  "shortRest",
  "longRest"
]);

export const ACTIVATION_PRIORITY = Object.freeze(["action", "bonus", "reaction"]);

export const ACTIONABLE_ITEM_TYPES = Object.freeze([
  "weapon",
  "spell",
  "feat",
  "consumable",
  "equipment",
  "tool"
]);

export const NON_ACTIONABLE_ITEM_TYPES = Object.freeze([
  "loot",
  "container",
  "backpack",
  "class",
  "subclass",
  "race",
  "background"
]);

export const SPELL_METHODS_WITHOUT_PREPARATION = Object.freeze([
  "atwill",
  "innate",
  "pact",
  "ritual",
  "always",
  "apothecary"
]);

export const SECTION_IDS = Object.freeze({
  WEAPONS: "weapons",
  MULTIATTACK: "multiattack",
  SIGNATURE: "signature",
  ATTACKS: "attacks",
  ACTIONS: "actions",
  BONUS: "bonus",
  REACTIONS: "reactions",
  SPELLS: "spells",
  PASSIVES: "passives",
  OTHER: "other"
});
