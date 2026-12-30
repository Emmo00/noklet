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
import { buildDemoAuthPayload, deriveDeterministicAddress, normalizePayloadHex } from '@/lib/stellar';

interface IncomingRequest {
  type: 'NOKLET_REQUEST';
  requestId: string;
  action: 'connect' | 'sign' | 'challenge';
  payload: {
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
  };
}

function isSafeReturnUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    if (parsed.protocol === 'https:') return true;
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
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

function PopupInner() {
  const searchParams = useSearchParams();
  const rawMode = searchParams.get('mode');
  const modeParam: 'connect' | 'sign' | 'challenge' =
    rawMode === 'sign' ? 'sign' : rawMode === 'challenge' ? 'challenge' : 'connect';
  const requestIdParam = searchParams.get('requestId') ?? '';
  const returnUrlParam = searchParams.get('returnUrl') ?? '';
  const reqParam = searchParams.get('req') ?? '';

  const [request, setRequest] = useState<IncomingRequest | null>(null);
  const [openerOrigin, setOpenerOrigin] = useState<string>('');
  const [hasSavedPasskey, setHasSavedPasskey] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const openerOriginRef = useRef<string>('');
  const returnUrlRef = useRef<string>('');

  useEffect(() => {
    setHasSavedPasskey(Boolean(getSavedCredentialId()));

    const handleMessage = (event: MessageEvent) => {
      if (event.source !== window.opener) return;
      const data = event.data as IncomingRequest | null;
      if (!data || data.type !== 'NOKLET_REQUEST') return;
      if (requestIdParam && data.requestId !== requestIdParam) return;

      openerOriginRef.current = event.origin;
      setOpenerOrigin(event.origin);
      setRequest(data);
    };

    window.addEventListener('message', handleMessage);

    if (window.opener) {
      // Initial handshake carries no secrets; parent strictly checks event.origin === noklet origin.
      window.opener.postMessage({ type: 'NOKLET_READY' }, '*');
    } else if (returnUrlParam && isSafeReturnUrl(returnUrlParam)) {
      returnUrlRef.current = returnUrlParam;
      const returnOrigin = new URL(returnUrlParam).origin;
      openerOriginRef.current = returnOrigin;
      setOpenerOrigin(returnOrigin);

      if (reqParam) {
        const decoded = decodeRedirectPayload<{
          requestId?: string;
          action?: 'connect' | 'sign' | 'challenge';
          payload?: IncomingRequest['payload'];
        }>(reqParam);
        if (
          decoded &&
          (decoded.action === 'connect' ||
            decoded.action === 'sign' ||
            decoded.action === 'challenge')
        ) {
          setRequest({
            type: 'NOKLET_REQUEST',
            requestId: decoded.requestId ?? requestIdParam,
            action: decoded.action,
            payload: decoded.payload ?? { appOrigin: returnOrigin },
          });
        }
      }
    }

    return () => {
      window.removeEventListener('message', handleMessage);
    };
  }, [requestIdParam, returnUrlParam, reqParam]);

  const sendResponse = (ok: boolean, data?: unknown, errorMessage?: string) => {
    const reqId = request?.requestId ?? requestIdParam;
    const action = request?.action ?? modeParam;
    const targetOrigin = openerOriginRef.current || openerOrigin;
    if (window.opener && targetOrigin) {
      window.opener.postMessage(
        {
          type: 'NOKLET_RESPONSE',
          requestId: reqId,
          ok,
          data,
          error: errorMessage,
        },
        targetOrigin,
      );
      window.close();
      return;
    }

    const redirectBase = returnUrlRef.current || (returnUrlParam && isSafeReturnUrl(returnUrlParam) ? returnUrlParam : '');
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
    sendResponse(false, undefined, 'User rejected the request in noklet.');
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

        // Attempt sponsored deployment if factory & relayer are configured.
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
            // Leave deployed=false; caller sees honest status.
          }
        }

        sendResponse(true, {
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

        // Real Soroban SAC transfer intent: prepare -> ML-DSA-65 sign exact 32-byte auth hash -> relay submit.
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

          sendResponse(true, {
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

        // If the calling app supplied an unsigned Soroban XDR, relay it to Testnet.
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
          sendResponse(true, {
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

        // Direct authorization demo (no XDR supplied): clearly labeled local ML-DSA-65 signature.
        sendResponse(true, {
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
        sendResponse(true, {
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
    <div className="min-h-screen bg-[var(--color-linen)] p-5 flex flex-col justify-between">
      <div>
        <div className="flex items-center justify-between pb-5 border-b border-black/[0.06]">
          <div className="flex items-center gap-2 text-[var(--color-aubergine-ink)]">
            <BrandMark size={16} />
            <span className="text-[15px] font-medium tracking-[-0.02em]">noklet</span>
          </div>
          <span className="rounded-full bg-[var(--color-bone)] px-3 py-1 text-[11px] text-[var(--color-graphite)]">
            Stellar Testnet
          </span>
        </div>

        {/* Requesting origin banner */}
        <div className="mt-5 duna-panel px-4 py-3 flex items-center gap-2.5 text-[13px]">
          <LineIcon name="globe" size={16} />
          <div className="min-w-0">
            <p className="text-[11px] uppercase tracking-[0.05em] text-[var(--color-stone)]">
              Requesting origin
            </p>
            <p className="font-mono text-[13px] text-[var(--color-aubergine-ink)] truncate">
              {displayOrigin}
            </p>
          </div>
        </div>

        {activeMode === 'connect' ? (
          <div className="mt-5 duna-card p-6">
            <h1 className="duna-heading text-[26px] text-[var(--color-aubergine-ink)]">
              Sign in with noklet
            </h1>
            <p className="mt-2 text-[14px] leading-[1.55] text-[var(--color-graphite)]">
              This app will receive only your public <code className="font-mono text-[12px]">C…</code>{' '}
              account address and ML-DSA-65 public key — never your passkey or secret key.
            </p>

            {error && (
              <div className="mt-4 duna-panel border border-[var(--color-charcoal)]/20 px-4 py-3 text-[13px] text-[var(--color-aubergine-ink)]">
                {error}
              </div>
            )}

            <div className="mt-6 space-y-2.5">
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
              <button onClick={handleReject} disabled={busy} className="w-full py-2 text-[13px] text-[var(--color-stone)] hover:text-[var(--color-aubergine-ink)]">
                Cancel
              </button>
            </div>
          </div>
        ) : activeMode === 'challenge' ? (
          <div className="mt-5 duna-card p-6">
            <h1 className="duna-heading text-[24px] text-[var(--color-aubergine-ink)]">
              Prove wallet ownership
            </h1>
            <p className="mt-2 text-[14px] leading-[1.55] text-[var(--color-graphite)]">
              Sign this one-time challenge with ML-DSA-65 so the requesting app’s backend can
              verify your <code className="font-mono text-[12px]">C…</code> address. No transaction
              is submitted.
            </p>

            <pre className="mt-4 duna-panel p-4 font-mono text-[11.5px] leading-[1.55] text-[var(--color-aubergine-ink)] whitespace-pre-wrap break-all">
              {request?.payload.message || 'Waiting for challenge message…'}
            </pre>

            {error && (
              <div className="mt-4 duna-panel border border-[var(--color-charcoal)]/20 px-4 py-3 text-[13px] text-[var(--color-aubergine-ink)]">
                {error}
              </div>
            )}

            <div className="mt-6 flex gap-2.5">
              <button onClick={handleReject} disabled={busy} className="duna-btn-ghost flex-1 py-3">
                Reject
              </button>
              <button
                onClick={handleApproveChallenge}
                disabled={busy || !request}
                className="duna-btn-primary flex-1 py-3"
              >
                {busy ? 'Signing…' : 'Sign challenge'}
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-5 duna-card p-6">
            <h1 className="duna-heading text-[24px] text-[var(--color-aubergine-ink)]">
              {request?.payload.summary?.title || 'Confirm authorization'}
            </h1>
            <p className="mt-2 text-[14px] leading-[1.55] text-[var(--color-graphite)]">
              {request?.payload.summary?.detail || 'Verify with your passkey to sign this 32-byte authorization payload using ML-DSA-65.'}
            </p>

            {(request?.payload.summary?.amount || request?.payload.summary?.recipient) && (
              <dl className="mt-5 duna-panel p-4 space-y-2 text-[13px]">
                {request.payload.summary.amount && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-[var(--color-stone)]">Amount</dt>
                    <dd className="font-medium text-[var(--color-aubergine-ink)]">
                      {request.payload.summary.amount} {request.payload.summary.asset ?? ''}
                    </dd>
                  </div>
                )}
                {request.payload.summary.recipient && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-[var(--color-stone)]">Recipient</dt>
                    <dd className="font-mono text-[12px] text-[var(--color-aubergine-ink)] break-all text-right">
                      {request.payload.summary.recipient}
                    </dd>
                  </div>
                )}
                <div className="flex justify-between gap-3 border-t border-black/[0.06] pt-2">
                  <dt className="text-[var(--color-stone)]">Algorithm</dt>
                  <dd className="font-mono text-[12px] text-[var(--color-aubergine-ink)]">
                    ML-DSA-65 (3,309 B sig)
                  </dd>
                </div>
              </dl>
            )}

            {error && (
              <div className="mt-4 duna-panel border border-[var(--color-charcoal)]/20 px-4 py-3 text-[13px] text-[var(--color-aubergine-ink)]">
                {error}
              </div>
            )}

            <div className="mt-6 flex gap-2.5">
              <button onClick={handleReject} disabled={busy} className="duna-btn-ghost flex-1 py-3">
                Reject
              </button>
              <button
                onClick={handleApproveSign}
                disabled={busy || !request}
                className="duna-btn-primary flex-1 py-3"
              >
                {busy ? 'Signing…' : 'Approve & sign'}
              </button>
            </div>
          </div>
        )}
      </div>

      <p className="mt-6 text-center text-[11px] text-[var(--color-stone)]">
        Passkey-unlocked, ML-DSA-65 transaction authorization · keys never leave noklet.me
      </p>
    </div>
  );
}

export default function PopupPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[var(--color-linen)] text-[14px] text-[var(--color-stone)]">
          Loading noklet…
        </div>
      }
    >
      <PopupInner />
    </Suspense>
  );
}
