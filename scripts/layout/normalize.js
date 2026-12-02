import { layoutError } from "./errors.js";
import { asArray, asFiniteNumber, asTrimmedString, isSafeUuid, uniquePush } from "./util.js";

function normalizeActivation(raw) {
  if (raw == null) return { type: "", value: null, condition: "" };
  if (typeof raw === "string") {
    return { type: raw.trim().toLowerCase(), value: null, condition: "" };
  }
  if (typeof raw !== "object") return { type: "", value: null, condition: "" };
  return {
    type: asTrimmedString(raw.type).toLowerCase(),
    value: asFiniteNumber(raw.value),
    condition: asTrimmedString(raw.condition)
  };
}

function isActiveType(type) {
  return Boolean(type) && type !== "none";
}

function activityEntries(raw) {
  if (raw == null) return [];
  if (Array.isArray(raw)) return raw.map((activity, index) => [activity?._id ?? activity?.id ?? String(index), activity]);
  if (typeof raw.entries === "function") return Array.from(raw.entries());
  if (typeof raw.values === "function") return Array.from(raw.values()).map((activity, index) => [activity?._id ?? activity?.id ?? String(index), activity]);
  if (typeof raw === "object") return Object.entries(raw);
  return [];
}

function normalizeActivity(raw, fallbackId, itemUuid) {
  const activity = raw && typeof raw === "object" ? raw : {};
  const activation = normalizeActivation(activity.activation);
  const id = asTrimmedString(activity._id ?? activity.id ?? fallbackId) || fallbackId || null;
  return {
    id,
    uuid: asTrimmedString(activity.uuid) || (id ? `${itemUuid}.Activity.${id}` : null),
    type: asTrimmedString(activity.type),
    activation,
    active: isActiveType(activation.type)
  };
}

function normalizeUses(system) {
  const raw = system?.uses && typeof system.uses === "object" ? system.uses : {};
  const max = asFiniteNumber(raw.max);
  const value = asFiniteNumber(raw.value);
  const spent = asFiniteNumber(raw.spent);
  return {
    max,
    value,
    spent,
    hasLimitedUses: max !== null && max > 0
  };
}

export function getActorUuid(actor) {
  if (!actor || typeof actor !== "object") {
    throw layoutError("INVALID_ACTOR", "Actor is required");
  }
  const uuid = asTrimmedString(actor.uuid);
  if (uuid) return uuid;
  const id = asTrimmedString(actor.id);
  if (id) return `Actor.${id}`;
  throw layoutError("INVALID_ACTOR", "Actor has neither uuid nor id");
}

function deriveItemUuid(actor, item) {
  const explicit = asTrimmedString(item?.uuid);
  if (explicit) return explicit;
  const itemId = asTrimmedString(item?.id ?? item?._id);
  if (!itemId) return null;
  const actorUuid = asTrimmedString(actor?.uuid);
  const actorBase = actorUuid.startsWith("Actor.")
    ? actorUuid
    : asTrimmedString(actor?.id)
      ? `Actor.${asTrimmedString(actor.id)}`
      : "";
  return actorBase ? `${actorBase}.Item.${itemId}` : null;
}

export function normalizeItem(actor, item) {
  if (!item || typeof item !== "object") return null;
  const uuid = deriveItemUuid(actor, item);
  if (!uuid || !isSafeUuid(uuid)) return null;

  const system = item.system && typeof item.system === "object" ? item.system : {};
  const itemType = asTrimmedString(item.type) || "unknown";
  const identifier = asTrimmedString(system.identifier ?? item.identifier);
  const systemTypeValue = typeof system.type === "string"
    ? asTrimmedString(system.type)
    : asTrimmedString(system.type?.value);
  const activities = activityEntries(system.activities)
    .map(([key, activity]) => normalizeActivity(activity, asTrimmedString(key), uuid))
    .sort((a, b) => {
      const left = a.id ?? "";
      const right = b.id ?? "";
      return left < right ? -1 : left > right ? 1 : 0;
    });
  const activityTypes = [];
  for (const activity of activities) {
    if (activity.active) uniquePush(activityTypes, activity.activation.type);
  }

  const legacyActivation = normalizeActivation(system.activation ?? item.activation);
  const legacyActive = isActiveType(legacyActivation.type);
  const activationTypes = activityTypes.length > 0
    ? activityTypes.slice()
    : legacyActive
      ? [legacyActivation.type]
      : [];
  const uses = normalizeUses(system);
  const quantity = asFiniteNumber(system.quantity);
  const preparedRaw = system.prepared ?? system.preparation?.prepared;
  const prepared = typeof preparedRaw === "number" ? preparedRaw !== 0 : Boolean(preparedRaw);
  const method = asTrimmedString(system.method ?? system.preparation?.mode);
  const equipped = Boolean(system.equipped);

  const availabilityReasons = [];
  let available = true;
  if (quantity !== null && quantity <= 0) {
    available = false;
    uniquePush(availabilityReasons, "QUANTITY_DEPLETED");
  }
  if (uses.hasLimitedUses) {
    const spentAll = uses.spent !== null && uses.spent >= uses.max;
    const valueEmpty = uses.value !== null && uses.value <= 0;
    if (spentAll || valueEmpty) {
      available = false;
      uniquePush(availabilityReasons, "USES_DEPLETED");
    }
  }

  const activation = legacyActivation;
  const sortIdentifier = identifier ? identifier.toLowerCase() : "\uffff";
  return {
    uuid,
    name: typeof item.name === "string" ? item.name : "",
    itemType,
    identifier,
    systemTypeValue,
    level: asFiniteNumber(system.level) ?? 0,
    method,
    prepared,
    preparedRaw: preparedRaw ?? null,
    equipped,
    quantity,
    activation,
    legacyActivationActive: legacyActive,
    activities,
    activityTypes: activities.map((activity) => activity.activation.type).filter(Boolean),
    activationTypes,
    hasActiveActivation: activationTypes.length > 0,
    legacyActivationFallback: activityTypes.length === 0 && legacyActive,
    uses,
    available,
    availabilityReasons,
    sortKey: `${sortIdentifier}\u0000${uuid}`
  };
}

export function normalizeActorItems(actor) {
  const actorUuid = getActorUuid(actor);
  const rawItems = asArray(actor.items);
  const diagnostics = [];
  const items = [];
  const seen = new Set();
  for (const rawItem of rawItems) {
    const item = normalizeItem(actor, rawItem);
    if (!item) {
      diagnostics.push({
        code: "ITEM_WITHOUT_UUID",
        message: "Actor item has no usable UUID and was skipped"
      });
      continue;
    }
    if (seen.has(item.uuid)) {
      diagnostics.push({
        code: "DUPLICATE_ITEM_UUID",
        message: "Duplicate actor item UUID was ignored",
        uuid: item.uuid
      });
      continue;
    }
    seen.add(item.uuid);
    items.push(item);
  }
  items.sort((a, b) => (a.uuid < b.uuid ? -1 : a.uuid > b.uuid ? 1 : 0));
  return { actorUuid, items, diagnostics, itemByUuid: new Map(items.map((item) => [item.uuid, item])) };
}

export function itemSignatureData(item) {
  return {
    uuid: item.uuid,
    name: item.name,
    itemType: item.itemType,
    identifier: item.identifier,
    systemTypeValue: item.systemTypeValue,
    level: item.level,
    method: item.method,
    prepared: item.prepared,
    equipped: item.equipped,
    quantity: item.quantity,
    activation: item.activation,
    activationTypes: item.activationTypes,
    activities: item.activities.map((activity) => ({
      id: activity.id,
      uuid: activity.uuid,
      type: activity.type,
      activation: activity.activation,
      active: activity.active
    })),
    uses: item.uses,
    available: item.available,
    reasons: item.availabilityReasons
  };
}
