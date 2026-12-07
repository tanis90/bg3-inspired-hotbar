import {
  ACTIONABLE_ITEM_TYPES,
  ACTIVATION_PRIORITY,
  NON_ACTIONABLE_ITEM_TYPES,
  SECTION_IDS,
  SPELL_METHODS_WITHOUT_PREPARATION
} from "./constants.js";
import { asArray, uniquePush } from "./util.js";

const ACTIONABLE = new Set(ACTIONABLE_ITEM_TYPES);
const NON_ACTIONABLE = new Set(NON_ACTIONABLE_ITEM_TYPES);
const FREE_SPELL_METHODS = new Set(SPELL_METHODS_WITHOUT_PREPARATION.map((value) => value.toLowerCase()));

function normalizedToken(value) {
  return String(value ?? "").toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, "");
}

function isMultiattack(item) {
  if (item.itemType !== "feat" && !item.identifier) return false;
  const identifier = normalizedToken(item.identifier);
  if (identifier) {
    return identifier === "multiattack" || identifier.startsWith("multiattack");
  }
  if (item.itemType !== "feat") return false;
  const name = normalizedToken(item.name);
  return name.startsWith("multiattack") || name.includes("multiattack") || name.includes("多重攻击");
}

function isSignatureAction(item) {
  const identifier = normalizedToken(item.identifier);
  if (identifier) {
    return identifier.includes("signature") || identifier.includes("signatureaction");
  }
  const typeToken = normalizedToken(item.systemTypeValue);
  if (typeToken.includes("signature")) return true;
  if (item.itemType !== "feat") return false;
  const name = normalizedToken(item.name);
  return name.includes("signature") || name.includes("标志性");
}

function activationSection(item, rules) {
  const types = new Set(item.activationTypes);
  for (const type of ACTIVATION_PRIORITY) {
    if (types.has(type)) {
      return { section: rules.activationSection[type], reason: null, activationType: type };
    }
  }
  const first = item.activationTypes[0] ?? null;
  if (first) {
    return {
      section: rules.fallbackActionSection,
      reason: "ACTIVATION_TYPE_FALLBACK",
      activationType: first
    };
  }
  return { section: rules.fallbackActionSection, reason: "NO_ACTIVE_ACTIVATION_FALLBACK", activationType: null };
}

function primaryActivity(item, preferredActivation) {
  if (item.activities.length === 0) return null;
  if (preferredActivation) {
    const match = item.activities.find((activity) => activity.activation.type === preferredActivation);
    if (match) return match;
  }
  for (const type of ACTIVATION_PRIORITY) {
    const match = item.activities.find((activity) => activity.activation.type === type);
    if (match) return match;
  }
  return item.activities.find((activity) => activity.active) ?? item.activities[0];
}

function isActiveActivationType(type) {
  return typeof type === "string" && type.trim() !== "" && type.trim().toLowerCase() !== "none";
}

export function isPassiveItem(item) {
  if (!item || typeof item !== "object") return false;
  const itemType = item.itemType ?? item.type;
  if (itemType !== "feat") return false;
  if (typeof item.hasActiveActivation === "boolean") return !item.hasActiveActivation;
  if (Array.isArray(item.activationTypes)) return !item.activationTypes.some(isActiveActivationType);

  const activities = item.activities ?? item.system?.activities;
  if (activities != null) {
    for (const activity of asArray(activities)) {
      if (isActiveActivationType(activity?.activation?.type ?? activity?.activationType)) return false;
    }
  }
  const legacy = item.system?.activation?.type ?? item.activation?.type;
  return !isActiveActivationType(legacy);
}

function spellEligibility(item, rules) {
  if (rules.isNpc) {
    return { eligible: true, reasons: ["NPC_STATBLOCK_SPELL"] };
  }
  if (item.level === 0) {
    return { eligible: true, reasons: ["SPELL_CANTRIP"] };
  }
  if (item.prepared) {
    return { eligible: true, reasons: ["SPELL_PREPARED"] };
  }
  const method = item.method.toLowerCase();
  if (method && FREE_SPELL_METHODS.has(method)) {
    return { eligible: true, reasons: ["SPELL_METHOD_FREE"] };
  }
  return { eligible: false, reasons: ["SPELL_UNPREPARED"] };
}

export function classifyItem(item, rules) {
  const reasons = [];
  for (const reason of item.availabilityReasons) uniquePush(reasons, reason);
  if (item.activities.length > 1) uniquePush(reasons, "MULTIPLE_ACTIVITIES");
  if (item.activationTypes.length > 1) uniquePush(reasons, "MULTIPLE_ACTIVATION_TYPES");
  if (item.legacyActivationFallback) uniquePush(reasons, "LEGACY_ACTIVATION");

  let section = SECTION_IDS.OTHER;
  let placeable = false;
  let independent = false;
  let preferredActivation = null;

  const npcMultiattack = rules.isNpc && isMultiattack(item);
  const npcSignature = rules.isNpc && !npcMultiattack && isSignatureAction(item);
  const isPassiveFeat = isPassiveItem(item);

  if (npcMultiattack) {
    section = rules.multiattackSectionId;
    placeable = true;
    preferredActivation = "action";
    uniquePush(reasons, "NPC_MULTIATTACK");
  } else if (npcSignature) {
    section = rules.signatureSectionId;
    placeable = true;
    preferredActivation = "action";
    uniquePush(reasons, "NPC_SIGNATURE_ACTION");
  } else if (isPassiveFeat) {
    section = rules.passiveSectionId;
    independent = true;
    uniquePush(reasons, "PASSIVE_FEATURE");
  } else if (item.itemType === "weapon") {
    if (rules.isNpc) {
      section = rules.attackSectionId;
      placeable = true;
      preferredActivation = "action";
      uniquePush(reasons, "NPC_ATTACK_GROUP");
    } else {
      section = rules.weaponSectionId;
      placeable = item.equipped;
      preferredActivation = "action";
      if (!item.equipped) uniquePush(reasons, "WEAPON_NOT_EQUIPPED");
    }
  } else if (item.itemType === "spell") {
    section = rules.spellSectionId;
    const eligibility = spellEligibility(item, rules);
    placeable = eligibility.eligible;
    for (const reason of eligibility.reasons) uniquePush(reasons, reason);
    preferredActivation = "action";
  } else if (item.hasActiveActivation) {
    const activated = activationSection(item, rules);
    section = activated.section;
    placeable = true;
    preferredActivation = activated.activationType;
    if (activated.reason) uniquePush(reasons, activated.reason);
  } else if (NON_ACTIONABLE.has(item.itemType)) {
    section = rules.otherSectionId;
    placeable = false;
    uniquePush(reasons, "NOT_ACTIONABLE");
  } else {
    section = rules.fallbackActionSection;
    placeable = true;
    if (!ACTIONABLE.has(item.itemType)) {
      uniquePush(reasons, "UNKNOWN_ITEM_TYPE_FALLBACK");
    } else {
      uniquePush(reasons, "NO_ACTIVE_ACTIVATION_FALLBACK");
    }
  }

  if (item.itemType === "consumable" && item.quantity !== null && item.quantity <= 0) {
    placeable = false;
    uniquePush(reasons, "QUANTITY_DEPLETED");
  }

  const sectionConfig = rules.sectionById[section];
  const baseContainer = placeable ? sectionConfig?.container ?? null : null;
  if (!ACTIONABLE.has(item.itemType) && !NON_ACTIONABLE.has(item.itemType)) {
    uniquePush(reasons, "UNKNOWN_ITEM_TYPE_FALLBACK");
  }
  const primary = primaryActivity(item, preferredActivation);
  const activityUuids = item.activities.map((activity) => activity.uuid).filter(Boolean);

  return {
    ...item,
    activationTypes: item.activationTypes.slice().sort(),
    section,
    placeable,
    independent,
    baseContainer,
    reasons,
    activityUuids,
    primaryActivityUuid: primary?.uuid ?? null,
    primaryActivityId: primary?.id ?? null
  };
}
