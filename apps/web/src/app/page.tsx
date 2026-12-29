'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { BrandMark, LineIcon } from '@/components/BrandMark';
import {
  ML_DSA_65_PUBKEY_BYTES,
  ML_DSA_65_SIG_BYTES,
  NOKLET_PRF_SALT_TEXT,
  authenticatePasskeyAndDeriveKey,
  clearSavedCredentialId,
  createPasskeyAndDeriveKey,
  getSavedCredentialId,
} from '@/lib/passkey-prf';
import {
  deriveDeterministicAddress,
  explorerContractUrl,
  explorerTxUrl,
  fetchRecentActivity,
  fetchWalletBalances,
  isFactoryConfigured,
  type WalletActivityItem,
  type WalletBalances,
} from '@/lib/stellar';

interface SessionWallet {
  address: string;
  publicKeyHex: string;
  fingerprint: string;
  saltHex: string;
  isPreview: boolean;
  deployed: boolean;
}

interface RelayStatus {
  configured: boolean;
  factoryConfigured: boolean;
  relayerMode: string;
  missing: string[];
}

function shorten(value: string, head = 8, tail = 6): string {
  if (value.length <= head + tail + 3) return value;
  return `${value.slice(0, head)}…${value.slice(-tail)}`;
}

export default function HomePage() {
  const [wallet, setWallet] = useState<SessionWallet | null>(null);
  const [hasSavedPasskey, setHasSavedPasskey] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const [balances, setBalances] = useState<WalletBalances | null>(null);
  const [activity, setActivity] = useState<WalletActivityItem[]>([]);
  const [relayStatus, setRelayStatus] = useState<RelayStatus | null>(null);

  const [sendAsset, setSendAsset] = useState<'USDC' | 'XLM'>('USDC');
  const [sendRecipient, setSendRecipient] = useState('');
  const [sendAmount, setSendAmount] = useState('');
  const [sendNotice, setSendNotice] = useState<string | null>(null);

  useEffect(() => {
    setHasSavedPasskey(Boolean(getSavedCredentialId()));
    fetch('/api/relay')
      .then((res) => res.json())
      .then((json) => setRelayStatus(json))
      .catch(() => setRelayStatus(null));
  }, []);

  const refreshChainData = useCallback(async (address: string) => {
    const [b, a] = await Promise.all([
      fetchWalletBalances(address),
      fetchRecentActivity(address),
    ]);
    setBalances(b);
    setActivity(a);
    setWallet((prev) => (prev && prev.address === address ? { ...prev, deployed: b.deployed } : prev));
  }, []);

  const handleCreateWallet = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await createPasskeyAndDeriveKey('noklet wallet');
      const { identity } = res;
      try {
        const derived = deriveDeterministicAddress(identity.publicKey);
        const session: SessionWallet = {
          address: derived.address,
          publicKeyHex: identity.publicKeyHex,
          fingerprint: identity.fingerprint,
          saltHex: derived.saltHex,
          isPreview: derived.isPreview,
          deployed: false,
        };
        setWallet(session);
        setHasSavedPasskey(true);
        await refreshChainData(derived.address);
      } finally {
        identity.wipe();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create passkey wallet.');
    } finally {
      setBusy(false);
    }
  };

  const handleUnlockWallet = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await authenticatePasskeyAndDeriveKey();
      const { identity } = res;
      try {
        const derived = deriveDeterministicAddress(identity.publicKey);
        const session: SessionWallet = {
          address: derived.address,
          publicKeyHex: identity.publicKeyHex,
          fingerprint: identity.fingerprint,
          saltHex: derived.saltHex,
          isPreview: derived.isPreview,
          deployed: false,
        };
        setWallet(session);
        setHasSavedPasskey(true);
        await refreshChainData(derived.address);
      } finally {
        identity.wipe();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not unlock wallet.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeployAccount = async () => {
    if (!wallet) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/relay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'deploy', publicKeyHex: wallet.publicKeyHex }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setError(json.error || 'Account deployment failed.');
        return;
      }
      setWallet((prev) => (prev ? { ...prev, deployed: true, address: json.address || prev.address } : prev));
      await refreshChainData(json.address || wallet.address);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Deployment request failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleCopyAddress = async () => {
    if (!wallet) return;
    try {
      await navigator.clipboard.writeText(wallet.address);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleSignOut = () => {
    setWallet(null);
    setBalances(null);
    setActivity([]);
    setSendNotice(null);
    setError(null);
  };

  const handleForgetPasskeyHint = () => {
    clearSavedCredentialId();
    setHasSavedPasskey(false);
    handleSignOut();
  };

  const handleSendSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSendNotice(null);
    if (!wallet) return;
    if (!sendRecipient.trim() || !sendAmount.trim()) {
      setSendNotice('Enter both a recipient address and an amount.');
      return;
    }
    if (!isFactoryConfigured()) {
      setSendNotice(
        'Testnet factory contract is not deployed yet. Deploy contracts with contracts/scripts/deploy-testnet.* and set NEXT_PUBLIC_FACTORY_CONTRACT_ID + RELAYER_SECRET_KEY in apps/web/.env.local to broadcast sponsored transfers.',
      );
      return;
    }
    setSendNotice(
      `Ready to authorize ${sendAmount} ${sendAsset} to ${shorten(sendRecipient)}. Wire SAC transfer XDR builder after Testnet contract verification.`,
    );
  };

  return (
    <div className="min-h-screen bg-[var(--color-linen)]">
      {/* Top navigation bar — flat, quiet, Duna-faithful */}
      <header className="w-full bg-[var(--color-paper-white)] border-b border-black/[0.04]">
        <div className="mx-auto flex h-[72px] max-w-[1200px] items-center justify-between px-6">
          <Link href="/" className="flex items-center gap-2 text-[var(--color-aubergine-ink)]">
            <BrandMark size={18} />
            <span className="text-[16px] font-medium tracking-[-0.02em]">noklet</span>
          </Link>

          <nav className="hidden items-center gap-7 text-[14px] text-[var(--color-charcoal)] md:flex">
            <a href="#how-it-works" className="hover:text-[var(--color-aubergine-ink)] transition-colors">
              Architecture
            </a>
            <a href="#security" className="hover:text-[var(--color-aubergine-ink)] transition-colors">
              Security limits
            </a>
            <Link href="/prf-test" className="hover:text-[var(--color-aubergine-ink)] transition-colors">
              PRF diagnostic
            </Link>
          </nav>

          <div className="flex items-center gap-3">
            {wallet ? (
              <button onClick={handleSignOut} className="duna-btn-ghost">
                Lock wallet
              </button>
            ) : (
              <button
                onClick={hasSavedPasskey ? handleUnlockWallet : handleCreateWallet}
                disabled={busy}
                className="duna-btn-primary"
              >
                {busy ? 'Opening passkey…' : hasSavedPasskey ? 'Unlock wallet' : 'Create wallet'}
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Hero — single painted sunset watercolor wash fading into Linen canvas */}
      <section className="noklet-hero-wash w-full">
        <div className="mx-auto max-w-[1200px] px-6 pt-20 pb-20 md:pt-28 md:pb-24">
          <div className="mx-auto max-w-[780px] text-center">
            <div className="mb-7 inline-flex items-center gap-2 rounded-full bg-[var(--color-espresso)] px-3.5 py-1.5 text-[12px] text-white">
              <span>Stellar Protocol 30</span>
              <span className="opacity-50">/</span>
              <span>CAP-0087 ML-DSA-65</span>
            </div>

            <h1 className="duna-display text-[48px] text-[var(--color-aubergine-ink)] sm:text-[64px] md:text-[72px]">
              One quantum-resistant wallet across apps.
            </h1>

            <p className="mx-auto mt-6 max-w-[560px] text-[18px] leading-[1.55] text-[var(--color-graphite)]">
              Create once on noklet.me with Face ID, a fingerprint, or your device PIN. Authorize
              Stellar transactions with native ML-DSA-65 verification and zero seed phrases.
            </p>

            <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
              {!wallet ? (
                <>
                  <button
                    onClick={handleCreateWallet}
                    disabled={busy}
                    className="duna-btn-hero"
                  >
                    {busy ? 'Waiting for passkey…' : 'Sign in with noklet'}
                  </button>
                  {hasSavedPasskey && (
                    <button
                      onClick={handleUnlockWallet}
                      disabled={busy}
                      className="duna-btn-ghost px-6 py-4 text-[15px]"
                    >
                      Unlock existing passkey
                    </button>
                  )}
                </>
              ) : (
                <a href="#portfolio" className="duna-btn-hero">
                  Open portfolio
                </a>
              )}
              <Link href="/prf-test" className="duna-btn-ghost px-6 py-4 text-[15px]">
                Run PRF device check
              </Link>
            </div>

            {error && (
              <div className="mx-auto mt-6 max-w-[580px] duna-panel px-5 py-3.5 text-left text-[14px] text-[var(--color-aubergine-ink)] border border-[var(--color-charcoal)]/20">
                {error}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Portfolio workspace — appears immediately when unlocked */}
      {wallet && (
        <section id="portfolio" className="mx-auto max-w-[1200px] px-6 pb-20">
          <div className="duna-card p-6 sm:p-8">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-black/[0.06] pb-6">
              <div>
                <p className="text-[12px] uppercase tracking-[0.06em] text-[var(--color-stone)]">
                  Smart account address · Stellar Testnet
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-3">
                  <code className="font-mono text-[15px] sm:text-[17px] text-[var(--color-aubergine-ink)] break-all">
                    {wallet.address}
                  </code>
                  <button
                    onClick={handleCopyAddress}
                    className="duna-btn-ghost inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px]"
                  >
                    <LineIcon name={copied ? 'check' : 'copy'} size={14} />
                    <span>{copied ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
                <p className="mt-2 text-[13px] text-[var(--color-warm-ash)]">
                  ML-DSA-65 pubkey fingerprint:{' '}
                  <span className="font-mono text-[var(--color-graphite)]">{wallet.fingerprint}</span>
                  {' · '}
                  {wallet.isPreview
                    ? 'Deterministic preview (deploy factory to lock final C-address)'
                    : wallet.deployed
                      ? 'Deployed on Testnet'
                      : 'Not yet deployed on Testnet'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {!wallet.deployed && !wallet.isPreview && (
                  <button onClick={handleDeployAccount} disabled={busy} className="duna-btn-primary">
                    Deploy account (sponsored)
                  </button>
                )}
                {!wallet.isPreview && (
                  <a
                    href={explorerContractUrl(wallet.address)}
                    target="_blank"
                    rel="noreferrer"
                    className="duna-btn-ghost inline-flex items-center gap-1.5"
                  >
                    <span>Explorer</span>
                    <LineIcon name="arrow-up-right" size={14} />
                  </a>
                )}
                <button
                  onClick={handleForgetPasskeyHint}
                  className="duna-btn-ghost text-[var(--color-stone)]"
                >
                  Clear local hint
                </button>
              </div>
            </div>

            {/* Balances */}
            <div className="mt-8 grid gap-6 md:grid-cols-3">
              <div className="duna-panel p-6">
                <p className="text-[13px] text-[var(--color-stone)]">XLM balance (Testnet)</p>
                <p className="mt-2 duna-heading-lg text-[40px] text-[var(--color-aubergine-ink)]">
                  {balances?.xlm ?? '0.00'}
                </p>
                <p className="mt-2 text-[12px] text-[var(--color-warm-ash)]">
                  {balances?.source === 'unconfigured'
                    ? 'Awaiting factory contract deployment'
                    : 'Fees sponsored by relayer'}
                </p>
              </div>

              <div className="duna-panel p-6">
                <p className="text-[13px] text-[var(--color-stone)]">Test USDC balance</p>
                <p className="mt-2 duna-heading-lg text-[40px] text-[var(--color-aubergine-ink)]">
                  {balances?.usdc ?? '0.00'}
                </p>
                <p className="mt-2 text-[12px] text-[var(--color-warm-ash)]">
                  Circle Testnet SAC asset
                </p>
              </div>

              <div className="duna-panel p-6">
                <p className="text-[13px] text-[var(--color-stone)]">On-chain verifier</p>
                <p className="mt-2 duna-subheading text-[20px] text-[var(--color-aubergine-ink)]">
                  ml_dsa_65_verify
                </p>
                <p className="mt-2 text-[12px] text-[var(--color-warm-ash)]">
                  {ML_DSA_65_PUBKEY_BYTES} B key · {ML_DSA_65_SIG_BYTES} B sig · empty context
                </p>
              </div>
            </div>

            {/* Send & Activity */}
            <div className="mt-8 grid gap-6 lg:grid-cols-2">
              <form onSubmit={handleSendSubmit} className="rounded-2xl border border-black/[0.06] p-6">
                <div className="flex items-center gap-2 text-[var(--color-aubergine-ink)]">
                  <LineIcon name="send" size={18} />
                  <h2 className="duna-subheading text-[18px]">Send from noklet</h2>
                </div>
                <p className="mt-1 text-[14px] text-[var(--color-stone)]">
                  Authorize directly from your portfolio without opening a third-party app.
                </p>

                <div className="mt-5 grid gap-4">
                  <div>
                    <label className="mb-1.5 block text-[13px] text-[var(--color-graphite)]">
                      Asset
                    </label>
                    <div className="flex gap-2">
                      {(['USDC', 'XLM'] as const).map((asset) => (
                        <button
                          key={asset}
                          type="button"
                          onClick={() => setSendAsset(asset)}
                          className={sendAsset === asset ? 'duna-btn-primary py-2 px-4 text-[13px]' : 'duna-btn-ghost py-2 px-4 text-[13px]'}
                        >
                          {asset === 'USDC' ? 'Test USDC' : 'XLM'}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-[13px] text-[var(--color-graphite)]">
                      Recipient (G… or C… address)
                    </label>
                    <input
                      type="text"
                      value={sendRecipient}
                      onChange={(e) => setSendRecipient(e.target.value)}
                      placeholder="G..."
                      className="duna-input w-full px-3.5 py-2.5 font-mono text-[14px]"
                    />
                  </div>

                  <div>
                    <label className="mb-1.5 block text-[13px] text-[var(--color-graphite)]">
                      Amount
                    </label>
                    <input
                      type="text"
                      value={sendAmount}
                      onChange={(e) => setSendAmount(e.target.value)}
                      placeholder="1.00"
                      className="duna-input w-full px-3.5 py-2.5"
                    />
                  </div>

                  <button type="submit" className="duna-btn-primary w-full justify-center py-3">
                    Review &amp; sign with passkey
                  </button>

                  {sendNotice && (
                    <p className="duna-panel px-4 py-3 text-[13px] text-[var(--color-graphite)]">
                      {sendNotice}
                    </p>
                  )}
                </div>
              </form>

              <div className="rounded-2xl border border-black/[0.06] p-6">
                <h2 className="duna-subheading text-[18px] text-[var(--color-aubergine-ink)]">
                  Recent activity
                </h2>
                <p className="mt-1 text-[14px] text-[var(--color-stone)]">
                  Confirmed Stellar Testnet transactions for this smart account.
                </p>

                {activity.length === 0 ? (
                  <div className="mt-6 duna-panel p-6 text-[14px] text-[var(--color-warm-ash)]">
                    No on-chain transactions indexed yet. Once the factory contract is deployed and
                    funded, authorizations signed via Demo App A or B appear here with Stellar
                    Expert links.
                  </div>
                ) : (
                  <ul className="mt-4 divide-y divide-black/[0.06]">
                    {activity.map((item) => (
                      <li key={item.id} className="flex items-center justify-between py-3 text-[14px]">
                        <div>
                          <p className="text-[var(--color-aubergine-ink)]">{item.type}</p>
                          <p className="text-[12px] text-[var(--color-stone)]">
                            {item.summary} · {new Date(item.createdAt).toLocaleString()}
                          </p>
                        </div>
                        <a
                          href={explorerTxUrl(item.txHash)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-mono text-[12px] text-[var(--color-graphite)] hover:text-[var(--color-aubergine-ink)]"
                        >
                          {shorten(item.txHash, 6, 4)}
                          <LineIcon name="arrow-up-right" size={13} />
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Three oversized stats (Duna signature stat row) */}
      <section className="mx-auto max-w-[1200px] px-6 py-16 md:py-20">
        <div className="grid gap-10 md:grid-cols-3">
          <div>
            <p className="duna-display text-[56px] text-[var(--color-aubergine-ink)] md:text-[72px]">
              1,952 B
            </p>
            <p className="mt-3 text-[14px] text-[var(--color-stone)]">
              ML-DSA-65 public key stored inside your Soroban smart account
            </p>
          </div>
          <div>
            <p className="duna-display text-[56px] text-[var(--color-aubergine-ink)] md:text-[72px]">
              3,309 B
            </p>
            <p className="mt-3 text-[14px] text-[var(--color-stone)]">
              Post-quantum signature verified natively via Protocol 30 CAP-0087
            </p>
          </div>
          <div>
            <p className="duna-display text-[56px] text-[var(--color-aubergine-ink)] md:text-[72px]">
              0
            </p>
            <p className="mt-3 text-[14px] text-[var(--color-stone)]">
              Browser extensions, seed phrases, or classical fallback signers
            </p>
          </div>
        </div>
      </section>

      {/* Architecture cards */}
      <section id="how-it-works" className="mx-auto max-w-[1200px] px-6 py-12 md:py-20">
        <div className="mb-10 max-w-[620px]">
          <h2 className="duna-heading-lg text-[36px] text-[var(--color-aubergine-ink)] md:text-[44px]">
            Built like Sign in with Google. Verified on Stellar.
          </h2>
        </div>

        <div className="grid gap-6 md:grid-cols-3">
          <article className="duna-card p-8">
            <div className="text-[var(--color-charcoal)]">
              <LineIcon name="key" size={24} />
            </div>
            <h3 className="mt-5 duna-subheading text-[22px] text-[var(--color-aubergine-ink)]">
              Deterministic PRF derivation
            </h3>
            <p className="mt-3 text-[16px] leading-[1.6] text-[var(--color-graphite)]">
              Your passkey evaluates the fixed salt{' '}
              <code className="font-mono text-[13px]">{NOKLET_PRF_SALT_TEXT}</code> to derive a
              32-byte seed and regenerate the exact same ML-DSA-65 keypair on any device.
            </p>
          </article>

          <article className="duna-card p-8">
            <div className="text-[var(--color-charcoal)]">
              <LineIcon name="globe" size={24} />
            </div>
            <h3 className="mt-5 duna-subheading text-[22px] text-[var(--color-aubergine-ink)]">
              Cross-origin popup SDK
            </h3>
            <p className="mt-3 text-[16px] leading-[1.6] text-[var(--color-graphite)]">
              Apps call <code className="font-mono text-[13px]">connect()</code> and{' '}
              <code className="font-mono text-[13px]">signTransaction()</code>. Strict origin
              checks keep secrets strictly inside noklet.me.
            </p>
          </article>

          <article className="duna-card p-8">
            <div className="text-[var(--color-charcoal)]">
              <LineIcon name="shield" size={24} />
            </div>
            <h3 className="mt-5 duna-subheading text-[22px] text-[var(--color-aubergine-ink)]">
              Native Protocol 30 verifier
            </h3>
            <p className="mt-3 text-[16px] leading-[1.6] text-[var(--color-graphite)]">
              <code className="font-mono text-[13px]">__check_auth</code> verifies every 32-byte
              authorization payload using <code className="font-mono text-[13px]">ml_dsa_65_verify</code>{' '}
              with an empty context and zero Ed25519 fallback.
            </p>
          </article>
        </div>
      </section>

      {/* Live deployment status & honest security limits */}
      <section id="security" className="mx-auto max-w-[1200px] px-6 py-12 pb-24">
        <div className="grid gap-6 md:grid-cols-2">
          <div className="duna-card p-8">
            <h2 className="duna-subheading text-[22px] text-[var(--color-aubergine-ink)]">
              Environment readiness
            </h2>
            <p className="mt-2 text-[15px] leading-[1.6] text-[var(--color-graphite)]">
              Honest status of this deployment — nothing is silently faked or mocked.
            </p>
            <dl className="mt-6 space-y-3 text-[14px]">
              <div className="flex items-center justify-between border-b border-black/[0.06] pb-2.5">
                <dt className="text-[var(--color-stone)]">Factory contract (Testnet)</dt>
                <dd className="font-medium text-[var(--color-aubergine-ink)]">
                  {relayStatus?.factoryConfigured ? 'Configured' : 'Pending deploy'}
                </dd>
              </div>
              <div className="flex items-center justify-between border-b border-black/[0.06] pb-2.5">
                <dt className="text-[var(--color-stone)]">Fee-sponsoring relayer</dt>
                <dd className="font-medium text-[var(--color-aubergine-ink)]">
                  {relayStatus?.configured ? relayStatus.relayerMode : 'Pending env keys'}
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-[var(--color-stone)]">Real-device PRF check</dt>
                <dd>
                  <Link href="/prf-test" className="underline underline-offset-4 text-[var(--color-aubergine-ink)]">
                    Open diagnostic
                  </Link>
                </dd>
              </div>
            </dl>
          </div>

          <div className="duna-panel p-8">
            <h2 className="duna-subheading text-[22px] text-[var(--color-aubergine-ink)]">
              Security boundaries (MVP)
            </h2>
            <ul className="mt-4 space-y-3 text-[15px] leading-[1.55] text-[var(--color-graphite)]">
              <li>
                We claim <strong>passkey-unlocked, quantum-resistant transaction authorization</strong>,
                not a fully quantum-proof wallet. Passkey syncing and Stellar’s outer transaction
                envelopes remain classical.
              </li>
              <li>
                The derived ML-DSA-65 secret key exists briefly in popup memory during signing and
                is wiped immediately afterward.
              </li>
              <li>
                Losing the passkey loses access to the wallet. Quantum-resistant recovery, spending
                limits, and key rotation are outside the MVP scope.
              </li>
            </ul>
          </div>
        </div>
      </section>

      <footer className="border-t border-black/[0.06] py-10">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-4 px-6 text-[13px] text-[var(--color-stone)]">
          <div className="flex items-center gap-2 text-[var(--color-aubergine-ink)]">
            <BrandMark size={14} />
            <span className="font-medium">noklet</span>
          </div>
          <p>Built for Stellar Hacks: Full Orbit · Testnet only · Protocol 30 CAP-0087</p>
        </div>
      </footer>
    </div>
  );
}
