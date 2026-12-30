'use client';

import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';

/**
 * Fixed PRF salt — MUST NEVER change once users exist, or returning users lose access.
 */
export const NOKLET_PRF_SALT_TEXT = 'noklet/ml-dsa-65/v1';
export const ML_DSA_65_PUBKEY_BYTES = 1952;
export const ML_DSA_65_SIG_BYTES = 3309;

const CREDENTIAL_ID_STORAGE_KEY = 'noklet.credentialId.v1';

export interface DerivedIdentity {
  publicKey: Uint8Array;
  publicKeyHex: string;
  fingerprint: string;
  credentialIdBase64Url: string;
  /** Ephemeral — callers MUST invoke `wipe()` in a `finally` block. */
  secretKey: Uint8Array;
  wipe: () => void;
}

export interface PrfDerivationResult {
  seedHex: string;
  seedLength: number;
  identity: DerivedIdentity;
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim().replace(/^0x/i, '');
  if (clean.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(clean)) {
    throw new Error('Invalid hex string.');
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function bufferToBase64Url(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function base64UrlToBytes(value: string): Uint8Array {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(value.length / 4) * 4, '=');
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function getSavedCredentialId(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(CREDENTIAL_ID_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function saveCredentialId(credentialIdBase64Url: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CREDENTIAL_ID_STORAGE_KEY, credentialIdBase64Url);
  } catch {
    // Non-fatal: user can still re-discover passkey via discoverable credentials.
  }
}

export function clearSavedCredentialId(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(CREDENTIAL_ID_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export async function sha256(bytes: Uint8Array): Promise<Uint8Array> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy);
  return new Uint8Array(digest);
}

export async function computeFingerprint(bytes: Uint8Array): Promise<string> {
  const digest = await sha256(bytes);
  const hex = bytesToHex(digest);
  return `${hex.slice(0, 6)}...${hex.slice(-6)}`;
}

function getPrfSaltBuffer(): ArrayBuffer {
  const encoded = new TextEncoder().encode(NOKLET_PRF_SALT_TEXT);
  const copy = new Uint8Array(encoded.byteLength);
  copy.set(encoded);
  return copy.buffer;
}

function randomChallenge(): ArrayBuffer {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return bytes.buffer;
}

/**
 * Resolves the WebAuthn Relying Party ID so passkeys created on `noklet.me`
 * work identically on `app.noklet.me` (and any `*.noklet.me` subdomain).
 */
export function resolveRpId(): string {
  const host = window.location.hostname.toLowerCase();
  if (host === 'noklet.me' || host.endsWith('.noklet.me')) {
    return 'noklet.me';
  }
  return host;
}

function assertWebAuthnAvailable(): void {
  if (typeof window === 'undefined' || !window.PublicKeyCredential || !navigator.credentials) {
    throw new Error('WebAuthn passkeys are not available in this browser.');
  }
}

function extractPrfBytes(credential: PublicKeyCredential): Uint8Array {
  const extResults = credential.getClientExtensionResults() as {
    prf?: { enabled?: boolean; results?: { first?: ArrayBuffer } };
  };
  const first = extResults?.prf?.results?.first;
  if (!first || first.byteLength !== 32) {
    throw new Error(
      'This device or browser did not return a 32-byte WebAuthn PRF output. Try a platform passkey on a PRF-capable browser (Chromium, Safari 18+, or Firefox Nightly/recent).',
    );
  }
  return new Uint8Array(first);
}

async function seedToIdentity(seed: Uint8Array, credentialIdBase64Url: string): Promise<DerivedIdentity> {
  if (seed.byteLength !== 32) {
    throw new Error(`Expected 32-byte PRF seed, received ${seed.byteLength} bytes.`);
  }

  const keys = ml_dsa65.keygen(seed);
  if (keys.publicKey.byteLength !== ML_DSA_65_PUBKEY_BYTES) {
    throw new Error(`Unexpected ML-DSA-65 public key length: ${keys.publicKey.byteLength}.`);
  }

  const fingerprint = await computeFingerprint(keys.publicKey);
  const publicKeyHex = bytesToHex(keys.publicKey);

  return {
    publicKey: keys.publicKey,
    publicKeyHex,
    fingerprint,
    credentialIdBase64Url,
    secretKey: keys.secretKey,
    wipe() {
      keys.secretKey.fill(0);
      seed.fill(0);
    },
  };
}

/**
 * Registers a brand-new passkey with the WebAuthn PRF extension evaluated in one ceremony
 * (with automatic fallback to a follow-up assertion if the authenticator only sets `prf.enabled`
 * during registration).
 */
export async function createPasskeyAndDeriveKey(displayName = 'noklet user'): Promise<PrfDerivationResult> {
  assertWebAuthnAvailable();

  const userId = new Uint8Array(16);
  crypto.getRandomValues(userId);
  const saltBuffer = getPrfSaltBuffer();

  const createOptions = {
    publicKey: {
      challenge: randomChallenge(),
      rp: {
        name: 'noklet',
        id: resolveRpId(),
      },
      user: {
        id: userId.buffer,
        name: displayName,
        displayName,
      },
      pubKeyCredParams: [
        { alg: -7, type: 'public-key' as const },   // ES256 (standard WebAuthn passkey)
        { alg: -257, type: 'public-key' as const }, // RS256 fallback for platform compat
      ],
      authenticatorSelection: {
        residentKey: 'required' as const,
        userVerification: 'required' as const,
      },
      timeout: 60_000,
      attestation: 'none' as const,
      extensions: {
        prf: {
          eval: {
            first: saltBuffer,
          },
        },
      } as AuthenticationExtensionsClientInputs,
    },
  };

  const created = (await navigator.credentials.create(createOptions)) as PublicKeyCredential | null;
  if (!created) {
    throw new Error('Passkey creation was cancelled.');
  }

  const credentialIdBase64Url = bufferToBase64Url(created.rawId);
  saveCredentialId(credentialIdBase64Url);

  const extResults = created.getClientExtensionResults() as {
    prf?: { enabled?: boolean; results?: { first?: ArrayBuffer } };
  };

  // Some authenticators evaluate PRF directly during create(); others only report `enabled: true`
  // and require a follow-up get() assertion to yield `results.first`.
  const direct = extResults?.prf?.results?.first;
  if (direct && direct.byteLength === 32) {
    const seed = new Uint8Array(direct);
    const seedHex = bytesToHex(seed);
    const identity = await seedToIdentity(seed, credentialIdBase64Url);
    return { seedHex, seedLength: 32, identity };
  }

  if (extResults?.prf?.enabled === false) {
    throw new Error('This authenticator reported that the WebAuthn PRF extension is not supported.');
  }

  return authenticatePasskeyAndDeriveKey(credentialIdBase64Url);
}

/**
 * Unlocks an existing passkey and re-derives the identical deterministic ML-DSA-65 keypair.
 */
export async function authenticatePasskeyAndDeriveKey(
  credentialIdHint?: string | null,
): Promise<PrfDerivationResult> {
  assertWebAuthnAvailable();

  const saltBuffer = getPrfSaltBuffer();
  const hint = credentialIdHint ?? getSavedCredentialId();

  const allowCredentials: PublicKeyCredentialDescriptor[] | undefined = hint
    ? [
        {
          id: base64UrlToBytes(hint).buffer as ArrayBuffer,
          type: 'public-key',
        },
      ]
    : undefined;

  const getOptions: CredentialRequestOptions = {
    publicKey: {
      challenge: randomChallenge(),
      rpId: resolveRpId(),
      allowCredentials,
      userVerification: 'required',
      timeout: 60_000,
      extensions: {
        prf: {
          eval: {
            first: saltBuffer,
          },
        },
      } as AuthenticationExtensionsClientInputs,
    },
  };

  const assertion = (await navigator.credentials.get(getOptions)) as PublicKeyCredential | null;
  if (!assertion) {
    throw new Error('Passkey verification was cancelled.');
  }

  const credentialIdBase64Url = bufferToBase64Url(assertion.rawId);
  saveCredentialId(credentialIdBase64Url);

  const seed = extractPrfBytes(assertion);
  const seedHex = bytesToHex(seed);
  const identity = await seedToIdentity(seed, credentialIdBase64Url);
  return { seedHex, seedLength: seed.byteLength, identity };
}

/**
 * Signs a 32-byte authorization payload using ML-DSA-65 (FIPS 204, empty context).
 */
export function signMlDsa65(payload32: Uint8Array, secretKey: Uint8Array): Uint8Array {
  if (payload32.byteLength !== 32) {
    throw new Error(`Expected 32-byte authorization payload, got ${payload32.byteLength} bytes.`);
  }
  const signature = ml_dsa65.sign(payload32, secretKey);
  if (signature.byteLength !== ML_DSA_65_SIG_BYTES) {
    throw new Error(`Unexpected ML-DSA-65 signature length: ${signature.byteLength}.`);
  }
  return signature;
}

export function verifyMlDsa65(
  signature: Uint8Array,
  payload32: Uint8Array,
  publicKey: Uint8Array,
): boolean {
  return ml_dsa65.verify(signature, payload32, publicKey);
}
