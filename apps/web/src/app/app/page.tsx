'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BrandMark, LineIcon } from '@/components/BrandMark';
import { ActivityView } from '@/components/wallet/ActivityView';
import { AssetDetailModal } from '@/components/wallet/AssetDetailModal';
import { ReceiveModal } from '@/components/wallet/ReceiveModal';
import { SendModal } from '@/components/wallet/SendModal';
import { SettingsView } from '@/components/wallet/SettingsView';
import { TxDetailModal } from '@/components/wallet/TxDetailModal';
import {
  ASSET_META,
  formatAssetAmount,
  formatTime,
  parseActivityFields,
  shortenAddress,
  statusBadgeClasses,
  type SessionWallet,
  type SupportedAsset,
  type WalletTab,
} from '@/components/wallet/types';
import { AssetBadge, WalletIcon } from '@/components/wallet/WalletIcons';
import {
  authenticatePasskeyAndDeriveKey,
  clearSavedCredentialId,
  createPasskeyAndDeriveKey,
  getSavedCredentialId,
} from '@/lib/passkey-prf';
import {
  deriveDeterministicAddress,
  isFactoryConfigured,
  type WalletActivityItem,
  type WalletBalances,
} from '@/lib/stellar';

const NAV_ITEMS: { id: WalletTab; label: string; icon: 'wallet' | 'activity' | 'settings' }[] = [
  { id: 'wallet', label: 'Wallet', icon: 'wallet' },
  { id: 'activity', label: 'Activity', icon: 'activity' },
  { id: 'settings', label: 'Settings', icon: 'settings' },
];

export default function WalletAppPage() {
  const [wallet, setWallet] = useState<SessionWallet | null>(null);
  const [hasSavedPasskey, setHasSavedPasskey] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [tab, setTab] = useState<WalletTab>('wallet');
  const [balances, setBalances] = useState<WalletBalances | null>(null);
  const [activity, setActivity] = useState<WalletActivityItem[]>([]);
  const [pendingTxs, setPendingTxs] = useState<WalletActivityItem[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [funding, setFunding] = useState(false);

  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [copiedMenuAddr, setCopiedMenuAddr] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement | null>(null);

  const [sendModalOpen, setSendModalOpen] = useState(false);
  const [sendInitialAsset, setSendInitialAsset] = useState<SupportedAsset | undefined>(undefined);
  const [receiveModalOpen, setReceiveModalOpen] = useState(false);
  const [selectedAsset, setSelectedAsset] = useState<SupportedAsset | null>(null);
  const [selectedTx, setSelectedTx] = useState<WalletActivityItem | null>(null);

  const [homeUrl, setHomeUrl] = useState('/');

  useEffect(() => {
    setHasSavedPasskey(Boolean(getSavedCredentialId()));
    if (window.location.hostname.toLowerCase() === 'app.noklet.me') {
      setHomeUrl('https://noklet.me');
    }
  }, []);

  useEffect(() => {
    if (!accountMenuOpen) return;
    const handleOutsideClick = (e: MouseEvent) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAccountMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [accountMenuOpen]);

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

  const combinedActivity = useMemo(() => {
    return [...pendingTxs, ...activity];
  }, [pendingTxs, activity]);

  const recentActivity = useMemo(() => combinedActivity.slice(0, 4), [combinedActivity]);

  const balanceForAsset = (code: SupportedAsset): string => {
    if (!balances) return '0.00';
    if (code === 'USDC') return balances.usdc;
    if (code === 'EURC') return balances.eurc;
    return balances.xlm;
  };

  const latestTxForAsset = (code: SupportedAsset): string | null => {
    const match = combinedActivity.find((item) => {
      const parsed = parseActivityFields(item);
      return parsed.asset === code && !item.txHash.startsWith('pending-');
    });
    return match ? match.txHash : null;
  };

  const xlmNumeric = Number.parseFloat(balances?.xlm ?? '0') || 0;

  const handleCreateWallet = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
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
        setTab('wallet');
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
    setNotice(null);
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
        setTab('wallet');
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
    setNotice(null);
    try {
      const res = await fetch('/api/relay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'deploy', publicKeyHex: wallet.publicKeyHex }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setError(json.error || 'Wallet activation failed.');
        return;
      }
      const nextAddress = json.address || wallet.address;
      setWallet((prev) => (prev ? { ...prev, deployed: true, address: nextAddress } : prev));
      setNotice('Your wallet is now active on Stellar Testnet.');
      await refreshChainData(nextAddress);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Activation request failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleFundAccount = async () => {
    if (!wallet || !wallet.deployed) return;
    setFunding(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/relay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'fund', to: wallet.address, amount: '10' }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setError(json.error || 'Could not request test XLM.');
        return;
      }
      setNotice('Added 10 test XLM to your wallet.');
      await refreshChainData(wallet.address);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Funding request failed.');
    } finally {
      setFunding(false);
    }
  };

  const handleSignOut = () => {
    setAccountMenuOpen(false);
    setSendModalOpen(false);
    setReceiveModalOpen(false);
    setSelectedAsset(null);
    setSelectedTx(null);
    setWallet(null);
    setBalances(null);
    setActivity([]);
    setPendingTxs([]);
    setError(null);
    setNotice(null);
  };

  const handleForgetPasskeyHint = () => {
    clearSavedCredentialId();
    setHasSavedPasskey(false);
    handleSignOut();
  };

  const handleCopyMenuAddress = async () => {
    if (!wallet) return;
    try {
      await navigator.clipboard.writeText(wallet.address);
      setCopiedMenuAddr(true);
      setTimeout(() => setCopiedMenuAddr(false), 1600);
    } catch {
      // Ignore clipboard failures
    }
  };

  const openSend = (asset?: SupportedAsset) => {
    setSelectedAsset(null);
    setSendInitialAsset(asset);
    setSendModalOpen(true);
  };

  const openReceive = () => {
    setSelectedAsset(null);
    setReceiveModalOpen(true);
  };

  if (!wallet) {
    return (
      <div className="flex min-h-[100dvh] flex-col bg-[var(--color-linen)]">
        <header className="w-full px-6 py-5">
          <div className="mx-auto flex max-w-[960px] items-center justify-between">
            <a href={homeUrl} className="flex items-center gap-2 text-[var(--color-aubergine-ink)]">
              <BrandMark size={18} />
              <span className="text-[16px] font-medium tracking-[-0.02em]">noklet</span>
            </a>
            <span className="rounded-full bg-[var(--color-bone)] px-3 py-1 text-[12px] text-[var(--color-graphite)]">
              Stellar Testnet
            </span>
          </div>
        </header>

        <main className="flex flex-1 items-center justify-center px-6 pb-16 pt-4">
          <div className="w-full max-w-[440px] duna-card p-8 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--color-bone)] text-[var(--color-aubergine-ink)]">
              <LineIcon name="key" size={20} />
            </div>
            <h1 className="mt-5 duna-heading text-[30px] text-[var(--color-aubergine-ink)]">
              Open your wallet
            </h1>
            <p className="mt-2.5 text-[15px] leading-[1.6] text-[var(--color-graphite)]">
              Sign in with your passkey to view balances, send or receive assets, and check recent
              activity.
            </p>

            {error && (
              <div className="mt-5 rounded-xl border border-[var(--color-charcoal)]/15 bg-[var(--color-bone)] px-4 py-3 text-left text-[13px] text-[var(--color-aubergine-ink)]">
                {error}
              </div>
            )}

            <div className="mt-7 space-y-2.5">
              {hasSavedPasskey ? (
                <>
                  <button
                    type="button"
                    onClick={handleUnlockWallet}
                    disabled={busy}
                    className="duna-btn-primary w-full py-3"
                  >
                    {busy ? 'Waiting for passkey…' : 'Unlock with passkey'}
                  </button>
                  <button
                    type="button"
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
                    type="button"
                    onClick={handleCreateWallet}
                    disabled={busy}
                    className="duna-btn-primary w-full py-3"
                  >
                    {busy ? 'Creating passkey…' : 'Create passkey wallet'}
                  </button>
                  <button
                    type="button"
                    onClick={handleUnlockWallet}
                    disabled={busy}
                    className="duna-btn-ghost w-full py-2.5"
                  >
                    Unlock with passkey
                  </button>
                </>
              )}
            </div>

            <p className="mt-6 text-[12px] text-[var(--color-warm-ash)]">
              Connected to Stellar Testnet. Test tokens have no real-world value.
            </p>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="flex min-h-[100dvh] bg-[var(--color-linen)]">
      {/* Desktop sidebar */}
      <aside className="hidden md:flex md:w-[248px] md:shrink-0 md:flex-col md:justify-between md:border-r md:border-black/[0.06] md:bg-[var(--color-paper-white)] md:px-4 md:py-6 md:sticky md:top-0 md:h-screen">
        <div>
          <div className="px-2">
            <a href={homeUrl} className="inline-flex items-center gap-2 text-[var(--color-aubergine-ink)]">
              <BrandMark size={18} />
              <span className="text-[16px] font-medium tracking-[-0.02em]">noklet</span>
            </a>
            <div className="mt-2.5">
              <span className="inline-flex items-center rounded-full bg-[var(--color-bone)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--color-graphite)]">
                Stellar Testnet
              </span>
            </div>
          </div>

          <nav className="mt-8 space-y-1" aria-label="Wallet navigation">
            {NAV_ITEMS.map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-[14px] transition-colors ${
                    active
                      ? 'bg-[var(--color-bone)] font-medium text-[var(--color-aubergine-ink)]'
                      : 'text-[var(--color-graphite)] hover:bg-[var(--color-linen)] hover:text-[var(--color-aubergine-ink)]'
                  }`}
                  aria-current={active ? 'page' : undefined}
                >
                  <WalletIcon name={item.icon} size={18} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Account control at bottom of sidebar */}
        <div className="relative" ref={accountMenuRef}>
          {accountMenuOpen && (
            <div
              className="absolute bottom-full left-0 right-0 mb-2 overflow-hidden rounded-2xl border border-black/[0.08] bg-[var(--color-paper-white)] p-1.5 shadow-lg"
              role="menu"
            >
              <button
                type="button"
                role="menuitem"
                onClick={handleCopyMenuAddress}
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] text-[var(--color-aubergine-ink)] hover:bg-[var(--color-linen)]"
              >
                <WalletIcon name={copiedMenuAddr ? 'check' : 'copy'} size={15} />
                <span>{copiedMenuAddr ? 'Address copied' : 'Copy address'}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setAccountMenuOpen(false);
                  setTab('settings');
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] text-[var(--color-aubergine-ink)] hover:bg-[var(--color-linen)]"
              >
                <WalletIcon name="settings" size={15} />
                <span>Settings</span>
              </button>
              <div className="my-1 border-t border-black/[0.06]" />
              <button
                type="button"
                role="menuitem"
                onClick={handleSignOut}
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] text-[var(--color-espresso)] hover:bg-[var(--color-linen)]"
              >
                <WalletIcon name="logout" size={15} />
                <span>Sign out</span>
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setAccountMenuOpen((open) => !open)}
            className="flex w-full items-center justify-between gap-2 rounded-xl border border-black/[0.06] bg-[var(--color-linen)] px-3 py-2.5 text-left transition-colors hover:bg-[var(--color-bone)]"
            aria-expanded={accountMenuOpen}
            aria-haspopup="menu"
          >
            <div className="min-w-0">
              <p className="text-[13px] font-medium text-[var(--color-aubergine-ink)]">My wallet</p>
              <p className="truncate font-mono text-[11px] text-[var(--color-stone)]">
                {shortenAddress(wallet.address, 6, 4)}
              </p>
            </div>
            <WalletIcon
              name="chevron-down"
              size={15}
              className={`text-[var(--color-stone)] transition-transform ${
                accountMenuOpen ? 'rotate-180' : ''
              }`}
            />
          </button>
        </div>
      </aside>

      {/* Main content area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile top header */}
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-black/[0.05] bg-[var(--color-paper-white)]/95 px-4 backdrop-blur-sm md:hidden">
          <a href={homeUrl} className="inline-flex items-center gap-2 text-[var(--color-aubergine-ink)]">
            <BrandMark size={17} />
            <span className="text-[15px] font-medium tracking-[-0.02em]">noklet</span>
          </a>
          <span className="rounded-full bg-[var(--color-bone)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--color-graphite)]">
            Testnet
          </span>
        </header>

        <main className="mx-auto w-full max-w-[720px] flex-1 px-4 pb-24 pt-6 sm:px-6 md:px-10 md:py-10">
          {error && (
            <div className="mb-5 flex items-start justify-between gap-3 rounded-2xl border border-[var(--color-charcoal)]/15 bg-[var(--color-paper-white)] px-4 py-3 text-[13px] text-[var(--color-aubergine-ink)] shadow-sm">
              <p>{error}</p>
              <button
                type="button"
                onClick={() => setError(null)}
                className="shrink-0 text-[var(--color-stone)] hover:text-[var(--color-aubergine-ink)]"
                aria-label="Dismiss error"
              >
                <WalletIcon name="x" size={16} />
              </button>
            </div>
          )}

          {notice && (
            <div className="mb-5 flex items-start justify-between gap-3 rounded-2xl bg-[var(--color-bone)] px-4 py-3 text-[13px] text-[var(--color-aubergine-ink)]">
              <p>{notice}</p>
              <button
                type="button"
                onClick={() => setNotice(null)}
                className="shrink-0 text-[var(--color-stone)] hover:text-[var(--color-aubergine-ink)]"
                aria-label="Dismiss message"
              >
                <WalletIcon name="x" size={16} />
              </button>
            </div>
          )}

          {tab === 'wallet' && (
            <div className="space-y-8">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h1 className="duna-heading text-[28px] text-[var(--color-aubergine-ink)]">
                    Wallet
                  </h1>
                  <p className="mt-1 text-[14px] text-[var(--color-stone)]">
                    My Stellar wallet ·{' '}
                    <span className="font-mono text-[13px] text-[var(--color-graphite)]">
                      {shortenAddress(wallet.address, 6, 4)}
                    </span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => refreshChainData(wallet.address)}
                  disabled={refreshing}
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-black/[0.08] bg-[var(--color-paper-white)] text-[var(--color-graphite)] hover:text-[var(--color-aubergine-ink)] disabled:opacity-50"
                  aria-label="Refresh balances"
                  title="Refresh balances"
                >
                  <WalletIcon name="refresh" size={16} className={refreshing ? 'animate-spin' : ''} />
                </button>
              </div>

              {/* Balance overview card */}
              <section className="duna-card p-6 sm:p-7">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[13px] text-[var(--color-stone)]">XLM balance</p>
                  <span className="rounded-full bg-[var(--color-bone)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--color-graphite)]">
                    Testnet
                  </span>
                </div>

                <p className="mt-2 duna-heading-lg text-[44px] sm:text-[52px] text-[var(--color-aubergine-ink)]">
                  {formatAssetAmount(balances?.xlm ?? '0.00')}{' '}
                  <span className="text-[22px] sm:text-[26px] font-normal text-[var(--color-graphite)]">
                    XLM
                  </span>
                </p>

                <p className="mt-2 text-[12px] text-[var(--color-warm-ash)]">
                  Stellar Testnet · Test tokens have no real-world value
                </p>

                <div className="mt-6 flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    onClick={() => openSend()}
                    className="duna-btn-primary gap-2 px-6 py-3"
                  >
                    <WalletIcon name="arrow-up" size={16} />
                    <span>Send</span>
                  </button>
                  <button
                    type="button"
                    onClick={openReceive}
                    className="duna-btn-ghost gap-2 px-6 py-3"
                  >
                    <WalletIcon name="arrow-down" size={16} />
                    <span>Receive</span>
                  </button>

                  {!wallet.deployed && !wallet.isPreview && (
                    <button
                      type="button"
                      onClick={handleDeployAccount}
                      disabled={busy}
                      className="duna-btn-ghost px-5 py-3 text-[14px]"
                    >
                      {busy ? 'Activating…' : 'Activate wallet'}
                    </button>
                  )}

                  {wallet.deployed && !wallet.isPreview && xlmNumeric < 5 && (
                    <button
                      type="button"
                      onClick={handleFundAccount}
                      disabled={funding || busy}
                      className="duna-btn-ghost px-5 py-3 text-[14px]"
                    >
                      {funding ? 'Requesting…' : 'Get test XLM'}
                    </button>
                  )}
                </div>
              </section>

              {/* Asset holdings */}
              <section>
                <div className="mb-3 flex items-baseline justify-between">
                  <h2 className="duna-subheading text-[17px] text-[var(--color-aubergine-ink)]">
                    Your assets
                  </h2>
                  <span className="text-[13px] text-[var(--color-stone)]">3 assets</span>
                </div>

                <div className="duna-card divide-y divide-black/[0.06] overflow-hidden">
                  {(['XLM', 'USDC', 'EURC'] as SupportedAsset[]).map((code) => {
                    const meta = ASSET_META[code];
                    const bal = balanceForAsset(code);
                    return (
                      <button
                        key={code}
                        type="button"
                        onClick={() => setSelectedAsset(code)}
                        className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left transition-colors hover:bg-[var(--color-linen)]"
                      >
                        <div className="flex min-w-0 items-center gap-3.5">
                          <AssetBadge asset={code} size={38} />
                          <div className="min-w-0">
                            <p className="truncate text-[15px] font-medium text-[var(--color-aubergine-ink)]">
                              {meta.name}
                            </p>
                            <p className="text-[13px] text-[var(--color-stone)]">{code}</p>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-2.5 text-right">
                          <div>
                            <p className="text-[15px] font-medium text-[var(--color-aubergine-ink)]">
                              {formatAssetAmount(bal)} {code}
                            </p>
                            <p className="text-[12px] text-[var(--color-warm-ash)]">Testnet</p>
                          </div>
                          <WalletIcon
                            name="chevron-right"
                            size={16}
                            className="text-[var(--color-stone)]"
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Recent activity */}
              <section>
                <div className="mb-3 flex items-baseline justify-between">
                  <h2 className="duna-subheading text-[17px] text-[var(--color-aubergine-ink)]">
                    Recent activity
                  </h2>
                  <button
                    type="button"
                    onClick={() => setTab('activity')}
                    className="text-[13px] font-medium text-[var(--color-graphite)] hover:text-[var(--color-aubergine-ink)]"
                  >
                    See all
                  </button>
                </div>

                {recentActivity.length === 0 ? (
                  <div className="duna-card p-6 text-center">
                    <p className="text-[14px] text-[var(--color-warm-ash)]">
                      No recent activity yet. Your sent and received payments will appear here.
                    </p>
                  </div>
                ) : (
                  <div className="duna-card divide-y divide-black/[0.06] overflow-hidden">
                    {recentActivity.map((item) => {
                      const { direction, asset, amount, status, counterparty } =
                        parseActivityFields(item);
                      const time = formatTime(item.createdAt);
                      const sub = counterparty
                        ? `${direction === 'Sent' ? 'To' : 'From'} ${shortenAddress(counterparty)}${time ? ` · ${time}` : ''}`
                        : item.summary;

                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setSelectedTx(item)}
                          className="flex w-full items-center justify-between gap-4 px-5 py-3.5 text-left transition-colors hover:bg-[var(--color-linen)]"
                        >
                          <div className="flex min-w-0 items-center gap-3.5">
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--color-bone)] text-[var(--color-aubergine-ink)]">
                              <WalletIcon
                                name={direction === 'Sent' ? 'arrow-up' : 'arrow-down'}
                                size={16}
                              />
                            </span>
                            <div className="min-w-0">
                              <p className="truncate text-[14px] font-medium text-[var(--color-aubergine-ink)]">
                                {direction} {asset}
                              </p>
                              <p className="truncate text-[12px] text-[var(--color-stone)]">{sub}</p>
                            </div>
                          </div>

                          <div className="shrink-0 text-right">
                            <p className="text-[14px] font-medium text-[var(--color-aubergine-ink)]">
                              {direction === 'Sent' ? '-' : '+'}
                              {amount} {asset}
                            </p>
                            <span
                              className={`mt-1 inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ${statusBadgeClasses(status)}`}
                            >
                              {status}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          )}

          {tab === 'activity' && (
            <ActivityView
              items={combinedActivity}
              loading={refreshing}
              onRefresh={() => refreshChainData(wallet.address)}
              onSelect={(item) => setSelectedTx(item)}
            />
          )}

          {tab === 'settings' && (
            <SettingsView
              wallet={wallet}
              busy={busy}
              funding={funding}
              onDeploy={handleDeployAccount}
              onFund={handleFundAccount}
              onForgetPasskeyHint={handleForgetPasskeyHint}
              onSignOut={handleSignOut}
            />
          )}
        </main>
      </div>

      {/* Mobile bottom navigation */}
      <nav
        className="fixed bottom-0 left-0 right-0 z-20 flex border-t border-black/[0.06] bg-[var(--color-paper-white)]/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-sm md:hidden"
        aria-label="Mobile wallet navigation"
      >
        {NAV_ITEMS.map((item) => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`flex flex-1 flex-col items-center gap-1 py-2.5 text-[11px] transition-colors ${
                active
                  ? 'font-medium text-[var(--color-aubergine-ink)]'
                  : 'text-[var(--color-stone)]'
              }`}
              aria-current={active ? 'page' : undefined}
            >
              <WalletIcon name={item.icon} size={19} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Modals */}
      {sendModalOpen && (
        <SendModal
          wallet={wallet}
          balances={balances}
          initialAsset={sendInitialAsset}
          onClose={() => {
            setSendModalOpen(false);
            setSendInitialAsset(undefined);
          }}
          onPendingTx={(tx) => setPendingTxs((prev) => [tx, ...prev])}
          onConfirmedTx={(pendingId) => {
            setPendingTxs((prev) => prev.filter((item) => item.id !== pendingId));
            void refreshChainData(wallet.address);
          }}
          onFailedTx={(pendingId) => {
            setPendingTxs((prev) => prev.filter((item) => item.id !== pendingId));
          }}
        />
      )}

      {receiveModalOpen && (
        <ReceiveModal
          address={wallet.address}
          onClose={() => setReceiveModalOpen(false)}
        />
      )}

      {selectedAsset && (
        <AssetDetailModal
          asset={selectedAsset}
          balance={balanceForAsset(selectedAsset)}
          lastTxHash={latestTxForAsset(selectedAsset)}
          onSend={(asset) => openSend(asset)}
          onReceive={openReceive}
          onClose={() => setSelectedAsset(null)}
        />
      )}

      {selectedTx && (
        <TxDetailModal
          item={selectedTx}
          walletAddress={wallet.address}
          onClose={() => setSelectedTx(null)}
        />
      )}
    </div>
  );
}
