'use client';

import { useState } from 'react';
import { ML_DSA_65_PUBKEY_BYTES, ML_DSA_65_SIG_BYTES } from '@/lib/passkey-prf';
import { TESTNET_RPC_URL, explorerContractUrl } from '@/lib/stellar';
import type { SessionWallet } from './types';
import { WalletIcon } from './WalletIcons';

interface SettingsViewProps {
  wallet: SessionWallet;
  busy: boolean;
  funding: boolean;
  onDeploy: () => void;
  onFund: () => void;
  onForgetPasskeyHint: () => void;
  onSignOut: () => void;
}

export function SettingsView({
  wallet,
  busy,
  funding,
  onDeploy,
  onFund,
  onForgetPasskeyHint,
  onSignOut,
}: SettingsViewProps) {
  const [copiedAddr, setCopiedAddr] = useState(false);

  const handleCopyAddress = async () => {
    try {
      await navigator.clipboard.writeText(wallet.address);
      setCopiedAddr(true);
      setTimeout(() => setCopiedAddr(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="duna-heading text-[28px] text-[var(--color-aubergine-ink)]">Settings</h1>
        <p className="mt-1 text-[14px] text-[var(--color-stone)]">
          Manage your wallet details, security, and network settings.
        </p>
      </div>

      {/* Account */}
      <section className="duna-card p-6">
        <h2 className="duna-subheading text-[17px] text-[var(--color-aubergine-ink)]">Account</h2>
        <p className="mt-1 text-[13px] text-[var(--color-stone)]">
          Wallet address and account details.
        </p>

        <div className="mt-4 rounded-xl bg-[var(--color-mist)] px-3.5 py-3">
          <p className="text-[11px] text-[var(--color-stone)]">Wallet address</p>
          <code className="mt-1 block break-all font-mono text-[13px] text-[var(--color-aubergine-ink)]">
            {wallet.address}
          </code>
        </div>

        <dl className="mt-4 divide-y divide-black/[0.06] text-[14px]">
          <div className="flex items-center justify-between py-2.5">
            <dt className="text-[var(--color-stone)]">Status</dt>
            <dd className="font-medium text-[var(--color-aubergine-ink)]">
              {wallet.isPreview
                ? 'Preview only'
                : wallet.deployed
                  ? 'Active on Stellar Testnet'
                  : 'Not yet activated'}
            </dd>
          </div>
        </dl>

        <div className="mt-4 flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={handleCopyAddress}
            className="duna-btn-ghost gap-1.5 px-4 py-2 text-[13px]"
          >
            <WalletIcon name={copiedAddr ? 'check' : 'copy'} size={14} />
            <span>{copiedAddr ? 'Copied' : 'Copy address'}</span>
          </button>

          {!wallet.deployed && !wallet.isPreview && (
            <button
              type="button"
              onClick={onDeploy}
              disabled={busy}
              className="duna-btn-primary px-4 py-2 text-[13px]"
            >
              {busy ? 'Activating…' : 'Activate wallet'}
            </button>
          )}

          {wallet.deployed && !wallet.isPreview && (
            <button
              type="button"
              onClick={onFund}
              disabled={funding || busy}
              className="duna-btn-ghost px-4 py-2 text-[13px]"
            >
              {funding ? 'Requesting…' : 'Get 10 test XLM'}
            </button>
          )}

          {!wallet.isPreview && (
            <a
              href={explorerContractUrl(wallet.address)}
              target="_blank"
              rel="noreferrer"
              className="duna-btn-ghost gap-1.5 px-4 py-2 text-[13px]"
            >
              <span>View on Explorer</span>
              <WalletIcon name="external" size={14} />
            </a>
          )}
        </div>
      </section>

      {/* Security */}
      <section className="duna-card p-6">
        <h2 className="duna-subheading text-[17px] text-[var(--color-aubergine-ink)]">Security</h2>
        <p className="mt-1 text-[13px] text-[var(--color-stone)]">
          Passkey and security information.
        </p>

        <div className="mt-4 rounded-xl bg-[var(--color-bone)] p-4 text-[14px] leading-[1.6] text-[var(--color-graphite)]">
          Your wallet is protected by your device passkey (Face ID, fingerprint, or PIN). Keys are
          derived only when you approve an action and are cleared from memory right after.
        </div>

        <div className="mt-5 flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={onForgetPasskeyHint}
            className="duna-btn-ghost px-4 py-2 text-[13px]"
          >
            Clear local passkey hint
          </button>
          <button
            type="button"
            onClick={onSignOut}
            className="duna-btn-primary gap-1.5 px-4 py-2 text-[13px]"
          >
            <WalletIcon name="logout" size={14} />
            <span>Sign out</span>
          </button>
        </div>
        <p className="mt-2.5 text-[12px] text-[var(--color-warm-ash)]">
          Signing out clears this session without deleting your wallet.
        </p>
      </section>

      {/* Network */}
      <section className="duna-card p-6">
        <h2 className="duna-subheading text-[17px] text-[var(--color-aubergine-ink)]">Network</h2>
        <p className="mt-1 text-[13px] text-[var(--color-stone)]">
          Connected Stellar network configuration.
        </p>

        <dl className="mt-4 divide-y divide-black/[0.06] text-[14px]">
          <div className="flex items-center justify-between gap-4 py-2.5">
            <dt className="text-[var(--color-stone)]">Network</dt>
            <dd className="font-medium text-[var(--color-aubergine-ink)]">Stellar Testnet</dd>
          </div>
          <div className="flex items-center justify-between gap-4 py-2.5">
            <dt className="shrink-0 text-[var(--color-stone)]">RPC endpoint</dt>
            <dd className="truncate font-mono text-[12px] text-[var(--color-graphite)]">
              {TESTNET_RPC_URL}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-4 py-2.5">
            <dt className="text-[var(--color-stone)]">Transaction fees</dt>
            <dd className="font-medium text-[var(--color-aubergine-ink)]">Sponsored on Testnet</dd>
          </div>
        </dl>
      </section>

      {/* Cryptographic details */}
      <section className="duna-card p-6">
        <h2 className="duna-subheading text-[17px] text-[var(--color-aubergine-ink)]">
          Cryptographic details
        </h2>
        <p className="mt-1 text-[13px] text-[var(--color-stone)]">
          Technical details for your smart account verifier.
        </p>

        <dl className="mt-4 divide-y divide-black/[0.06] text-[14px]">
          <div className="flex items-center justify-between gap-4 py-2.5">
            <dt className="shrink-0 text-[var(--color-stone)]">ML-DSA-65 pubkey fingerprint</dt>
            <dd className="truncate font-mono text-[12px] text-[var(--color-aubergine-ink)]">
              {wallet.fingerprint}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-4 py-2.5">
            <dt className="text-[var(--color-stone)]">Public key size</dt>
            <dd className="text-[var(--color-aubergine-ink)]">{ML_DSA_65_PUBKEY_BYTES} bytes</dd>
          </div>
          <div className="flex items-center justify-between gap-4 py-2.5">
            <dt className="text-[var(--color-stone)]">Signature size</dt>
            <dd className="text-[var(--color-aubergine-ink)]">{ML_DSA_65_SIG_BYTES} bytes</dd>
          </div>
          <div className="flex items-center justify-between gap-4 py-2.5">
            <dt className="text-[var(--color-stone)]">On-chain verifier</dt>
            <dd className="font-mono text-[12px] text-[var(--color-aubergine-ink)]">
              ml_dsa_65_verify
            </dd>
          </div>
        </dl>
      </section>
    </div>
  );
}
