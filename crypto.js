// AES-GCM with a 16-byte key. A random 12-byte nonce is stored in front of the data.
// Runs unchanged in the browser and in Node.
const subtle = globalThis.crypto.subtle;

export const toKeyText = (bytes) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export function fromKeyText(text) {
  if (!/^[A-Za-z0-9_-]{22}$/.test(text || '')) return null;
  const raw = atob(text.replace(/-/g, '+').replace(/_/g, '/') + '==');
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

const load = (key, use) => subtle.importKey('raw', key, 'AES-GCM', false, [use]);

export async function encrypt(bytes, key) {
  const nonce = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const body = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv: nonce }, await load(key, 'encrypt'), bytes));
  const out = new Uint8Array(12 + body.length);
  out.set(nonce);
  out.set(body, 12);
  return out;
}

export async function decrypt(bytes, key) {
  return new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, await load(key, 'decrypt'), bytes.slice(12)));
}
