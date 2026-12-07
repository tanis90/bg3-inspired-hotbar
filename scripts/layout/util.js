import { layoutError } from "./errors.js";
import { MAX_STRING_LENGTH } from "./constants.js";

const UNSAFE_STRING = /[\u0000-\u001f<>]|javascript:/i;
const SAFE_UUID = /^[A-Za-z0-9._:-]+$/;

export function isPlainObject(value) {
  if (value === null || typeof value !== "object") return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export function asArray(value) {
  if (value == null) return [];
  if (Array.isArray(value)) return value.slice();
  if (typeof value.values === "function") return Array.from(value.values());
  if (typeof value[Symbol.iterator] === "function" && typeof value !== "string") {
    return Array.from(value);
  }
  if (typeof value === "object") return Object.values(value);
  return [];
}

export function asFiniteNumber(value) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const number = Number(value);
    if (Number.isFinite(number)) return number;
  }
  return null;
}

export function asTrimmedString(value) {
  return typeof value === "string" ? value.trim() : "";
}

export function clonePlain(value) {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(clonePlain);
  const out = {};
  for (const key of Object.keys(value)) out[key] = clonePlain(value[key]);
  return out;
}

export function stableStringify(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const keys = Object.keys(value)
    .filter((key) => value[key] !== undefined)
    .sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(",")}}`;
}

export function deepEqual(a, b) {
  return stableStringify(a) === stableStringify(b);
}

export function hashSignature(payload) {
  const text = typeof payload === "string" ? payload : stableStringify(payload);
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= BigInt(text.charCodeAt(index));
    hash = BigInt.asUintN(64, hash * prime);
  }
  return `fnv1a64:${hash.toString(16).padStart(16, "0")}`;
}

export function isSafeUuid(value) {
  return typeof value === "string" && value.length > 0 && value.length <= MAX_STRING_LENGTH && SAFE_UUID.test(value);
}

export function assertSafeUuid(value, label = "uuid", code = "INVALID_LAYOUT") {
  if (typeof value !== "string") {
    throw layoutError(code, `${label} must be a string`);
  }
  const uuid = value.trim();
  if (!uuid || uuid.length > MAX_STRING_LENGTH || !SAFE_UUID.test(uuid)) {
    throw layoutError(code, `${label} is not a safe UUID`);
  }
  return uuid;
}

export function assertSafeString(value, label, maxLength = MAX_STRING_LENGTH, code = "INVALID_LAYOUT") {
  if (typeof value !== "string") {
    throw layoutError(code, `${label} must be a string`);
  }
  if (!value || value.length > maxLength || UNSAFE_STRING.test(value)) {
    throw layoutError(code, `${label} is not a safe string`);
  }
  return value;
}

export function assertPlainJson(value, path = "value", code = "INVALID_LAYOUT") {
  if (value === null) return;
  const type = typeof value;
  if (type === "string") {
    if (value.length > MAX_STRING_LENGTH || UNSAFE_STRING.test(value)) {
      throw layoutError(code, `${path} contains unsafe text`);
    }
    return;
  }
  if (type === "number") {
    if (!Number.isFinite(value)) {
      throw layoutError(code, `${path} must be a finite number`);
    }
    return;
  }
  if (type === "boolean") return;
  if (type !== "object") {
    throw layoutError(code, `${path} must be plain JSON`);
  }
  if (Array.isArray(value)) {
    value.forEach((entry, index) => assertPlainJson(entry, `${path}[${index}]`, code));
    return;
  }
  if (!isPlainObject(value)) {
    throw layoutError(code, `${path} must be a plain object`);
  }
  for (const key of Object.keys(value)) {
    if (key === "__proto__" || key === "constructor" || key === "prototype") {
      throw layoutError(code, `${path} contains forbidden key ${key}`);
    }
    assertPlainJson(value[key], `${path}.${key}`, code);
  }
}

export function assertExactKeys(value, allowed, label, code = "INVALID_LAYOUT") {
  if (!isPlainObject(value)) {
    throw layoutError(code, `${label} must be a plain object`);
  }
  const allowedSet = new Set(allowed);
  for (const key of Object.keys(value)) {
    if (!allowedSet.has(key)) {
      throw layoutError(code, `${label} contains unsupported key ${key}`);
    }
  }
}

export function compareStrings(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function uniquePush(list, value) {
  if (!list.includes(value)) list.push(value);
  return list;
}
