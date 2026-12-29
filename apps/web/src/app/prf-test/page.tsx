'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { BrandMark, LineIcon } from '@/components/BrandMark';
import {
  ML_DSA_65_PUBKEY_BYTES,
  ML_DSA_65_SIG_BYTES,
  NOKLET_PRF_SALT_TEXT,
  authenticatePasskeyAndDeriveKey,
  bytesToHex,
  clearSavedCredentialId,
  createPasskeyAndDeriveKey,
  getSavedCredentialId,
  signMlDsa65,
  verifyMlDsa65,
} from '@/lib/passkey-prf';
import { deriveDeterministicAddress } from '@/lib/stellar';

const BASELINE_STORAGE_KEY = 'noklet.prfTest.baseline.v1';

interface BaselineRecord {
  hostname: string;
  credentialId: string;
  seedFingerprint: string;
  publicKeyFingerprint: string;
  publicKeyLength: number;
  derivedAddress: string;
  createdAt: string;
}

interface CheckResult {
  label: string;
  passed: boolean;
  detail: string;
}

export default function PrfTestPage() {
  const [hostname, setHostname] = useState('');
  const [baseline, setBaseline] = useState<BaselineRecord | null>(null);
  const [checks, setChecks] = useState<CheckResult[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setHostname(window.location.hostname);
    try {
      const saved = window.localStorage.getItem(BASELINE_STORAGE_KEY);
      if (saved) setBaseline(JSON.parse(saved) as BaselineRecord);
    } catch {
      // Ignore invalid local storage
    }
  }, []);

  const handleCreateBaseline = async () => {
    setBusy(true);
    setError(null);
    setChecks([]);
    try {
      const res = await createPasskeyAndDeriveKey('noklet-prf-check');
      const { identity, seedHex, seedLength } = res;
      try {
        const derived = deriveDeterministicAddress(identity.publicKey);
        const record: BaselineRecord = {
          hostname: window.location.hostname,
          credentialId: identity.credentialIdBase64Url,
          seedFingerprint: `${seedHex.slice(0, 6)}…${seedHex.slice(-6)}`,
          publicKeyFingerprint: identity.fingerprint,
          publicKeyLength: identity.publicKey.byteLength,
          derivedAddress: derived.address,
          createdAt: new Date().toISOString(),
        };
        window.localStorage.setItem(BASELINE_STORAGE_KEY, JSON.stringify(record));
        setBaseline(record);

        setChecks([
          {
            label: 'WebAuthn PRF returned 32-byte seed',
            passed: seedLength === 32,
            detail: `Received ${seedLength} bytes (fingerprint ${record.seedFingerprint}).`,
          },
          {
            label: 'ML-DSA-65 public key length',
            passed: identity.publicKey.byteLength === ML_DSA_65_PUBKEY_BYTES,
            detail: `${identity.publicKey.byteLength} bytes (expected ${ML_DSA_65_PUBKEY_BYTES}).`,
          },
        ]);
      } finally {
        identity.wipe();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Passkey creation failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleReauthAndVerify = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await authenticatePasskeyAndDeriveKey(baseline?.credentialId ?? getSavedCredentialId());
      const { identity, seedHex, seedLength } = res;
      try {
        const derived = deriveDeterministicAddress(identity.publicKey);
        const seedFingerprint = `${seedHex.slice(0, 6)}…${seedHex.slice(-6)}`;

        const payload = new Uint8Array(32);
        crypto.getRandomValues(payload);
        const signature = signMlDsa65(payload, identity.secretKey);
        const validSig = verifyMlDsa65(signature, payload, identity.publicKey);

        const tampered = new Uint8Array(signature);
        tampered[0] ^= 0xff;
        const rejectsTampered = !verifyMlDsa65(tampered, payload, identity.publicKey);

        const wrongPayload = new Uint8Array(payload);
        wrongPayload[0] ^= 0x01;
        const rejectsWrongPayload = !verifyMlDsa65(signature, wrongPayload, identity.publicKey);

        const nextChecks: CheckResult[] = [
          {
            label: 'WebAuthn PRF returned 32-byte seed',
            passed: seedLength === 32,
            detail: `Received ${seedLength} bytes (${seedFingerprint}).`,
          },
          {
            label: 'Deterministic key match against baseline',
            passed: baseline ? identity.fingerprint === baseline.publicKeyFingerprint : true,
            detail: baseline
              ? `Current ${identity.fingerprint} vs baseline ${baseline.publicKeyFingerprint} (${derived.address === baseline.derivedAddress ? 'address matches' : 'MISMATCH'}).`
              : `No baseline saved yet. Recorded fingerprint ${identity.fingerprint}.`,
          },
          {
            label: 'ML-DSA-65 signature length',
            passed: signature.byteLength === ML_DSA_65_SIG_BYTES,
            detail: `${signature.byteLength} bytes (expected ${ML_DSA_65_SIG_BYTES}).`,
          },
          {
            label: 'Valid signature verifies locally',
            passed: validSig,
            detail: `Payload ${bytesToHex(payload).slice(0, 12)}… verified with empty context.`,
          },
          {
            label: 'Tampered signature rejected',
            passed: rejectsTampered,
            detail: 'Flipped byte 0 of signature and re-verified.',
          },
          {
            label: 'Wrong 32-byte payload rejected',
            passed: rejectsWrongPayload,
            detail: 'Flipped byte 0 of payload and re-verified.',
          },
        ];

        setChecks(nextChecks);
      } finally {
        identity.wipe();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Passkey re-authentication failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleReset = () => {
    window.localStorage.removeItem(BASELINE_STORAGE_KEY);
    clearSavedCredentialId();
    setBaseline(null);
    setChecks([]);
    setError(null);
  };

  return (
    <div className="min-h-screen bg-[var(--color-linen)]">
      <header className="w-full bg-[var(--color-paper-white)] border-b border-black/[0.04]">
        <div className="mx-auto flex h-[72px] max-w-[960px] items-center justify-between px-6">
          <Link href="/" className="flex items-center gap-2 text-[var(--color-aubergine-ink)]">
            <BrandMark size={18} />
            <span className="text-[16px] font-medium tracking-[-0.02em]">noklet</span>
          </Link>
          <Link href="/" className="duna-btn-ghost">
            Back to home
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-[960px] px-6 py-14">
        <div className="max-w-[680px]">
          <p className="text-[12px] uppercase tracking-[0.06em] text-[var(--color-stone)]">
            Build Step 1 · Real-device gate
          </p>
          <h1 className="mt-2 duna-heading-lg text-[40px] text-[var(--color-aubergine-ink)]">
            WebAuthn PRF &amp; ML-DSA-65 diagnostic
          </h1>
          <p className="mt-3 text-[16px] leading-[1.6] text-[var(--color-graphite)]">
            Run this on every real demo phone and laptop while served from{' '}
            <code className="font-mono text-[14px]">noklet.me</code> (current origin:{' '}
            <code className="font-mono text-[14px]">{hostname || '…'}</code>). Salt:{' '}
            <code className="font-mono text-[14px]">{NOKLET_PRF_SALT_TEXT}</code>. Reload the page
            between Step 1 and Step 2 to confirm determinism.
          </p>
        </div>

        <div className="mt-8 duna-card p-6 sm:p-8">
          <div className="flex flex-wrap items-center gap-3">
            <button onClick={handleCreateBaseline} disabled={busy} className="duna-btn-primary">
              {busy ? 'Waiting for device…' : '1. Create passkey & save baseline'}
            </button>
            <button onClick={handleReauthAndVerify} disabled={busy} className="duna-btn-ghost">
              2. Re-authenticate &amp; verify signature
            </button>
            <button onClick={handleReset} disabled={busy} className="duna-btn-ghost text-[var(--color-stone)]">
              Reset test
            </button>
          </div>

          {error && (
            <div className="mt-5 duna-panel border border-[var(--color-charcoal)]/20 px-4 py-3 text-[14px] text-[var(--color-aubergine-ink)]">
              {error}
            </div>
          )}

          {baseline && (
            <div className="mt-6 duna-panel p-5 text-[14px]">
              <p className="text-[12px] uppercase tracking-[0.06em] text-[var(--color-stone)]">
                Saved baseline (no secrets stored)
              </p>
              <dl className="mt-3 grid gap-2 sm:grid-cols-2">
                <div>
                  <dt className="text-[var(--color-stone)]">RP host</dt>
                  <dd className="font-mono text-[var(--color-aubergine-ink)]">{baseline.hostname}</dd>
                </div>
                <div>
                  <dt className="text-[var(--color-stone)]">Seed fingerprint</dt>
                  <dd className="font-mono text-[var(--color-aubergine-ink)]">{baseline.seedFingerprint}</dd>
                </div>
                <div>
                  <dt className="text-[var(--color-stone)]">Pubkey fingerprint ({baseline.publicKeyLength} B)</dt>
                  <dd className="font-mono text-[var(--color-aubergine-ink)]">{baseline.publicKeyFingerprint}</dd>
                </div>
                <div>
                  <dt className="text-[var(--color-stone)]">Derived address</dt>
                  <dd className="font-mono text-[12px] text-[var(--color-aubergine-ink)] break-all">
                    {baseline.derivedAddress}
                  </dd>
                </div>
              </dl>
            </div>
          )}

          {checks.length > 0 && (
            <ul className="mt-6 divide-y divide-black/[0.06]">
              {checks.map((item) => (
                <li key={item.label} className="flex items-start justify-between gap-4 py-3.5">
                  <div>
                    <p className="text-[15px] font-medium text-[var(--color-aubergine-ink)]">
                      {item.label}
                    </p>
                    <p className="mt-0.5 text-[13px] text-[var(--color-graphite)]">{item.detail}</p>
                  </div>
                  <span
                    className={`inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-1 text-[12px] ${
                      item.passed
                        ? 'bg-[var(--color-espresso)] text-white'
                        : 'border border-[var(--color-charcoal)] text-[var(--color-aubergine-ink)]'
                    }`}
                  >
                    {item.passed && <LineIcon name="check" size={12} />}
                    {item.passed ? 'PASS' : 'FAIL'}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </main>
    </div>
  );
}
