import {
  decryptJson,
  deriveSharedAesKey,
  encryptJson,
  exportPublicKeyHex,
  generateEcdhKeyPair,
  importPublicKeyHex,
  type EncryptedPayload,
} from './cipher.js';
import { showPopupRetryDialog } from './retry-dialog.js';

export type NokletNetwork = 'testnet';

export interface NokletConnectResult {
  address: string;
  publicKeyHex: string;
  fingerprint: string;
  deployed: boolean;
  network: NokletNetwork;
}

export interface NokletTransactionSummary {
  title: string;
  detail: string;
  amount?: string;
  asset?: string;
  recipient?: string;
}

export interface NokletTransferIntent {
  from: string;
  to: string;
  amount: string;
  asset: 'XLM' | 'USDC' | 'EURC';
}

export interface NokletSignTransactionParams {
  /** Base64-encoded unsigned Soroban transaction or authorization entry XDR. */
  xdr?: string;
  /** Optional 32-byte hex authorization payload (used for direct auth demos when XDR is omitted). */
  payloadHex?: string;
  /** Optional Soroban SAC transfer intent prepared & relayed end-to-end by noklet.me. */
  transfer?: NokletTransferIntent;
  /** Human-readable description displayed in the noklet.me approval popup. */
  summary: NokletTransactionSummary;
}

export interface NokletSignTransactionResult {
  txHash: string;
  ledger?: number;
  status: string;
  signatureLength: number;
  signatureFingerprint: string;
  payloadHex: string;
  explorerUrl?: string;
}

export interface NokletClientOptions {
  /** Base URL of the noklet wallet origin. Defaults to https://noklet.me */
  popupUrl?: string;
  /** Timeout in milliseconds before aborting an unanswered popup request. Defaults to 180_000 (3 min). */
  timeoutMs?: number;
}

export interface NokletSignChallengeParams {
  domain: string;
  nonce: string;
  message: string;
  /** 32-byte SHA-256 hex digest of `message` signed with ML-DSA-65. */
  payloadHex: string;
}

export interface NokletSignChallengeResult {
  address: string;
  publicKeyHex: string;
  fingerprint: string;
  signatureHex: string;
  payloadHex: string;
  domain: string;
  nonce: string;
  message: string;
}

export interface NokletRedirectResult {
  action: 'connect' | 'sign' | 'challenge';
  ok: boolean;
  data?: NokletConnectResult | NokletSignTransactionResult | NokletSignChallengeResult;
  error?: string;
}

export type ParamsOrLoader<T> = T | (() => Promise<T>);

export interface NokletClient {
  connect(): Promise<NokletConnectResult>;
  /** Accepts params directly or a lazy async loader so the popup opens synchronously on click. */
  signTransaction(
    params: ParamsOrLoader<NokletSignTransactionParams>,
  ): Promise<NokletSignTransactionResult>;
  /** Accepts params directly or a lazy async loader so the popup opens synchronously on click. */
  signChallenge(
    params: ParamsOrLoader<NokletSignChallengeParams>,
  ): Promise<NokletSignChallengeResult>;
  /** Reads and clears a `#noklet_response=...` payload returned from same-tab redirect fallback. */
  consumeRedirectResult(): NokletRedirectResult | null;
  /** Manually closes the popup and rejects any pending requests. */
  disconnect(): void;
}

type PopupAction = 'connect' | 'sign' | 'challenge';

interface ControlMessage {
  type: 'NOKLET_LOADED' | 'NOKLET_UNLOAD';
}

interface HandshakeAckMessage {
  type: 'NOKLET_HANDSHAKE_ACK';
  requestId: string;
  senderPubHex: string;
}

interface EncryptedResponseMessage {
  type: 'NOKLET_RESPONSE';
  requestId: string;
  encrypted: EncryptedPayload;
}

interface DecryptedResponse<T = unknown> {
  ok: boolean;
  data?: T;
  error?: string;
}

interface PendingEntry {
  resolve: (value: unknown) => void;
  reject: (reason: unknown) => void;
  timer: number;
}

const DEFAULT_POPUP_URL = 'https://noklet.me';
const DEFAULT_TIMEOUT_MS = 180_000;
const POPUP_WIDTH = 440;
const POPUP_HEIGHT = 680;
const CLOSED_POLL_MS = 300;
const REDIRECT_HASH_PREFIX = '#noklet_response=';

function randomId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function toBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(b64u: string): string {
  const padded = b64u.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(b64u.length / 4) * 4, '=');
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

function resolveWindowOpen(): ((url?: string | URL, target?: string, features?: string) => Window | null) | null {
  if (typeof window === 'undefined') return null;
  if (typeof window.open === 'function') {
    return window.open.bind(window);
  }
  if (typeof Window !== 'undefined' && typeof Window.prototype?.open === 'function') {
    return Window.prototype.open.bind(window);
  }
  if (typeof globalThis.open === 'function') {
    return globalThis.open.bind(globalThis);
  }
  return null;
}

function openCenteredPopupWith(
  openFn: (url?: string | URL, target?: string, features?: string) => Window | null,
  url: string,
  name: string,
): Window | null {
  const left = Math.max(
    0,
    Math.round((window.screenX ?? 0) + ((window.outerWidth ?? 1024) - POPUP_WIDTH) / 2),
  );
  const top = Math.max(
    0,
    Math.round((window.screenY ?? 0) + ((window.outerHeight ?? 768) - POPUP_HEIGHT) / 2),
  );
  const features = [
    `width=${POPUP_WIDTH}`,
    `height=${POPUP_HEIGHT}`,
    `left=${left}`,
    `top=${top}`,
    'menubar=no',
    'toolbar=no',
    'location=yes',
    'status=no',
    'resizable=yes',
    'scrollbars=yes',
  ].join(',');

  try {
    return openFn(url, name, features);
  } catch {
    return null;
  }
}

export class NokletError extends Error {
  constructor(message: string, public readonly code: string) {
    super(message);
    this.name = 'NokletError';
  }
}

/**
 * Creates a noklet wallet client for integrating "Sign in with noklet" into any web app.
 *
 * Uses strict `event.origin` + `event.source` validation, popup reuse & focus,
 * ECDH P-256 + AES-256-GCM end-to-end encryption (pure Web Crypto), `NOKLET_UNLOAD`
 * handling, `popup.closed` polling, and per-request timeouts.
 *
 * Note: Integrating apps must NOT serve pages with `Cross-Origin-Opener-Policy: same-origin`
 * (use `same-origin-allow-popups`) so the browser preserves the `window.opener` link.
 */
export function createNokletClient(options: NokletClientOptions = {}): NokletClient {
  const baseUrl = (options.popupUrl ?? DEFAULT_POPUP_URL).replace(/\/+$/, '');
  const expectedOrigin = new URL(baseUrl).origin;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  let popup: Window | null = null;
  let popupLoaded = false;
  let loadedWaiters: Array<{ resolve: () => void; reject: (err: unknown) => void }> = [];
  let closedPoll: number | null = null;
  let listenerAttached = false;
  let closeRetryDialog: (() => void) | null = null;

  let handshakePromise: Promise<CryptoKey> | null = null;
  let sharedKey: CryptoKey | null = null;
  let handshakePending: {
    id: string;
    keyPair: CryptoKeyPair;
    resolve: (key: CryptoKey) => void;
    reject: (err: unknown) => void;
    timer: number;
  } | null = null;

  const pending = new Map<string, PendingEntry>();

  function buildPopupUrl(): string {
    const appOrigin = window.location.origin;
    return `${baseUrl}/popup?origin=${encodeURIComponent(appOrigin)}`;
  }

  function redirectFallback<T>(action: PopupAction, payload: unknown): Promise<T> {
    const requestId = randomId();
    const returnUrl = window.location.href.split('#')[0];
    const encodedReq = toBase64Url(JSON.stringify({ requestId, action, payload }));
    const redirectHref =
      `${baseUrl}/popup?origin=${encodeURIComponent(window.location.origin)}` +
      `&mode=${encodeURIComponent(action)}` +
      `&requestId=${encodeURIComponent(requestId)}` +
      `&returnUrl=${encodeURIComponent(returnUrl)}` +
      `&req=${encodeURIComponent(encodedReq)}`;
    window.location.assign(redirectHref);
    return new Promise<T>(() => {
      // Navigation in progress; result returns via `#noklet_response=...`.
    });
  }

  function rejectAllAndReset(message: string, code: string, closeWindow = false) {
    if (closeRetryDialog) {
      closeRetryDialog();
      closeRetryDialog = null;
    }

    if (closedPoll !== null) {
      window.clearInterval(closedPoll);
      closedPoll = null;
    }

    if (listenerAttached) {
      window.removeEventListener('message', handleMessage);
      listenerAttached = false;
    }

    const err = new NokletError(message, code);

    const waiters = loadedWaiters;
    loadedWaiters = [];
    for (const w of waiters) {
      w.reject(err);
    }

    if (handshakePending) {
      window.clearTimeout(handshakePending.timer);
      const hp = handshakePending;
      handshakePending = null;
      hp.reject(err);
    }

    for (const [id, entry] of pending.entries()) {
      window.clearTimeout(entry.timer);
      pending.delete(id);
      entry.reject(err);
    }

    if (closeWindow && popup && !popup.closed) {
      try {
        popup.close();
      } catch {
        // Ignore cross-origin close errors
      }
    }

    popup = null;
    popupLoaded = false;
    sharedKey = null;
    handshakePromise = null;
  }

  function handleMessage(event: MessageEvent) {
    // Strict checks on BOTH origin and window source on every message.
    if (event.origin !== expectedOrigin) return;
    if (!popup || event.source !== popup) return;

    const msg = event.data as
      | ControlMessage
      | HandshakeAckMessage
      | EncryptedResponseMessage
      | null;
    if (!msg || typeof msg !== 'object' || !('type' in msg)) return;

    if (msg.type === 'NOKLET_LOADED') {
      popupLoaded = true;
      const waiters = loadedWaiters;
      loadedWaiters = [];
      for (const w of waiters) {
        w.resolve();
      }
      return;
    }

    if (msg.type === 'NOKLET_UNLOAD') {
      rejectAllAndReset('The noklet popup was closed.', 'POPUP_CLOSED', false);
      return;
    }

    if (
      msg.type === 'NOKLET_HANDSHAKE_ACK' &&
      handshakePending &&
      msg.requestId === handshakePending.id
    ) {
      const hp = handshakePending;
      window.clearTimeout(hp.timer);
      handshakePending = null;

      importPublicKeyHex(msg.senderPubHex)
        .then((peerKey) => deriveSharedAesKey(hp.keyPair.privateKey, peerKey))
        .then((aesKey) => {
          sharedKey = aesKey;
          hp.resolve(aesKey);
        })
        .catch((err) => {
          handshakePromise = null;
          hp.reject(
            new NokletError(
              err instanceof Error ? err.message : 'Failed to complete ECDH handshake.',
              'HANDSHAKE_FAILED',
            ),
          );
        });
      return;
    }

    if (msg.type === 'NOKLET_RESPONSE') {
      const entry = pending.get(msg.requestId);
      if (!entry) return;
      pending.delete(msg.requestId);
      window.clearTimeout(entry.timer);

      if (!sharedKey) {
        entry.reject(new NokletError('Missing encrypted session key.', 'NO_SESSION_KEY'));
        return;
      }

      decryptJson<DecryptedResponse>(sharedKey, msg.encrypted)
        .then((res) => {
          if (res.ok && res.data !== undefined) {
            entry.resolve(res.data);
          } else {
            entry.reject(
              new NokletError(res.error ?? 'Request was rejected in noklet.', 'USER_REJECTED'),
            );
          }
        })
        .catch((err) => {
          entry.reject(
            new NokletError(
              err instanceof Error ? err.message : 'Failed to decrypt popup response.',
              'DECRYPT_FAILED',
            ),
          );
        });
    }
  }

  function attachWindowWatchers(win: Window) {
    popup = win;
    popupLoaded = false;
    sharedKey = null;
    handshakePromise = null;

    if (!listenerAttached) {
      window.addEventListener('message', handleMessage);
      listenerAttached = true;
    }

    if (closedPoll !== null) {
      window.clearInterval(closedPoll);
    }
    closedPoll = window.setInterval(() => {
      if (!popup || popup.closed) {
        rejectAllAndReset(
          'The noklet popup was closed before completing the request.',
          'POPUP_CLOSED',
          false,
        );
      }
    }, CLOSED_POLL_MS);
  }

  /**
   * Synchronously opens (or focuses/reuses) the noklet popup directly inside a click handler.
   * If `window.open` exists but is blocked by the browser, renders an in-page retry dialog.
   */
  function ensurePopupSync(): Promise<'popup' | 'redirect'> {
    if (typeof window === 'undefined') {
      return Promise.reject(
        new NokletError('noklet SDK can only be invoked in a browser context.', 'NO_WINDOW'),
      );
    }

    // Pattern 5: reuse and focus an already-open popup.
    if (popup && !popup.closed) {
      try {
        popup.focus();
      } catch {
        // Ignore focus errors
      }
      return Promise.resolve('popup');
    }

    const openFn = resolveWindowOpen();
    if (!openFn) {
      // Only fall back to redirect when window.open itself is removed/disabled.
      return Promise.resolve('redirect');
    }

    const popupUrl = buildPopupUrl();
    const popupName = `noklet_wallet_${randomId().slice(0, 8)}`;
    const opened = openCenteredPopupWith(openFn, popupUrl, popupName);

    if (opened) {
      attachWindowWatchers(opened);
      return Promise.resolve('popup');
    }

    // Pattern 1: popup blocked — present an in-page Continue button for a fresh user gesture.
    return new Promise<'popup' | 'redirect'>((resolve, reject) => {
      closeRetryDialog = showPopupRetryDialog({
        onRetry: () => openCenteredPopupWith(openFn, popupUrl, popupName),
        onOpened: (win) => {
          closeRetryDialog = null;
          attachWindowWatchers(win);
          resolve('popup');
        },
        onCancel: () => {
          closeRetryDialog = null;
          reject(new NokletError('Popup window was cancelled.', 'POPUP_BLOCKED'));
        },
      });
    });
  }

  function waitForLoaded(): Promise<void> {
    if (popupLoaded) return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        const idx = loadedWaiters.indexOf(waiter);
        if (idx >= 0) loadedWaiters.splice(idx, 1);
        reject(new NokletError('Timed out waiting for noklet popup to load.', 'LOAD_TIMEOUT'));
      }, 30_000);

      const waiter = {
        resolve: () => {
          window.clearTimeout(timer);
          resolve();
        },
        reject: (err: unknown) => {
          window.clearTimeout(timer);
          reject(err);
        },
      };
      loadedWaiters.push(waiter);
    });
  }

  function ensureEncryptedChannel(): Promise<CryptoKey> {
    if (sharedKey) return Promise.resolve(sharedKey);
    if (handshakePromise) return handshakePromise;

    handshakePromise = (async () => {
      await waitForLoaded();
      if (!popup || popup.closed) {
        throw new NokletError('Popup closed before handshake completed.', 'POPUP_CLOSED');
      }

      const keyPair = await generateEcdhKeyPair();
      const senderPubHex = await exportPublicKeyHex(keyPair.publicKey);
      const id = randomId();

      return await new Promise<CryptoKey>((resolve, reject) => {
        const timer = window.setTimeout(() => {
          if (handshakePending?.id === id) {
            handshakePending = null;
          }
          handshakePromise = null;
          reject(new NokletError('Timed out completing encrypted popup handshake.', 'HANDSHAKE_TIMEOUT'));
        }, 30_000);

        handshakePending = { id, keyPair, resolve, reject, timer };
        popup!.postMessage(
          {
            type: 'NOKLET_HANDSHAKE',
            id,
            senderPubHex,
          },
          expectedOrigin,
        );
      });
    })();

    return handshakePromise;
  }

  async function sendEncryptedRequest<T>(action: PopupAction, payload: unknown): Promise<T> {
    const aesKey = await ensureEncryptedChannel();
    if (!popup || popup.closed) {
      throw new NokletError('The noklet popup is not open.', 'POPUP_CLOSED');
    }

    const requestId = randomId();
    const encrypted = await encryptJson(aesKey, { action, payload });

    return new Promise<T>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        if (pending.has(requestId)) {
          pending.delete(requestId);
          reject(new NokletError('The noklet popup request timed out.', 'TIMEOUT'));
        }
      }, timeoutMs);

      pending.set(requestId, {
        resolve: resolve as (v: unknown) => void,
        reject,
        timer,
      });

      try {
        popup!.focus();
      } catch {
        // Ignore focus errors
      }

      popup!.postMessage(
        {
          type: 'NOKLET_REQUEST',
          id: requestId,
          encrypted,
        },
        expectedOrigin,
      );
    });
  }

  async function runFlow<TParams, TResult>(
    action: PopupAction,
    paramsOrLoader: ParamsOrLoader<TParams>,
    toPayload: (params: TParams) => unknown,
  ): Promise<TResult> {
    // Pattern 1: open popup synchronously from the user's click BEFORE running any async loader!
    const modePromise = ensurePopupSync();

    let resolvedParams: TParams;
    try {
      resolvedParams =
        typeof paramsOrLoader === 'function'
          ? await (paramsOrLoader as () => Promise<TParams>)()
          : paramsOrLoader;
    } catch (err) {
      if (pending.size === 0) {
        rejectAllAndReset('Request preparation failed.', 'PREPARE_FAILED', true);
      }
      throw err;
    }

    const mode = await modePromise;
    const payload = toPayload(resolvedParams);

    if (mode === 'redirect') {
      return redirectFallback<TResult>(action, payload);
    }

    return sendEncryptedRequest<TResult>(action, payload);
  }

  return {
    connect() {
      return runFlow<Record<string, never>, NokletConnectResult>(
        'connect',
        {},
        () => ({ appOrigin: typeof window !== 'undefined' ? window.location.origin : '' }),
      );
    },

    signTransaction(paramsOrLoader: ParamsOrLoader<NokletSignTransactionParams>) {
      return runFlow<NokletSignTransactionParams, NokletSignTransactionResult>(
        'sign',
        paramsOrLoader,
        (params) => {
          if (!params.summary?.title) {
            throw new NokletError(
              'signTransaction requires a human-readable summary.title.',
              'INVALID_PARAMS',
            );
          }
          return {
            appOrigin: typeof window !== 'undefined' ? window.location.origin : '',
            xdr: params.xdr ?? null,
            payloadHex: params.payloadHex ?? null,
            transfer: params.transfer ?? null,
            summary: params.summary,
          };
        },
      );
    },

    signChallenge(paramsOrLoader: ParamsOrLoader<NokletSignChallengeParams>) {
      return runFlow<NokletSignChallengeParams, NokletSignChallengeResult>(
        'challenge',
        paramsOrLoader,
        (params) => {
          if (!params.domain || !params.nonce || !params.message || !params.payloadHex) {
            throw new NokletError(
              'signChallenge requires domain, nonce, message, and payloadHex.',
              'INVALID_PARAMS',
            );
          }
          return {
            appOrigin: typeof window !== 'undefined' ? window.location.origin : '',
            domain: params.domain,
            nonce: params.nonce,
            message: params.message,
            payloadHex: params.payloadHex,
          };
        },
      );
    },

    consumeRedirectResult(): NokletRedirectResult | null {
      if (typeof window === 'undefined') return null;
      const hash = window.location.hash;
      if (!hash || !hash.startsWith(REDIRECT_HASH_PREFIX)) return null;

      try {
        const raw = hash.slice(REDIRECT_HASH_PREFIX.length);
        const parsed = JSON.parse(fromBase64Url(raw)) as NokletRedirectResult;
        window.history.replaceState(
          null,
          '',
          `${window.location.pathname}${window.location.search}`,
        );
        if (
          !parsed ||
          (parsed.action !== 'connect' &&
            parsed.action !== 'sign' &&
            parsed.action !== 'challenge')
        ) {
          return null;
        }
        return parsed;
      } catch {
        window.history.replaceState(
          null,
          '',
          `${window.location.pathname}${window.location.search}`,
        );
        return null;
      }
    },

    disconnect() {
      rejectAllAndReset('Disconnected by app.', 'DISCONNECTED', true);
    },
  };
}
