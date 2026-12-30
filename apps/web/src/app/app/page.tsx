'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { BrandMark, LineIcon } from '@/components/BrandMark';
import {
  ML_DSA_65_PUBKEY_BYTES,
  ML_DSA_65_SIG_BYTES,
  authenticatePasskeyAndDeriveKey,
  clearSavedCredentialId,
  createPasskeyAndDeriveKey,
  getSavedCredentialId,
} from '@/lib/passkey-prf';
import {
  deriveDeterministicAddress,
  explorerContractUrl,
  explorerTxUrl,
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

function shorten(value: string, head = 8, tail = 6): string {
  if (value.length <= head + tail + 3) return value;
  return `${value.slice(0, head)}…${value.slice(-tail)}`;
}

export default function WalletAppPage() {
  const [wallet, setWallet] = useState<SessionWallet | null>(null);
  const [hasSavedPasskey, setHasSavedPasskey] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const [balances, setBalances] = useState<WalletBalances | null>(null);
  const [activity, setActivity] = useState<WalletActivityItem[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const [sendAsset, setSendAsset] = useState<'XLM' | 'USDC' | 'EURC'>('XLM');
  const [sendRecipient, setSendRecipient] = useState('');
  const [sendAmount, setSendAmount] = useState('');
  const [sendNotice, setSendNotice] = useState<string | null>(null);
  const [sendTxUrl, setSendTxUrl] = useState<string | null>(null);
  const [sendTxHash, setSendTxHash] = useState<string | null>(null);
  const [funding, setFunding] = useState(false);
  const [homeUrl, setHomeUrl] = useState('/');

  useEffect(() => {
    setHasSavedPasskey(Boolean(getSavedCredentialId()));
    if (window.location.hostname.toLowerCase() === 'app.noklet.me') {
      setHomeUrl('https://noklet.me');
    }
  }, []);

  const refreshChainData = useCallback(async (address: string) => {
    if (!isFactoryConfigured()) {
      setBalances({
        xlm: '0.00',
        usdc: '0.00',
        eurc: '0.00',
        deployed: false,
        source: 'unconfigured',
      });
      setActivity([]);
      return;
    }

    setRefreshing(true);
    try {
      const res = await fetch(`/api/relay?address=${encodeURIComponent(address)}`, {
        cache: 'no-store',
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.ok) {
          setBalances({
            xlm: typeof data.xlm === 'string' ? data.xlm : '0.00',
            usdc: typeof data.usdc === 'string' ? data.usdc : '0.00',
            eurc: typeof data.eurc === 'string' ? data.eurc : '0.00',
            deployed: Boolean(data.deployed),
            source: 'sac-rpc',
          });
          setActivity(Array.isArray(data.events) ? data.events : []);
          setWallet((prev) =>
            prev && prev.address === address ? { ...prev, deployed: Boolean(data.deployed) } : prev,
          );
          return;
        }
      }
    } catch {
      // Leave previous state intact on transient RPC failure.
    } finally {
      setRefreshing(false);
    }
  }, []);

  const handleCreateWallet = async () => {
    setBusy(true);
    setError(null);
    try {
      const { identity } = await createPasskeyAndDeriveKey('noklet wallet');
      try {
        const derived = deriveDeterministicAddress(identity.publicKey);
        setWallet({
          address: derived.address,
          publicKeyHex: identity.publicKeyHex,
          fingerprint: identity.fingerprint,
          saltHex: derived.saltHex,
          isPreview: derived.isPreview,
          deployed: false,
        });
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
      const { identity } = await authenticatePasskeyAndDeriveKey();
      try {
        const derived = deriveDeterministicAddress(identity.publicKey);
        setWallet({
          address: derived.address,
          publicKeyHex: identity.publicKeyHex,
          fingerprint: identity.fingerprint,
          saltHex: derived.saltHex,
          isPreview: derived.isPreview,
          deployed: false,
        });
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
      const nextAddress = json.address || wallet.address;
      setWallet((prev) => (prev ? { ...prev, deployed: true, address: nextAddress } : prev));
      await refreshChainData(nextAddress);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Deployment request failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleFundAccount = async () => {
    if (!wallet || !wallet.deployed) return;
    setFunding(true);
    setError(null);
    setSendNotice(null);
    try {
      const res = await fetch('/api/relay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'fund', to: wallet.address, amount: '10' }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setError(json.error || 'Failed to fund Testnet XLM.');
        return;
      }
      setSendNotice(`Funded 10 Testnet XLM to ${shorten(wallet.address)}.`);
      setSendTxHash(json.txHash ?? null);
      setSendTxUrl(json.explorerUrl ?? null);
      await refreshChainData(wallet.address);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Funding request failed.');
    } finally {
      setFunding(false);
    }
  };

  const handleSendSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSendNotice(null);
    setSendTxUrl(null);
    setSendTxHash(null);
    setError(null);
    if (!wallet) return;
    if (!sendRecipient.trim() || !sendAmount.trim()) {
      setSendNotice('Enter both a recipient address and an amount.');
      return;
    }
    if (!isFactoryConfigured()) {
      setSendNotice(
        'Testnet factory contract is not configured yet. Set NEXT_PUBLIC_FACTORY_CONTRACT_ID and RELAYER_SECRET_KEY in your environment.',
      );
      return;
    }
    if (!wallet.deployed) {
      setSendNotice('Deploy your smart account first (click "Deploy account (sponsored)").');
      return;
    }

    setBusy(true);
    try {
      setSendNotice('Preparing Soroban SAC transfer & computing 32-byte auth payload…');
      const prepRes = await fetch('/api/relay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'prepare',
          from: wallet.address,
          to: sendRecipient.trim(),
          amount: sendAmount.trim(),
          asset: sendAsset,
        }),
      });
      const prepJson = await prepRes.json();
      if (!prepRes.ok || !prepJson.ok) {
        setSendNotice(prepJson.error || 'Could not prepare transfer.');
        return;
      }

      setSendNotice('Unlock with your passkey to sign with ML-DSA-65…');
      const { identity } = await authenticatePasskeyAndDeriveKey();
      let signatureHex = '';
      try {
        const { hexToBytes, signMlDsa65, bytesToHex } = await import('@/lib/passkey-prf');
        const payloadBytes = hexToBytes(prepJson.payloadHex);
        const sig = signMlDsa65(payloadBytes, identity.secretKey);
        signatureHex = bytesToHex(sig);
      } finally {
        identity.wipe();
      }

      setSendNotice('Verifying ML-DSA-65 signature on Testnet and sponsoring fees…');
      const submitRes = await fetch('/api/relay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'submit',
          xdr: prepJson.preparedXdr,
          signatureHex,
          authIndex: prepJson.authIndex,
        }),
      });
      const submitJson = await submitRes.json();
      if (!submitRes.ok || !submitJson.ok) {
        setSendNotice(submitJson.error || 'Transaction failed on-chain verification.');
        return;
      }

      setSendNotice(`Sent ${sendAmount.trim()} ${sendAsset} — verified natively via ml_dsa_65_verify.`);
      setSendTxHash(submitJson.txHash ?? null);
      setSendTxUrl(submitJson.explorerUrl ?? null);
      setSendAmount('');
      await refreshChainData(wallet.address);
    } catch (err) {
      setSendNotice(err instanceof Error ? err.message : 'Transfer failed.');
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
      // Ignore clipboard errors
    }
  };

  const handleSignOut = () => {
    setWallet(null);
    setBalances(null);
    setActivity([]);
    setSendNotice(null);
    setSendTxUrl(null);
    setSendTxHash(null);
    setError(null);
  };

  const handleForgetPasskeyHint = () => {
    clearSavedCredentialId();
    setHasSavedPasskey(false);
    handleSignOut();
  };

  return (
    <div className="min-h-screen bg-[var(--color-linen)]">
      <header className="w-full bg-[var(--color-paper-white)] border-b border-black/[0.04]">
        <div className="mx-auto flex h-[72px] max-w-[1200px] items-center justify-between px-6">
          <div className="flex items-center gap-3">
            <a href={homeUrl} className="flex items-center gap-2 text-[var(--color-aubergine-ink)]">
              <BrandMark size={18} />
              <span className="text-[16px] font-medium tracking-[-0.02em]">noklet</span>
            </a>
            <span className="rounded-full bg-[var(--color-bone)] px-2.5 py-0.5 text-[11px] text-[var(--color-graphite)]">
              Wallet · Testnet
            </span>
          </div>

          <div className="flex items-center gap-3">
            <Link href="/docs" className="hidden text-[14px] text-[var(--color-charcoal)] hover:text-[var(--color-aubergine-ink)] sm:inline">
              Docs
            </Link>
            <Link href="/prf-test" className="hidden text-[14px] text-[var(--color-charcoal)] hover:text-[var(--color-aubergine-ink)] sm:inline">
              PRF diagnostic
            </Link>
            <a href={homeUrl} className="duna-btn-ghost">
              Home
            </a>
            {wallet && (
              <button onClick={handleSignOut} className="duna-btn-primary">
                Lock wallet
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1200px] px-6 py-12 md:py-16">
        {!wallet ? (
          <div className="mx-auto max-w-[520px] duna-card p-8 text-center">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-[var(--color-bone)] text-[var(--color-aubergine-ink)]">
              <LineIcon name="key" size={20} />
            </div>
            <h1 className="mt-5 duna-heading text-[32px] text-[var(--color-aubergine-ink)]">
              Open your noklet wallet
            </h1>
            <p className="mt-3 text-[15px] leading-[1.6] text-[var(--color-graphite)]">
              Sign in with your passkey to view balances, inspect live Soroban activity, fund
              Testnet XLM, or send ML-DSA-65 authorized transfers.
            </p>

            {error && (
              <div className="mt-5 duna-panel border border-[var(--color-charcoal)]/20 px-4 py-3 text-left text-[13px] text-[var(--color-aubergine-ink)]">
                {error}
              </div>
            )}

            <div className="mt-7 space-y-2.5">
              {hasSavedPasskey ? (
                <>
                  <button
                    onClick={handleUnlockWallet}
                    disabled={busy}
                    className="duna-btn-primary w-full py-3"
                  >
                    {busy ? 'Waiting for passkey…' : 'Unlock with passkey'}
                  </button>
                  <button
                    onClick={handleCreateWallet}
                    disabled={busy}
                    className="duna-btn-ghost w-full py-2.5"
                  >
                    Create a new passkey wallet
                  </button>
                </>
              ) : (
                <>
                  <button
                    onClick={handleCreateWallet}
                    disabled={busy}
                    className="duna-btn-primary w-full py-3"
                  >
                    {busy ? 'Creating passkey…' : 'Create passkey wallet'}
                  </button>
                  <button
                    onClick={handleUnlockWallet}
                    disabled={busy}
                    className="duna-btn-ghost w-full py-2.5"
                  >
                    Unlock existing passkey
                  </button>
                </>
              )}
            </div>
          </div>
        ) : (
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
                    ? 'Deterministic preview (factory not configured)'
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
                {wallet.deployed && !wallet.isPreview && (
                  <button
                    onClick={handleFundAccount}
                    disabled={funding || busy}
                    className="duna-btn-ghost"
                  >
                    {funding ? 'Funding…' : 'Fund 10 Testnet XLM'}
                  </button>
                )}
                <button
                  onClick={() => refreshChainData(wallet.address)}
                  disabled={refreshing}
                  className="duna-btn-ghost"
                >
                  {refreshing ? 'Refreshing…' : 'Refresh'}
                </button>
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

            {error && (
              <div className="mt-5 duna-panel border border-[var(--color-charcoal)]/20 px-4 py-3 text-[13px] text-[var(--color-aubergine-ink)]">
                {error}
              </div>
            )}

            <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="duna-panel p-6">
                <p className="text-[13px] text-[var(--color-stone)]">XLM balance (Testnet)</p>
                <p className="mt-2 duna-heading-lg text-[36px] text-[var(--color-aubergine-ink)]">
                  {balances?.xlm ?? '0.00'}
                </p>
                <p className="mt-2 text-[12px] text-[var(--color-warm-ash)]">
                  {balances?.source === 'sac-rpc'
                    ? 'Live Soroban SAC balance'
                    : balances?.source === 'unconfigured'
                      ? 'Awaiting factory contract deployment'
                      : 'Fees sponsored by relayer'}
                </p>
              </div>

              <div className="duna-panel p-6">
                <p className="text-[13px] text-[var(--color-stone)]">Test USDC balance</p>
                <p className="mt-2 duna-heading-lg text-[36px] text-[var(--color-aubergine-ink)]">
                  {balances?.usdc ?? '0.00'}
                </p>
                <p className="mt-2 text-[12px] text-[var(--color-warm-ash)]">
                  Circle Testnet SAC asset
                </p>
              </div>

              <div className="duna-panel p-6">
                <p className="text-[13px] text-[var(--color-stone)]">Test EURC balance</p>
                <p className="mt-2 duna-heading-lg text-[36px] text-[var(--color-aubergine-ink)]">
                  {balances?.eurc ?? '0.00'}
                </p>
                <p className="mt-2 text-[12px] text-[var(--color-warm-ash)]">
                  Circle Testnet SAC asset
                </p>
              </div>

              <div className="duna-panel p-6">
                <p className="text-[13px] text-[var(--color-stone)]">On-chain verifier</p>
                <p className="mt-2 duna-subheading text-[19px] text-[var(--color-aubergine-ink)]">
                  ml_dsa_65_verify
                </p>
                <p className="mt-2 text-[12px] text-[var(--color-warm-ash)]">
                  {ML_DSA_65_PUBKEY_BYTES} B key · {ML_DSA_65_SIG_BYTES} B sig
                </p>
              </div>
            </div>

            <div className="mt-8 grid gap-6 lg:grid-cols-2">
              <form onSubmit={handleSendSubmit} className="rounded-2xl border border-black/[0.06] p-6">
                <div className="flex items-center gap-2 text-[var(--color-aubergine-ink)]">
                  <LineIcon name="send" size={18} />
                  <h2 className="duna-subheading text-[18px]">Send from noklet</h2>
                </div>
                <p className="mt-1 text-[14px] text-[var(--color-stone)]">
                  Authorize directly from your wallet with ML-DSA-65 and sponsored fees.
                </p>

                <div className="mt-5 grid gap-4">
                  <div>
                    <label className="mb-1.5 block text-[13px] text-[var(--color-graphite)]">
                      Asset
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {(['XLM', 'USDC', 'EURC'] as const).map((asset) => (
                        <button
                          key={asset}
                          type="button"
                          onClick={() => setSendAsset(asset)}
                          className={
                            sendAsset === asset
                              ? 'duna-btn-primary py-2 px-4 text-[13px]'
                              : 'duna-btn-ghost py-2 px-4 text-[13px]'
                          }
                        >
                          {asset === 'XLM' ? 'XLM' : `Test ${asset}`}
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

                  <button
                    type="submit"
                    disabled={busy}
                    className="duna-btn-primary w-full justify-center py-3"
                  >
                    {busy ? 'Authorizing…' : 'Review & sign with passkey'}
                  </button>

                  {sendNotice && (
                    <div className="duna-panel px-4 py-3 text-[13px] text-[var(--color-graphite)] space-y-1.5">
                      <p>{sendNotice}</p>
                      {sendTxUrl && sendTxHash && (
                        <a
                          href={sendTxUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-mono text-[12px] text-[var(--color-aubergine-ink)] underline underline-offset-4"
                        >
                          <span>{shorten(sendTxHash, 10, 6)}</span>
                          <LineIcon name="arrow-up-right" size={12} />
                        </a>
                      )}
                    </div>
                  )}
                </div>
              </form>

              <div className="rounded-2xl border border-black/[0.06] p-6">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="duna-subheading text-[18px] text-[var(--color-aubergine-ink)]">
                      Recent activity
                    </h2>
                    <p className="mt-1 text-[14px] text-[var(--color-stone)]">
                      Live Soroban SAC transfer events indexed via <code className="font-mono text-[12px]">getEvents</code>.
                    </p>
                  </div>
                </div>

                {activity.length === 0 ? (
                  <div className="mt-6 duna-panel p-6 text-[14px] text-[var(--color-warm-ash)]">
                    No recent SAC transfer events found in the current Testnet RPC window (last
                    10,000 ledgers). Fund or send a transfer to see live activity appear here.
                  </div>
                ) : (
                  <ul className="mt-4 divide-y divide-black/[0.06]">
                    {activity.map((item) => (
                      <li key={item.id} className="flex items-center justify-between gap-3 py-3 text-[14px]">
                        <div className="min-w-0">
                          <p className="font-medium text-[var(--color-aubergine-ink)]">{item.type}</p>
                          <p className="text-[12px] text-[var(--color-stone)] truncate">
                            {item.summary}
                            {item.createdAt ? ` · ${new Date(item.createdAt).toLocaleString()}` : ''}
                          </p>
                        </div>
                        <a
                          href={explorerTxUrl(item.txHash)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex shrink-0 items-center gap-1 font-mono text-[12px] text-[var(--color-graphite)] hover:text-[var(--color-aubergine-ink)]"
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
        )}
      </main>
    </div>
  );
}
