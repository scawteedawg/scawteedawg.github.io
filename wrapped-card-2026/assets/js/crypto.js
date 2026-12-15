// Encryption for the card. Works in browsers and in Node 18+ (globalThis.crypto).
//
// Scheme (v1):
//   master key  = 16 random bytes, base64url in the NFC URL fragment (#...)
//   aesKey      = HKDF-SHA256(master, salt="wrapped-card-v1", info="aes")  -> AES-GCM 256
//   ivKey       = HKDF-SHA256(master, salt="wrapped-card-v1", info="iv")   -> HMAC-SHA256
//   file bytes  = MAGIC(4) | IV(12) | AES-GCM ciphertext+tag
//   IV          = first 12 bytes of HMAC(ivKey, plaintext)
//
// The IV is derived from the plaintext, so re-exporting an unchanged photo gives a
// byte-identical file. That keeps git history from filling up with duplicate photos.

const subtle = globalThis.crypto.subtle;
const enc = new TextEncoder();
const MAGIC = enc.encode("WRP1");
const SALT = enc.encode("wrapped-card-v1");

export function b64urlEncode(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function b64urlDecode(str) {
  const s = str.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(s + "===".slice((s.length + 3) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function newMasterKey() {
  return b64urlEncode(globalThis.crypto.getRandomValues(new Uint8Array(16)));
}

export async function importKeys(masterB64) {
  const raw = b64urlDecode(masterB64);
  if (raw.length < 16) throw new Error("Key is too short");
  const base = await subtle.importKey("raw", raw, "HKDF", false, ["deriveKey"]);
  const hk = (info) => ({ name: "HKDF", hash: "SHA-256", salt: SALT, info: enc.encode(info) });
  const aes = await subtle.deriveKey(hk("aes"), base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  const iv = await subtle.deriveKey(hk("iv"), base, { name: "HMAC", hash: "SHA-256", length: 256 }, false, ["sign"]);
  return { aes, iv };
}

export async function encryptBytes(keys, plain) {
  const data = plain instanceof Uint8Array ? plain : new Uint8Array(plain);
  const mac = new Uint8Array(await subtle.sign("HMAC", keys.iv, data));
  const iv = mac.slice(0, 12);
  const ct = new Uint8Array(await subtle.encrypt({ name: "AES-GCM", iv }, keys.aes, data));
  const out = new Uint8Array(4 + 12 + ct.length);
  out.set(MAGIC, 0);
  out.set(iv, 4);
  out.set(ct, 16);
  return out;
}

export async function decryptBytes(keys, buf) {
  const data = new Uint8Array(buf);
  for (let i = 0; i < 4; i++) if (data[i] !== MAGIC[i]) throw new Error("Not a card file");
  const iv = data.slice(4, 16);
  return new Uint8Array(await subtle.decrypt({ name: "AES-GCM", iv }, keys.aes, data.slice(16)));
}

export async function encryptJSON(keys, obj) {
  return encryptBytes(keys, enc.encode(JSON.stringify(obj)));
}

export async function decryptJSON(keys, buf) {
  return JSON.parse(new TextDecoder().decode(await decryptBytes(keys, buf)));
}
