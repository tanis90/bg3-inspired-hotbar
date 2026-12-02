export function makeItem(id, type, name, system = {}, extra = {}) {
  return {
    id,
    _id: id,
    uuid: `Actor.test.Item.${id}`,
    name,
    type,
    system,
    ...extra
  };
}

export function activities(...entries) {
  const out = {};
  entries.forEach((entry, index) => {
    const id = entry.id ?? `activity-${index}`;
    out[id] = {
      _id: id,
      type: entry.type ?? "utility",
      activation: entry.activation ?? { type: "action" },
      ...entry.extra
    };
  });
  return out;
}

export function makeActor({
  id = "test",
  uuid = `Actor.${id}`,
  type = "character",
  name = "Test Actor",
  items = [],
  flags = {}
} = {}) {
  const actor = {
    id,
    uuid,
    type,
    name,
    items,
    flags: structuredClone(flags),
    writes: []
  };
  actor.getFlag = function getFlag(scope, key) {
    return this.flags?.[scope]?.[key] ?? null;
  };
  actor.setFlag = async function setFlag(scope, key, value) {
    this.writes.push({ method: "setFlag", scope, key });
    this.flags[scope] ??= {};
    this.flags[scope][key] = structuredClone(value);
  };
  actor.unsetFlag = async function unsetFlag(scope, key) {
    this.writes.push({ method: "unsetFlag", scope, key });
    if (this.flags?.[scope]) delete this.flags[scope][key];
  };
  return actor;
}

export function snapshot(value) {
  return structuredClone(value);
}

export function sectionById(effective, id) {
  return effective.sections.find((section) => section.id === id) ?? null;
}

export function entriesFor(effective, id) {
  return sectionById(effective, id)?.entries ?? [];
}

export function placementFor(readResult, uuid) {
  return readResult.items.find((item) => item.uuid === uuid)?.placement ?? null;
}
