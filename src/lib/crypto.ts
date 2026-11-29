/**
 * Backup terenkripsi: AES-GCM 256-bit, kunci diturunkan dari kata sandi backup
 * dengan PBKDF2-SHA256 (310.000 iterasi). Enkripsi/dekripsi terjadi di perangkat;
 * kata sandi tidak pernah dikirim ke server.
 */
const ITERATIONS = 310_000;
const enc = new TextEncoder();
const dec = new TextDecoder();

export interface EncryptedBackup {
  format: 'duitkita-backup';
  v: 1;
  cipher: 'AES-GCM-256';
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  salt: string;
  iv: string;
  data: string;
  created_at: string;
  room_name: string;
}

const b64 = (buf: ArrayBuffer | Uint8Array) => {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function deriveKey(password: string, salt: Uint8Array, iterations: number) {
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encryptBackup(payload: unknown, password: string, roomName: string): Promise<EncryptedBackup> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt, ITERATIONS);
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(payload)));
  return {
    format: 'duitkita-backup', v: 1, cipher: 'AES-GCM-256', kdf: 'PBKDF2-SHA256', iterations: ITERATIONS,
    salt: b64(salt), iv: b64(iv), data: b64(data), created_at: new Date().toISOString(), room_name: roomName,
  };
}

export async function decryptBackup(file: EncryptedBackup, password: string): Promise<unknown> {
  if (file?.format !== 'duitkita-backup') throw new Error('INVALID_BACKUP');
  const key = await deriveKey(password, unb64(file.salt), file.iterations);
  try {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(file.iv) as BufferSource }, key, unb64(file.data) as BufferSource);
    return JSON.parse(dec.decode(plain));
  } catch {
    throw new Error('WRONG_PASSWORD');
  }
}
