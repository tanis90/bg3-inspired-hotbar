import { RULES_VERSION, SECTION_IDS } from "./constants.js";

function section(id, options = {}) {
  return Object.freeze({
    id,
    container: options.container ?? null,
    independent: options.independent === true,
    emptyReason: options.emptyReason ?? `NO_${id.toUpperCase()}`
  });
}

const PC_SECTIONS = Object.freeze([
  section(SECTION_IDS.WEAPONS, { container: "weapon", emptyReason: "NO_EQUIPPED_WEAPONS" }),
  section(SECTION_IDS.ACTIONS, { container: "hotbar", emptyReason: "NO_ACTIONS" }),
  section(SECTION_IDS.BONUS, { container: "hotbar", emptyReason: "NO_BONUS_ACTIONS" }),
  section(SECTION_IDS.REACTIONS, { container: "hotbar", emptyReason: "NO_REACTIONS" }),
  section(SECTION_IDS.SPELLS, { container: "hotbar", emptyReason: "NO_PREPARED_SPELLS" }),
  section(SECTION_IDS.PASSIVES, { independent: true, emptyReason: "NO_PASSIVE_FEATURES" }),
  section(SECTION_IDS.OTHER, { emptyReason: "NO_OTHER_ITEMS" })
]);

const NPC_SECTIONS = Object.freeze([
  section(SECTION_IDS.MULTIATTACK, { container: "hotbar", emptyReason: "NO_MULTIATTACK" }),
  section(SECTION_IDS.SIGNATURE, { container: "hotbar", emptyReason: "NO_SIGNATURE_ACTIONS" }),
  section(SECTION_IDS.ATTACKS, { container: "hotbar", emptyReason: "NO_ATTACKS" }),
  section(SECTION_IDS.ACTIONS, { container: "hotbar", emptyReason: "NO_ACTIONS" }),
  section(SECTION_IDS.BONUS, { container: "hotbar", emptyReason: "NO_BONUS_ACTIONS" }),
  section(SECTION_IDS.REACTIONS, { container: "hotbar", emptyReason: "NO_REACTIONS" }),
  section(SECTION_IDS.SPELLS, { container: "hotbar", emptyReason: "NO_STATBLOCK_SPELLS" }),
  section(SECTION_IDS.PASSIVES, { independent: true, emptyReason: "NO_PASSIVE_FEATURES" }),
  section(SECTION_IDS.OTHER, { emptyReason: "NO_OTHER_ITEMS" })
]);

function makeRules(id, sections, hotbarSectionOrder) {
  const byId = Object.freeze(
    Object.fromEntries(sections.map((entry) => [entry.id, entry]))
  );
  return Object.freeze({
    id,
    version: RULES_VERSION,
    kind: id,
    sections,
    sectionById: byId,
    hotbarSectionOrder: Object.freeze(hotbarSectionOrder),
    weaponSection: id === "pc" ? SECTION_IDS.WEAPONS : null,
    weaponSectionId: id === "pc" ? SECTION_IDS.WEAPONS : null,
    attackSectionId: id === "npc" ? SECTION_IDS.ATTACKS : null,
    multiattackSectionId: id === "npc" ? SECTION_IDS.MULTIATTACK : null,
    signatureSectionId: id === "npc" ? SECTION_IDS.SIGNATURE : null,
    spellSectionId: SECTION_IDS.SPELLS,
    passiveSectionId: SECTION_IDS.PASSIVES,
    otherSectionId: SECTION_IDS.OTHER,
    activationSection: Object.freeze({
      action: SECTION_IDS.ACTIONS,
      bonus: SECTION_IDS.BONUS,
      reaction: SECTION_IDS.REACTIONS
    }),
    fallbackActionSection: SECTION_IDS.ACTIONS,
    isNpc: id === "npc"
  });
}

export const PC_RULES = makeRules("pc", PC_SECTIONS, [
  SECTION_IDS.ACTIONS,
  SECTION_IDS.BONUS,
  SECTION_IDS.REACTIONS,
  SECTION_IDS.SPELLS
]);

export const NPC_RULES = makeRules("npc", NPC_SECTIONS, [
  SECTION_IDS.MULTIATTACK,
  SECTION_IDS.SIGNATURE,
  SECTION_IDS.ATTACKS,
  SECTION_IDS.ACTIONS,
  SECTION_IDS.BONUS,
  SECTION_IDS.REACTIONS,
  SECTION_IDS.SPELLS
]);

export function selectRules(actor) {
  return actor?.type === "npc" ? NPC_RULES : PC_RULES;
}
