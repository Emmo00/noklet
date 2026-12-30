'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { BrandMark, LineIcon } from '@/components/BrandMark';
import {
  authenticatePasskeyAndDeriveKey,
  bytesToHex,
  computeFingerprint,
  createPasskeyAndDeriveKey,
  getSavedCredentialId,
  hexToBytes,
  signMlDsa65,
} from '@/lib/passkey-prf';
import {
  decryptJson,
  deriveSharedAesKey,
  encryptJson,
  exportPublicKeyHex,
  generateEcdhKeyPair,
  importPublicKeyHex,
  type EncryptedPayload,
} from '@/lib/popup-cipher';
import { buildDemoAuthPayload, deriveDeterministicAddress, normalizePayloadHex } from '@/lib/stellar';

type PopupAction = 'connect' | 'sign' | 'challenge';

interface RequestPayload {
  appOrigin?: string;
  xdr?: string | null;
  payloadHex?: string | null;
  domain?: string;
  nonce?: string;
  message?: string;
  transfer?: {
    from: string;
    to: string;
    amount: string;
    asset: 'XLM' | 'USDC' | 'EURC';
  } | null;
  summary?: {
    title: string;
    detail: string;
    amount?: string;
    asset?: string;
    recipient?: string;
  };
}

interface ActiveRequest {
  requestId: string;
  action: PopupAction;
  payload: RequestPayload;
}

interface HandshakeMessage {
  type: 'NOKLET_HANDSHAKE';
  id: string;
  senderPubHex: string;
}

interface EncryptedRequestMessage {
  type: 'NOKLET_REQUEST';
  id: string;
  encrypted: EncryptedPayload;
}

function normalizeAllowedOrigin(value: string): string | null {
  if (!value) return null;
  try {
    const parsed = new URL(value);
    if (parsed.protocol === 'https:') return parsed.origin;
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return parsed.origin;
    }
    return null;
  } catch {
    return null;
  }
}

function isSafeReturnUrl(value: string): boolean {
  return normalizeAllowedOrigin(value) !== null;
}

function encodeRedirectPayload(obj: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeRedirectPayload<T>(b64u: string): T | null {
  try {
    const padded = b64u.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(b64u.length / 4) * 4, '=');
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return JSON.parse(new TextDecoder().decode(bytes)) as T;
  } catch {
    return null;
  }
}

const AUTO_CLOSE_DELAY_MS = 200;

function PopupInner() {
  const searchParams = useSearchParams();
  const originParam = searchParams.get('origin') ?? '';
  const rawMode = searchParams.get('mode');
  const modeParam: PopupAction =
    rawMode === 'sign' ? 'sign' : rawMode === 'challenge' ? 'challenge' : 'connect';
  const requestIdParam = searchParams.get('requestId') ?? '';
  const returnUrlParam = searchParams.get('returnUrl') ?? '';
  const reqParam = searchParams.get('req') ?? '';

  const [request, setRequest] = useState<ActiveRequest | null>(null);
  const [queue, setQueue] = useState<ActiveRequest[]>([]);
  const [openerOrigin, setOpenerOrigin] = useState<string>('');
  const [hasSavedPasskey, setHasSavedPasskey] = useState(false);
  const [encryptedReady, setEncryptedReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const expectedOpenerOriginRef = useRef<string>('');
  const returnUrlRef = useRef<string>('');
  const sharedKeyRef = useRef<CryptoKey | null>(null);
  const autoCloseTimerRef = useRef<number | null>(null);
  const unloadSentRef = useRef(false);

  const cancelAutoClose = () => {
    if (autoCloseTimerRef.current !== null) {
      window.clearTimeout(autoCloseTimerRef.current);
      autoCloseTimerRef.current = null;
    }
  };

  useEffect(() => {
    setHasSavedPasskey(Boolean(getSavedCredentialId()));

    const validatedOrigin =
      normalizeAllowedOrigin(originParam) ??
      (returnUrlParam ? normalizeAllowedOrigin(returnUrlParam) : null);

    // Popup mode: requires a valid opener and exact expected origin (never '*').
    if (window.opener) {
      if (!validatedOrigin) {
        setError('Missing or invalid `origin` query parameter. Cannot establish a secure popup channel.');
        return;
      }

      expectedOpenerOriginRef.current = validatedOrigin;
      setOpenerOrigin(validatedOrigin);

      const postUnload = () => {
        if (unloadSentRef.current) return;
        unloadSentRef.current = true;
        try {
          if (window.opener && expectedOpenerOriginRef.current) {
            window.opener.postMessage({ type: 'NOKLET_UNLOAD' }, expectedOpenerOriginRef.current);
          }
        } catch {
          // Ignore errors during window teardown
        }
      };

      const handleMessage = (event: MessageEvent) => {
        // Strict validation on BOTH window source and exact expected origin.
        if (event.source !== window.opener) return;
        if (event.origin !== expectedOpenerOriginRef.current) return;

        const data = event.data as HandshakeMessage | EncryptedRequestMessage | null;
        if (!data || typeof data !== 'object' || !('type' in data)) return;

        if (data.type === 'NOKLET_HANDSHAKE' && data.id && data.senderPubHex) {
          cancelAutoClose();
          (async () => {
            try {
              const peerKey = await importPublicKeyHex(data.senderPubHex);
              const ownKeyPair = await generateEcdhKeyPair();
              const ownPubHex = await exportPublicKeyHex(ownKeyPair.publicKey);
              sharedKeyRef.current = await deriveSharedAesKey(ownKeyPair.privateKey, peerKey);
              setEncryptedReady(true);

              window.opener.postMessage(
                {
                  type: 'NOKLET_HANDSHAKE_ACK',
                  requestId: data.id,
                  senderPubHex: ownPubHex,
                },
                expectedOpenerOriginRef.current,
              );
            } catch (err) {
              setError(
                err instanceof Error ? err.message : 'Failed to establish encrypted popup channel.',
              );
            }
          })();
          return;
        }

        if (data.type === 'NOKLET_REQUEST' && data.id && data.encrypted) {
          const aesKey = sharedKeyRef.current;
          if (!aesKey) {
            setError('Received request before encrypted handshake completed.');
            return;
          }

          cancelAutoClose();
          decryptJson<{ action: PopupAction; payload: RequestPayload }>(aesKey, data.encrypted)
            .then((decrypted) => {
              if (
                decrypted.action !== 'connect' &&
                decrypted.action !== 'sign' &&
                decrypted.action !== 'challenge'
              ) {
                return;
              }
              const nextReq: ActiveRequest = {
                requestId: data.id,
                action: decrypted.action,
                payload: decrypted.payload ?? {},
              };
              setError(null);
              setRequest((current) => {
                if (!current) return nextReq;
                setQueue((prev) => [...prev, nextReq]);
                return current;
              });
            })
            .catch(() => {
              setError('Could not decrypt incoming request.');
            });
        }
      };

      window.addEventListener('message', handleMessage);
      window.addEventListener('pagehide', postUnload);
      window.addEventListener('beforeunload', postUnload);

      // Signal loaded strictly to the exact expected origin — NEVER '*'.
      window.opener.postMessage({ type: 'NOKLET_LOADED' }, validatedOrigin);

      return () => {
        cancelAutoClose();
        window.removeEventListener('message', handleMessage);
        window.removeEventListener('pagehide', postUnload);
        window.removeEventListener('beforeunload', postUnload);
      };
    }

    // Same-tab redirect fallback mode (when window.open is completely unavailable).
    if (returnUrlParam && isSafeReturnUrl(returnUrlParam)) {
      returnUrlRef.current = returnUrlParam;
      const returnOrigin = new URL(returnUrlParam).origin;
      expectedOpenerOriginRef.current = returnOrigin;
      setOpenerOrigin(returnOrigin);

      if (reqParam) {
        const decoded = decodeRedirectPayload<{
          requestId?: string;
          action?: PopupAction;
          payload?: RequestPayload;
        }>(reqParam);
        if (
          decoded &&
          (decoded.action === 'connect' ||
            decoded.action === 'sign' ||
            decoded.action === 'challenge')
        ) {
          setRequest({
            requestId: decoded.requestId ?? requestIdParam,
            action: decoded.action,
            payload: decoded.payload ?? { appOrigin: returnOrigin },
          });
        }
      }
    }
  }, [originParam, requestIdParam, returnUrlParam, reqParam]);

  const advanceQueueOrScheduleClose = () => {
    setQueue((prev) => {
      if (prev.length > 0) {
        const [next, ...rest] = prev;
        setRequest(next);
        setError(null);
        return rest;
      }
      setRequest(null);
      cancelAutoClose();
      autoCloseTimerRef.current = window.setTimeout(() => {
        window.close();
      }, AUTO_CLOSE_DELAY_MS);
      return prev;
    });
  };

  const sendResponse = async (ok: boolean, data?: unknown, errorMessage?: string) => {
    const active = request;
    const reqId = active?.requestId ?? requestIdParam;
    const action = active?.action ?? modeParam;
    const targetOrigin = expectedOpenerOriginRef.current;

    if (window.opener && targetOrigin) {
      const aesKey = sharedKeyRef.current;
      if (aesKey && reqId) {
        const encrypted = await encryptJson(aesKey, {
          ok,
          data,
          error: errorMessage,
        });
        window.opener.postMessage(
          {
            type: 'NOKLET_RESPONSE',
            requestId: reqId,
            encrypted,
          },
          targetOrigin,
        );
      }
      advanceQueueOrScheduleClose();
      return;
    }

    const redirectBase =
      returnUrlRef.current ||
      (returnUrlParam && isSafeReturnUrl(returnUrlParam) ? returnUrlParam : '');
    if (redirectBase) {
      const cleanBase = redirectBase.split('#')[0];
      const encoded = encodeRedirectPayload({
        action,
        ok,
        data,
        error: errorMessage,
      });
      window.location.assign(`${cleanBase}#noklet_response=${encoded}`);
      return;
    }

    window.close();
  };

  const handleReject = () => {
    void sendResponse(false, undefined, 'User rejected the request in noklet.');
  };

  const handleConnect = async (useExisting: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const res = useExisting
        ? await authenticatePasskeyAndDeriveKey()
        : await createPasskeyAndDeriveKey('noklet user');
      const { identity } = res;
      try {
        const derived = deriveDeterministicAddress(identity.publicKey);
        let deployed = false;

        if (!derived.isPreview) {
          try {
            const deployRes = await fetch('/api/relay', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                action: 'deploy',
                publicKeyHex: identity.publicKeyHex,
              }),
            });
            if (deployRes.ok) {
              const deployJson = await deployRes.json();
              deployed = Boolean(deployJson?.deployed);
            }
          } catch {
            // Leave deployed=false; caller receives honest status.
          }
        }

        await sendResponse(true, {
          address: derived.address,
          publicKeyHex: identity.publicKeyHex,
          fingerprint: identity.fingerprint,
          deployed,
          network: 'testnet',
        });
      } finally {
        identity.wipe();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Passkey authentication failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleApproveSign = async () => {
    if (!request) return;
    setBusy(true);
    setError(null);
    try {
      const res = await authenticatePasskeyAndDeriveKey();
      const { identity } = res;
      try {
        const summary = request.payload.summary ?? {
          title: 'Authorization request',
          detail: 'Sign 32-byte payload with ML-DSA-65.',
        };

        if (request.payload.transfer) {
          const prepRes = await fetch('/api/relay', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'prepare',
              ...request.payload.transfer,
            }),
          });
          const prepJson = await prepRes.json();
          if (!prepRes.ok || !prepJson.ok) {
            setError(prepJson.error || 'Could not prepare Soroban transfer.');
            return;
          }

          const authPayloadBytes = hexToBytes(prepJson.payloadHex);
          const authSignature = signMlDsa65(authPayloadBytes, identity.secretKey);
          const authSigFingerprint = await computeFingerprint(authSignature);

          const relayRes = await fetch('/api/relay', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'submit',
              xdr: prepJson.preparedXdr,
              signatureHex: bytesToHex(authSignature),
              authIndex: prepJson.authIndex,
            }),
          });
          const relayJson = await relayRes.json();
          if (!relayRes.ok || !relayJson.ok) {
            setError(relayJson.error || 'On-chain verification or relay submission failed.');
            return;
          }

          await sendResponse(true, {
            txHash: relayJson.txHash,
            ledger: relayJson.ledger,
            status: relayJson.status || 'SUCCESS',
            signatureLength: authSignature.byteLength,
            signatureFingerprint: authSigFingerprint,
            payloadHex: prepJson.payloadHex,
            explorerUrl: relayJson.explorerUrl,
          });
          return;
        }

        const payloadBytes =
          normalizePayloadHex(request.payload.payloadHex) ??
          buildDemoAuthPayload({
            origin: openerOrigin || request.payload.appOrigin || 'unknown',
            title: summary.title,
            amount: summary.amount,
            asset: summary.asset,
            recipient: summary.recipient,
          });

        const signature = signMlDsa65(payloadBytes, identity.secretKey);
        const signatureFingerprint = await computeFingerprint(signature);
        const payloadHex = bytesToHex(payloadBytes);

        if (request.payload.xdr) {
          const relayRes = await fetch('/api/relay', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'submit',
              xdr: request.payload.xdr,
              publicKeyHex: identity.publicKeyHex,
              signatureHex: bytesToHex(signature),
              payloadHex,
            }),
          });
          const relayJson = await relayRes.json();
          if (!relayRes.ok || !relayJson.ok) {
            setError(relayJson.error || 'Relayer rejected the signed transaction.');
            return;
          }
          await sendResponse(true, {
            txHash: relayJson.txHash,
            ledger: relayJson.ledger,
            status: relayJson.status || 'SUCCESS',
            signatureLength: signature.byteLength,
            signatureFingerprint,
            payloadHex,
            explorerUrl: relayJson.explorerUrl,
          });
          return;
        }

        await sendResponse(true, {
          txHash: `signed-local:${payloadHex.slice(0, 16)}`,
          status: 'SIGNED_LOCAL_NO_XDR',
          signatureLength: signature.byteLength,
          signatureFingerprint,
          payloadHex,
        });
      } finally {
        identity.wipe();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Signing failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleApproveChallenge = async () => {
    if (!request) return;
    setBusy(true);
    setError(null);
    try {
      const payloadBytes = normalizePayloadHex(request.payload.payloadHex);
      if (!payloadBytes) {
        setError('Invalid 32-byte sign-in challenge payload.');
        return;
      }

      const res = await authenticatePasskeyAndDeriveKey();
      const { identity } = res;
      try {
        const derived = deriveDeterministicAddress(identity.publicKey);
        const signature = signMlDsa65(payloadBytes, identity.secretKey);
        await sendResponse(true, {
          address: derived.address,
          publicKeyHex: identity.publicKeyHex,
          fingerprint: identity.fingerprint,
          signatureHex: bytesToHex(signature),
          payloadHex: request.payload.payloadHex,
          domain: request.payload.domain ?? openerOrigin,
          nonce: request.payload.nonce ?? '',
          message: request.payload.message ?? '',
        });
      } finally {
        identity.wipe();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Challenge signing failed.');
    } finally {
      setBusy(false);
    }
  };

  const activeMode = request?.action ?? modeParam;
  const displayOrigin = openerOrigin || request?.payload?.appOrigin || 'Waiting for app origin…';

  return (
    <div className="min-h-[100dvh] bg-[var(--color-linen)] px-4 py-4 sm:px-6 sm:py-6 flex flex-col items-center justify-between">
      <div className="w-full max-w-[440px] flex-1 flex flex-col justify-between">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-black/[0.06]">
          <div className="flex items-center gap-2 text-[var(--color-aubergine-ink)]">
            <BrandMark size={16} />
            <span className="text-[15px] font-medium tracking-[-0.02em]">noklet</span>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-1.5">
            {encryptedReady && (
              <span className="rounded-full bg-[var(--color-espresso)] px-2.5 py-1 text-[10px] leading-none text-white whitespace-nowrap">
                E2E encrypted
              </span>
            )}
            <span className="rounded-full bg-[var(--color-bone)] px-3 py-1 text-[11px] leading-none text-[var(--color-graphite)] whitespace-nowrap">
              Stellar Testnet
            </span>
          </div>
        </div>

        {/* Requesting origin banner */}
        <div className="mt-4 sm:mt-5 duna-panel px-3.5 py-2.5 sm:px-4 sm:py-3 flex items-center gap-2.5 text-[13px] min-w-0">
          <LineIcon name="globe" size={16} />
          <div className="min-w-0 flex-1">
            <p className="text-[11px] uppercase tracking-[0.05em] text-[var(--color-stone)]">
              Requesting origin
            </p>
            <p className="font-mono text-[12px] sm:text-[13px] text-[var(--color-aubergine-ink)] break-all sm:truncate">
              {displayOrigin}
            </p>
          </div>
        </div>

        {!request ? (
          <div className="mt-4 sm:mt-5 duna-card p-4 sm:p-6 text-center">
            <p className="text-[14px] text-[var(--color-graphite)]">
              {error ? error : 'Preparing encrypted request…'}
            </p>
            {error && (
              <button onClick={() => window.close()} className="mt-4 duna-btn-ghost">
                Close
              </button>
            )}
          </div>
        ) : activeMode === 'connect' ? (
          <div className="mt-4 sm:mt-5 duna-card p-4 sm:p-6">
            <h1 className="duna-heading text-[22px] sm:text-[26px] text-[var(--color-aubergine-ink)]">
              Sign in with noklet
            </h1>
            <p className="mt-2 text-[14px] leading-[1.55] text-[var(--color-graphite)]">
              This app will receive only your public <code className="font-mono text-[12px]">C…</code>{' '}
              account address and ML-DSA-65 public key — never your passkey or secret key.
            </p>

            {error && (
              <div className="mt-4 duna-panel border border-[var(--color-charcoal)]/20 px-4 py-3 text-[13px] text-[var(--color-aubergine-ink)] break-words">
                {error}
              </div>
            )}

            <div className="mt-5 sm:mt-6 space-y-2.5">
              {hasSavedPasskey ? (
                <>
                  <button
                    onClick={() => handleConnect(true)}
                    disabled={busy}
                    className="duna-btn-primary w-full py-3"
                  >
                    {busy ? 'Waiting for passkey…' : 'Continue with passkey'}
                  </button>
                  <button
                    onClick={() => handleConnect(false)}
                    disabled={busy}
                    className="duna-btn-ghost w-full py-2.5"
                  >
                    Create a new passkey wallet
                  </button>
                </>
              ) : (
                <>
                  <button
                    onClick={() => handleConnect(false)}
                    disabled={busy}
                    className="duna-btn-primary w-full py-3"
                  >
                    {busy ? 'Creating passkey…' : 'Create passkey wallet'}
                  </button>
                  <button
                    onClick={() => handleConnect(true)}
                    disabled={busy}
                    className="duna-btn-ghost w-full py-2.5"
                  >
                    Use an existing passkey
                  </button>
                </>
              )}
              <button
                onClick={handleReject}
                disabled={busy}
                className="w-full py-2 text-[13px] text-[var(--color-stone)] hover:text-[var(--color-aubergine-ink)]"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : activeMode === 'challenge' ? (
          <div className="mt-4 sm:mt-5 duna-card p-4 sm:p-6">
            <h1 className="duna-heading text-[22px] sm:text-[24px] text-[var(--color-aubergine-ink)]">
              Prove wallet ownership
            </h1>
            <p className="mt-2 text-[14px] leading-[1.55] text-[var(--color-graphite)]">
              Sign this one-time challenge with ML-DSA-65 so the requesting app’s backend can
              verify your <code className="font-mono text-[12px]">C…</code> address. No transaction
              is submitted.
            </p>

            <pre className="mt-4 max-h-[38dvh] overflow-y-auto duna-panel p-3.5 sm:p-4 font-mono text-[11px] sm:text-[11.5px] leading-[1.55] text-[var(--color-aubergine-ink)] whitespace-pre-wrap break-all">
              {request.payload.message || 'Waiting for challenge message…'}
            </pre>

            {error && (
              <div className="mt-4 duna-panel border border-[var(--color-charcoal)]/20 px-4 py-3 text-[13px] text-[var(--color-aubergine-ink)] break-words">
                {error}
              </div>
            )}

            <div className="mt-5 sm:mt-6 flex flex-col-reverse gap-2.5 sm:flex-row">
              <button onClick={handleReject} disabled={busy} className="duna-btn-ghost w-full sm:flex-1 py-3">
                Reject
              </button>
              <button
                onClick={handleApproveChallenge}
                disabled={busy}
                className="duna-btn-primary w-full sm:flex-1 py-3"
              >
                {busy ? 'Signing…' : 'Sign challenge'}
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-4 sm:mt-5 duna-card p-4 sm:p-6">
            <h1 className="duna-heading text-[22px] sm:text-[24px] text-[var(--color-aubergine-ink)]">
              {request.payload.summary?.title || 'Confirm authorization'}
            </h1>
            <p className="mt-2 text-[14px] leading-[1.55] text-[var(--color-graphite)]">
              {request.payload.summary?.detail ||
                'Verify with your passkey to sign this 32-byte authorization payload using ML-DSA-65.'}
            </p>

            {(request.payload.summary?.amount || request.payload.summary?.recipient) && (
              <dl className="mt-4 sm:mt-5 duna-panel p-3.5 sm:p-4 space-y-2 text-[13px]">
                {request.payload.summary.amount && (
                  <div className="flex flex-wrap justify-between gap-2">
                    <dt className="text-[var(--color-stone)]">Amount</dt>
                    <dd className="font-medium text-[var(--color-aubergine-ink)]">
                      {request.payload.summary.amount} {request.payload.summary.asset ?? ''}
                    </dd>
                  </div>
                )}
                {request.payload.summary.recipient && (
                  <div className="flex flex-col sm:flex-row sm:justify-between gap-1 sm:gap-3">
                    <dt className="text-[var(--color-stone)] shrink-0">Recipient</dt>
                    <dd className="font-mono text-[12px] text-[var(--color-aubergine-ink)] break-all sm:text-right">
                      {request.payload.summary.recipient}
                    </dd>
                  </div>
                )}
                <div className="flex flex-wrap justify-between gap-2 border-t border-black/[0.06] pt-2">
                  <dt className="text-[var(--color-stone)]">Algorithm</dt>
                  <dd className="font-mono text-[12px] text-[var(--color-aubergine-ink)]">
                    ML-DSA-65 (3,309 B sig)
                  </dd>
                </div>
              </dl>
            )}

            {error && (
              <div className="mt-4 duna-panel border border-[var(--color-charcoal)]/20 px-4 py-3 text-[13px] text-[var(--color-aubergine-ink)] break-words">
                {error}
              </div>
            )}

            <div className="mt-5 sm:mt-6 flex flex-col-reverse gap-2.5 sm:flex-row">
              <button onClick={handleReject} disabled={busy} className="duna-btn-ghost w-full sm:flex-1 py-3">
                Reject
              </button>
              <button
                onClick={handleApproveSign}
                disabled={busy}
                className="duna-btn-primary w-full sm:flex-1 py-3"
              >
                {busy ? 'Signing…' : 'Approve & sign'}
              </button>
            </div>
          </div>
        )}

        {queue.length > 0 && (
          <p className="mt-3 text-center text-[12px] text-[var(--color-stone)]">
            {queue.length} more request{queue.length === 1 ? '' : 's'} queued
          </p>
        )}
      </div>

      <p className="mt-5 sm:mt-6 text-center text-[11px] leading-[1.45] text-[var(--color-stone)]">
        Passkey-unlocked, ML-DSA-65 transaction authorization · keys never leave noklet.me
      </p>
      </div>
    </div>
  );
}

export default function PopupPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[100dvh] items-center justify-center bg-[var(--color-linen)] text-[14px] text-[var(--color-stone)]">
          Loading noklet…
        </div>
      }
    >
      <PopupInner />
    </Suspense>
  );
}
