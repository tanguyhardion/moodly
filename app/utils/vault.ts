/**
 * End-to-end encryption for protected notes, done with WebCrypto in the browser.
 *
 * The master password is stretched with PBKDF2-SHA-256 (600k rounds, public per-install salt)
 * into a master key; every metric gets its own AES-256-GCM key from it with HKDF. A value's
 * place (`<date>|<metric id>`) is authenticated with it, so a ciphertext moved to another day
 * or metric fails to open. The server only ever stores the envelope.
 *
 * Envelope: `e2e:v1:<base64url(iv | ciphertext | tag)>`
 */

const PREFIX = 'e2e:v1:';
const PBKDF2_ROUNDS = 600_000;
const IV_BYTES = 12;
/** Plaintext is padded to a multiple of this, so the stored length only gives a rough size. */
const PAD_BLOCK_BYTES = 64;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function isSealed(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith(PREFIX);
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function generateSalt(): string {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(16)));
}

/** Stretches the password into a master key that can only derive further keys (never exported). */
export async function deriveMasterKey(password: string, salt: string): Promise<CryptoKey> {
  const passwordKey = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: fromBase64Url(salt), iterations: PBKDF2_ROUNDS },
    passwordKey,
    256,
  );
  return crypto.subtle.importKey('raw', bits, 'HKDF', false, ['deriveKey']);
}

export function deriveMetricKey(master: CryptoKey, metricId: string): Promise<CryptoKey> {
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: encoder.encode(`moodly/note/v1|${metricId}`) },
    master,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

function context(date: string, metricId: string): Uint8Array<ArrayBuffer> {
  return encoder.encode(`${PREFIX}${date}|${metricId}`);
}

export async function seal(key: CryptoKey, text: string, date: string, metricId: string): Promise<string> {
  // JSON ignores trailing whitespace, so space padding needs no length field
  const json = encoder.encode(JSON.stringify(text));
  const plaintext = new Uint8Array(Math.ceil((json.length + 1) / PAD_BLOCK_BYTES) * PAD_BLOCK_BYTES).fill(0x20);
  plaintext.set(json);

  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: context(date, metricId) }, key, plaintext),
  );
  const out = new Uint8Array(iv.length + ciphertext.length);
  out.set(iv);
  out.set(ciphertext, iv.length);
  return PREFIX + toBase64Url(out);
}

/** Throws when the key is wrong or the stored value was altered or moved. */
export async function open(key: CryptoKey, envelope: string, date: string, metricId: string): Promise<string> {
  const payload = fromBase64Url(envelope.slice(PREFIX.length));
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: payload.slice(0, IV_BYTES), additionalData: context(date, metricId) },
    key,
    payload.slice(IV_BYTES),
  );
  return JSON.parse(decoder.decode(plaintext)) as string;
}
