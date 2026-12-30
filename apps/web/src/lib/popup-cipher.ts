export interface EncryptedPayload {
  /** Base64url-encoded 12-byte random IV (unique per message). */
  iv: string;
  /** Base64url-encoded AES-256-GCM ciphertext (includes authentication tag). */
  cipherText: string;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToArrayBuffer(hex: string): ArrayBuffer {
  const clean = hex.trim().replace(/^0x/i, '');
  if (clean.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(clean)) {
    throw new Error('Invalid hex public key.');
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out.buffer;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToArrayBuffer(b64u: string): ArrayBuffer {
  const padded = b64u.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(b64u.length / 4) * 4, '=');
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

export async function generateEcdhKeyPair(): Promise<CryptoKeyPair> {
  return crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    ['deriveKey'],
  );
}

export async function exportPublicKeyHex(publicKey: CryptoKey): Promise<string> {
  const raw = await crypto.subtle.exportKey('raw', publicKey);
  return bytesToHex(new Uint8Array(raw));
}

export async function importPublicKeyHex(hex: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    hexToArrayBuffer(hex),
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  );
}

export async function deriveSharedAesKey(
  ownPrivateKey: CryptoKey,
  peerPublicKey: CryptoKey,
): Promise<CryptoKey> {
  return crypto.subtle.deriveKey(
    { name: 'ECDH', public: peerPublicKey },
    ownPrivateKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encryptJson(
  aesKey: CryptoKey,
  value: unknown,
): Promise<EncryptedPayload> {
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const encoded = new TextEncoder().encode(JSON.stringify(value));
  const plainBuf = encoded.buffer.slice(encoded.byteOffset, encoded.byteOffset + encoded.byteLength) as ArrayBuffer;
  const ivBuf = iv.buffer.slice(iv.byteOffset, iv.byteOffset + iv.byteLength) as ArrayBuffer;

  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: ivBuf },
    aesKey,
    plainBuf,
  );

  return {
    iv: bytesToBase64Url(iv),
    cipherText: bytesToBase64Url(new Uint8Array(encrypted)),
  };
}

export async function decryptJson<T>(
  aesKey: CryptoKey,
  payload: EncryptedPayload,
): Promise<T> {
  if (!payload?.iv || !payload?.cipherText) {
    throw new Error('Malformed encrypted message payload.');
  }
  const ivBuf = base64UrlToArrayBuffer(payload.iv);
  const cipherBuf = base64UrlToArrayBuffer(payload.cipherText);

  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: ivBuf },
    aesKey,
    cipherBuf,
  );

  const text = new TextDecoder().decode(decrypted);
  return JSON.parse(text) as T;
}
