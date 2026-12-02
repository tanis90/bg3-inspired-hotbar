import { CONTAINERS } from "./constants.js";
import { canonicalLayout, comparePlacements, hiddenSet, placementMap, slotKey } from "./layout.js";
import { compareStrings } from "./util.js";

export function filterOwnedLayout(layout, itemByUuid) {
  if (layout == null) return { layout: null, diagnostics: [] };
  const diagnostics = [];
  const placements = [];
  for (const placement of layout.placements) {
    if (!itemByUuid.has(placement.uuid)) {
      diagnostics.push({
        code: "STALE_PLACEMENT",
        message: "Saved placement references an item that is no longer on the Actor",
        uuid: placement.uuid,
        container: placement.container,
        index: placement.index,
        slot: placement.slot
      });
      continue;
    }
    placements.push(placement);
  }
  const hidden = [];
  for (const uuid of layout.hidden) {
    if (!itemByUuid.has(uuid)) {
      diagnostics.push({
        code: "STALE_HIDDEN",
        message: "Saved hidden entry references an item that is no longer on the Actor",
        uuid
      });
      continue;
    }
    hidden.push(uuid);
  }
  return {
    layout: canonicalLayout({ v: layout.v, placements, hidden, activeSet: layout.activeSet }),
    diagnostics
  };
}

function createAllocator(containerId, occupied) {
  const config = CONTAINERS[containerId];
  const slots = [];
  for (let index = 0; index < config.count; index += 1) {
    for (let row = 0; row < config.rows; row += 1) {
      for (let col = 0; col < config.cols; col += 1) {
        slots.push({ container: containerId, index, slot: `${col}-${row}` });
      }
    }
  }
  let cursor = 0;
  return (uuid) => {
    while (cursor < slots.length) {
      const placement = slots[cursor];
      cursor += 1;
      const key = slotKey(placement.container, placement.index, placement.slot);
      if (occupied.has(key)) continue;
      occupied.set(key, uuid);
      return { uuid, ...placement };
    }
    return null;
  };
}

function sortedBySortKey(items) {
  return items.slice().sort((a, b) => compareStrings(a.sortKey, b.sortKey));
}

function effectiveEntry(item, placement) {
  return {
    uuid: item.uuid,
    activityUuid: item.primaryActivityUuid,
    activityUuids: item.activityUuids,
    available: item.available,
    reasons: item.reasons,
    container: placement?.container ?? null,
    containerIndex: placement?.index ?? null,
    index: placement?.index ?? null,
    slot: placement?.slot ?? null
  };
}

export function buildEffective(items, layout, rules, legacyActiveSet = 0, diagnostics = []) {
  const allPlacements = placementMap(layout);
  const hidden = hiddenSet(layout);
  const itemByUuid = new Map(items.map((item) => [item.uuid, item]));
  const diagnosticsOut = diagnostics.slice();
  const visiblePlacements = new Map();
  const occupied = new Map();

  for (const [uuid, placement] of allPlacements.entries()) {
    if (hidden.has(uuid)) continue;
    const item = itemByUuid.get(uuid);
    if (!item) continue;
    if (!item.placeable) {
      diagnosticsOut.push({
        code: "PLACEMENT_INELIGIBLE",
        message: "Saved placement is ignored until the item is eligible for the base projection",
        uuid,
        section: item.section,
        reasons: item.reasons.slice()
      });
      continue;
    }
    visiblePlacements.set(uuid, placement);
    occupied.set(slotKey(placement.container, placement.index, placement.slot), uuid);
  }

  const overflowEntries = { hotbar: [], weapon: [] };
  const allocators = {
    hotbar: createAllocator("hotbar", occupied),
    weapon: createAllocator("weapon", occupied)
  };

  const baseCandidates = items.filter(
    (item) => item.placeable && !hidden.has(item.uuid) && !allPlacements.has(item.uuid)
  );

  const orderedHotbar = [];
  const listed = new Set();
  for (const sectionId of rules.hotbarSectionOrder) {
    for (const item of sortedBySortKey(baseCandidates.filter((entry) => entry.section === sectionId && entry.baseContainer === "hotbar"))) {
      orderedHotbar.push(item);
      listed.add(item.uuid);
    }
  }
  for (const item of sortedBySortKey(baseCandidates.filter((entry) => entry.baseContainer === "hotbar" && !listed.has(entry.uuid)))) {
    orderedHotbar.push(item);
  }

  const orderedWeapon = sortedBySortKey(baseCandidates.filter((item) => item.baseContainer === "weapon"));

  for (const item of orderedHotbar) {
    const placement = allocators.hotbar(item.uuid);
    if (placement) visiblePlacements.set(item.uuid, placement);
    else overflowEntries.hotbar.push(item);
  }
  for (const item of orderedWeapon) {
    const placement = allocators.weapon(item.uuid);
    if (placement) visiblePlacements.set(item.uuid, placement);
    else overflowEntries.weapon.push(item);
  }

  const sections = [];
  const collapsed = [];
  for (const section of rules.sections) {
    const candidates = items.filter((item) => item.section === section.id && !hidden.has(item.uuid));
    const entries = candidates
      .filter((item) => (item.placeable && visiblePlacements.has(item.uuid)) || section.independent)
      .sort((a, b) => {
        const placementA = visiblePlacements.get(a.uuid) ?? null;
        const placementB = visiblePlacements.get(b.uuid) ?? null;
        if (placementA && placementB) return comparePlacements(placementA, placementB);
        if (placementA) return -1;
        if (placementB) return 1;
        return compareStrings(a.sortKey, b.sortKey);
      })
      .map((item) => effectiveEntry(item, item.placeable ? visiblePlacements.get(item.uuid) ?? null : null));

    if (entries.length > 0) {
      sections.push({ id: section.id, entries });
    } else {
      collapsed.push({ id: section.id, reason: section.emptyReason });
    }
  }

  const overflow = {};
  for (const containerId of ["hotbar", "weapon"]) {
    const config = CONTAINERS[containerId];
    const used = Array.from(occupied.keys()).filter((key) => key.startsWith(`${containerId}\u0000`)).length;
    overflow[containerId] = {
      capacity: config.capacity,
      used,
      entries: overflowEntries[containerId].map((item) => ({
        uuid: item.uuid,
        name: item.name,
        section: item.section,
        available: item.available,
        reasons: [...item.reasons, containerId === "hotbar" ? "HOTBAR_FULL" : "WEAPON_FULL"]
      }))
    };
  }

  return {
    sections,
    overflow,
    hidden: Array.from(hidden).filter((uuid) => itemByUuid.has(uuid)).sort(),
    collapsed,
    activeSet: layout?.activeSet ?? legacyActiveSet,
    placements: Array.from(visiblePlacements.values()).sort(comparePlacements),
    diagnostics: diagnosticsOut
  };
}
