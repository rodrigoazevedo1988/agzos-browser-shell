"use strict";

// Wire format shared with Android. This module has no persistence or network access.
const { randomBytes, hkdfSync, createCipheriv, createDecipheriv } = require("node:crypto");
const { TextDecoder } = require("node:util");
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const SALT = Buffer.from("agzos-sync-v1");
const INFO = Buffer.from("vault-key");

function codeBytes(code) {
  if (!Buffer.isBuffer(code) && !(code instanceof Uint8Array))
    throw new TypeError("Invalid sync code");
  if (code.length !== 16) throw new TypeError("Invalid sync code");
  return Buffer.from(code);
}
function encodeCode(code) {
  let acc = 0,
    bits = 0,
    out = "";
  for (const byte of codeBytes(code)) {
    acc = (acc << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += ALPHABET[(acc >> bits) & 31];
    }
    acc &= (1 << bits) - 1;
  }
  if (bits) out += ALPHABET[(acc << (5 - bits)) & 31];
  return out;
}
function formatCode(code) {
  return encodeCode(code)
    .match(/.{1,4}/g)
    .join("-");
}
function parseCode(input) {
  if (typeof input !== "string") return null;
  const text = input.toUpperCase().replace(/[-\s]/gu, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  if (text.length !== 26) return null;
  let acc = 0,
    bits = 0;
  const out = [];
  for (const ch of text) {
    const value = ALPHABET.indexOf(ch);
    if (value < 0) return null;
    acc = (acc << 5) | value;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((acc >> bits) & 255);
      acc &= (1 << bits) - 1;
    }
  }
  return bits === 2 && acc === 0 && out.length === 16 ? Buffer.from(out) : null;
}
function generateCode() {
  return randomBytes(16);
}
function deriveKey(code) {
  return Buffer.from(hkdfSync("sha256", codeBytes(code), SALT, INFO, 32));
}
function encrypt(code, email, plaintext, nonce = randomBytes(12)) {
  if (
    typeof email !== "string" ||
    typeof plaintext !== "string" ||
    !(nonce instanceof Uint8Array) ||
    nonce.length !== 12
  )
    throw new TypeError("Invalid vault input");
  const cipher = createCipheriv("aes-256-gcm", deriveKey(code), nonce);
  cipher.setAAD(Buffer.from("agzos-vault-v1\n" + email, "utf8"));
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
  return JSON.stringify({
    v: 1,
    n: Buffer.from(nonce).toString("base64"),
    c: ciphertext.toString("base64"),
  });
}
function strictBase64(value) {
  if (
    typeof value !== "string" ||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)
  )
    return null;
  const decoded = Buffer.from(value, "base64");
  return decoded.toString("base64") === value ? decoded : null;
}
function decrypt(code, email, envelope) {
  try {
    if (typeof email !== "string" || typeof envelope !== "string") return null;
    const obj = JSON.parse(envelope);
    if (!obj || typeof obj !== "object" || Array.isArray(obj) || obj.v !== 1) return null;
    const nonce = strictBase64(obj.n),
      ciphertext = strictBase64(obj.c);
    if (!nonce || nonce.length !== 12 || !ciphertext || ciphertext.length < 16) return null;
    const decipher = createDecipheriv("aes-256-gcm", deriveKey(code), nonce);
    decipher.setAAD(Buffer.from("agzos-vault-v1\n" + email, "utf8"));
    decipher.setAuthTag(ciphertext.subarray(-16));
    const bytes = Buffer.concat([decipher.update(ciphertext.subarray(0, -16)), decipher.final()]);
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}
function validNumber(n) {
  return Number.isSafeInteger(n) && n >= 0;
}
function isObject(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}
function validateContent(value) {
  if (
    !isObject(value) ||
    value.schema !== 1 ||
    !validNumber(value.counter) ||
    !isObject(value.entries)
  )
    throw new TypeError("Invalid vault content");
  const entries = Object.create(null);
  for (const [name, e] of Object.entries(value.entries)) {
    if (
      !isObject(e) ||
      !(typeof e.v === "string" || e.v === null) ||
      !validNumber(e.t) ||
      typeof e.d !== "string"
    )
      throw new TypeError("Invalid vault entry");
    entries[name] = { v: e.v, t: e.t, d: e.d };
  }
  return { schema: 1, counter: value.counter, entries };
}
function parseContent(text) {
  try {
    if (typeof text !== "string") return null;
    return validateContent(JSON.parse(text));
  } catch {
    return null;
  }
}
function serializeContent(content) {
  return JSON.stringify(validateContent(content));
}
function compareText(a, b) {
  return Buffer.compare(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
}
function compareEntry(a, b) {
  if (a.t !== b.t) return a.t > b.t ? 1 : -1;
  const device = compareText(a.d, b.d);
  if (device) return device;
  if (a.v === null) return b.v === null ? 0 : -1;
  return b.v === null ? 1 : compareText(a.v, b.v);
}
function mergeEntries(a, b) {
  const out = Object.assign(Object.create(null), a);
  for (const [name, entry] of Object.entries(b))
    if (!Object.hasOwn(out, name) || compareEntry(entry, out[name]) > 0) out[name] = entry;
  return out;
}
function mergeForWrite(a, b) {
  a = validateContent(a);
  b = validateContent(b);
  const counter = Math.max(a.counter, b.counter) + 1;
  if (!Number.isSafeInteger(counter)) throw new RangeError("Vault counter overflow");
  return { schema: 1, counter, entries: mergeEntries(a.entries, b.entries) };
}
function checkRollback(seen, content) {
  if (!validNumber(seen)) throw new TypeError("Invalid seen counter");
  const incoming = validateContent(content).counter;
  if (incoming < seen) {
    const error = new Error("Vault counter rollback");
    error.code = "rollback";
    throw error;
  }
}
// `current` must contain only names this client understands; unknown entries are retained.
function reconcileLocal(
  metadata,
  current,
  { joining = false, now = Date.now(), deviceId, isKnown = () => true } = {},
) {
  if (
    !isObject(metadata) ||
    !isObject(current) ||
    !validNumber(now) ||
    typeof deviceId !== "string"
  )
    throw new TypeError("Invalid local input");
  const result = Object.assign(Object.create(null), metadata);
  for (const name of Object.keys(current)) {
    if (!isKnown(name)) continue;
    const value = current[name];
    if (value !== null && typeof value !== "string") throw new TypeError("Invalid local value");
    const previous = Object.hasOwn(metadata, name) ? metadata[name] : undefined;
    if ((previous?.v ?? null) === value) continue;
    result[name] = { v: value, t: joining && !previous ? 0 : now, d: deviceId };
  }
  return result;
}
module.exports = {
  generateCode,
  encodeCode,
  formatCode,
  parseCode,
  deriveKey,
  encrypt,
  decrypt,
  parseContent,
  serializeContent,
  compareEntry,
  mergeEntries,
  mergeForWrite,
  checkRollback,
  reconcileLocal,
};
