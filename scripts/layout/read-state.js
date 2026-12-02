import { RULES_VERSION } from "./constants.js";
import { parseLayout } from "./layout.js";
import { itemSignatureData } from "./normalize.js";
import { hashSignature, stableStringify } from "./util.js";

function layoutSignatureValue(rawLayout) {
  if (rawLayout == null) return null;
  try {
    return parseLayout(rawLayout);
  } catch {
    try {
      return { invalid: true, value: JSON.parse(JSON.stringify(rawLayout)) };
    } catch {
      return { invalid: true, value: stableStringify(rawLayout) ?? null };
    }
  }
}

export function buildReadState({ actorUuid, actorType, rules, items, rawLayout, legacyLayout, legacyActiveSet }) {
  const layout = layoutSignatureValue(rawLayout);
  const legacy = layout == null ? layoutSignatureValue(legacyLayout) : null;
  const payload = {
    rulesVersion: RULES_VERSION,
    rules: { id: rules.id, version: rules.version },
    actor: { uuid: actorUuid, type: actorType ?? null },
    layout,
    legacyLayout: legacy,
    legacyActiveSet: layout == null ? legacyActiveSet ?? 0 : null,
    items: items
      .slice()
      .sort((a, b) => (a.uuid < b.uuid ? -1 : a.uuid > b.uuid ? 1 : 0))
      .map((item) => ({
        ...itemSignatureData(item),
        section: item.section,
        placeable: item.placeable,
        independent: item.independent,
        reasons: item.reasons,
        primaryActivityUuid: item.primaryActivityUuid ?? null
      }))
  };
  return {
    actorUuid,
    signature: hashSignature(payload),
    rulesVersion: RULES_VERSION
  };
}

export function readStateMatches(expected, actual) {
  if (expected == null) return true;
  if (typeof expected !== "object") return false;
  return expected.actorUuid === actual.actorUuid
    && typeof expected.signature === "string"
    && expected.signature === actual.signature;
}
