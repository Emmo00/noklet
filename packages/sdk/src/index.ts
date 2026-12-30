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
  /** Timeout in milliseconds before aborting an unanswered popup flow. Defaults to 180_000 (3 min). */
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

export interface NokletClient {
  connect(): Promise<NokletConnectResult>;
  signTransaction(params: NokletSignTransactionParams): Promise<NokletSignTransactionResult>;
  signChallenge(params: NokletSignChallengeParams): Promise<NokletSignChallengeResult>;
  /** Reads and clears a `#noklet_response=...` payload returned from same-tab redirect fallback. */
  consumeRedirectResult(): NokletRedirectResult | null;
}

type PopupAction = 'connect' | 'sign' | 'challenge';

interface PopupReadyMessage {
  type: 'NOKLET_READY';
}

interface PopupResponseMessage<T = unknown> {
  type: 'NOKLET_RESPONSE';
  requestId: string;
  ok: boolean;
  data?: T;
  error?: string;
}

const DEFAULT_POPUP_URL = 'https://noklet.me';
const DEFAULT_TIMEOUT_MS = 180_000;
const POPUP_WIDTH = 440;
const POPUP_HEIGHT = 680;

function randomRequestId(): string {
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

const REDIRECT_HASH_PREFIX = '#noklet_response=';

function openCenteredPopup(url: string, name: string): Window | null {
  const left = Math.max(0, Math.round((window.screenX ?? 0) + ((window.outerWidth ?? 1024) - POPUP_WIDTH) / 2));
  const top = Math.max(0, Math.round((window.screenY ?? 0) + ((window.outerHeight ?? 768) - POPUP_HEIGHT) / 2));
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
    if (typeof window.open === 'function') {
      return window.open(url, name, features);
    }
    if (typeof Window !== 'undefined' && typeof Window.prototype?.open === 'function') {
      return Window.prototype.open.call(window, url, name, features);
    }
    if (typeof globalThis.open === 'function') {
      return globalThis.open(url, name, features);
    }
  } catch {
    return null;
  }

  return null;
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
 * All passkey ceremonies and ML-DSA-65 signing run strictly inside the isolated
 * `noklet.me` popup origin. Calling apps receive only the `C...` account address
 * and transaction results — never any seed or secret key material.
 */
export function createNokletClient(options: NokletClientOptions = {}): NokletClient {
  const baseUrl = (options.popupUrl ?? DEFAULT_POPUP_URL).replace(/\/+$/, '');
  const expectedOrigin = new URL(baseUrl).origin;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  function runPopupRequest<T>(action: PopupAction, payload: unknown): Promise<T> {
    if (typeof window === 'undefined') {
      return Promise.reject(
        new NokletError('noklet SDK can only be invoked in a browser context.', 'NO_WINDOW'),
      );
    }

    const requestId = randomRequestId();
    const popupHref = `${baseUrl}/popup?mode=${encodeURIComponent(action)}&requestId=${encodeURIComponent(requestId)}`;
    const popup = openCenteredPopup(popupHref, `noklet_${action}`);

    if (!popup) {
      // Seamless same-tab redirect fallback when popups are blocked or `window.open` is disabled.
      const returnUrl = window.location.href.split('#')[0];
      const encodedReq = toBase64Url(JSON.stringify({ requestId, action, payload }));
      const redirectHref =
        `${baseUrl}/popup?mode=${encodeURIComponent(action)}` +
        `&requestId=${encodeURIComponent(requestId)}` +
        `&returnUrl=${encodeURIComponent(returnUrl)}` +
        `&req=${encodeURIComponent(encodedReq)}`;
      window.location.assign(redirectHref);
      return new Promise<T>(() => {
        // Navigation is in progress; result arrives on return via `consumeRedirectResult()`.
      });
    }

    return new Promise<T>((resolve, reject) => {
      let settled = false;
      let requestDispatched = false;

      const cleanup = () => {
        window.removeEventListener('message', handleMessage);
        window.clearInterval(closedPoll);
        window.clearTimeout(timeoutHandle);
      };

      const fail = (message: string, code: string) => {
        if (settled) return;
        settled = true;
        cleanup();
        try {
          if (!popup.closed) popup.close();
        } catch {
          // Ignore cross-origin close errors
        }
        reject(new NokletError(message, code));
      };

      const succeed = (data: T) => {
        if (settled) return;
        settled = true;
        cleanup();
        try {
          if (!popup.closed) popup.close();
        } catch {
          // Ignore cross-origin close errors
        }
        resolve(data);
      };

      const handleMessage = (event: MessageEvent) => {
        // Strict origin check — never trust messages from any other origin or window.
        if (event.origin !== expectedOrigin) return;
        if (event.source !== popup) return;

        const msg = event.data as Partial<PopupReadyMessage | PopupResponseMessage<T>> | null;
        if (!msg || typeof msg !== 'object') return;

        if (msg.type === 'NOKLET_READY' && !requestDispatched) {
          requestDispatched = true;
          popup.postMessage(
            {
              type: 'NOKLET_REQUEST',
              requestId,
              action,
              payload,
            },
            expectedOrigin,
          );
          return;
        }

        if (msg.type === 'NOKLET_RESPONSE' && msg.requestId === requestId) {
          const responseMsg = msg as PopupResponseMessage<T>;
          if (responseMsg.ok && responseMsg.data !== undefined) {
            succeed(responseMsg.data);
          } else {
            fail(responseMsg.error ?? 'Request was rejected in noklet.', 'USER_REJECTED');
          }
        }
      };

      const closedPoll = window.setInterval(() => {
        if (popup.closed) {
          fail('The noklet popup was closed before completing the request.', 'POPUP_CLOSED');
        }
      }, 300);

      const timeoutHandle = window.setTimeout(() => {
        fail('The noklet popup request timed out.', 'TIMEOUT');
      }, timeoutMs);

      window.addEventListener('message', handleMessage);
    });
  }

  return {
    connect() {
      return runPopupRequest<NokletConnectResult>('connect', {
        appOrigin: typeof window !== 'undefined' ? window.location.origin : '',
      });
    },

    signTransaction(params: NokletSignTransactionParams) {
      if (!params.summary?.title) {
        return Promise.reject(
          new NokletError('signTransaction requires a human-readable summary.title.', 'INVALID_PARAMS'),
        );
      }
      return runPopupRequest<NokletSignTransactionResult>('sign', {
        appOrigin: typeof window !== 'undefined' ? window.location.origin : '',
        xdr: params.xdr ?? null,
        payloadHex: params.payloadHex ?? null,
        transfer: params.transfer ?? null,
        summary: params.summary,
      });
    },

    signChallenge(params: NokletSignChallengeParams) {
      if (!params.domain || !params.nonce || !params.message || !params.payloadHex) {
        return Promise.reject(
          new NokletError(
            'signChallenge requires domain, nonce, message, and payloadHex.',
            'INVALID_PARAMS',
          ),
        );
      }
      return runPopupRequest<NokletSignChallengeResult>('challenge', {
        appOrigin: typeof window !== 'undefined' ? window.location.origin : '',
        domain: params.domain,
        nonce: params.nonce,
        message: params.message,
        payloadHex: params.payloadHex,
      });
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
  };
}
