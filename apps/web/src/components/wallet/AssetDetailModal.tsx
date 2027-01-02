'use client';

import { useEffect, useState } from 'react';
import { explorerTxUrl } from '@/lib/stellar';
import { ASSET_META, formatAssetAmount, shortenAddress, type SupportedAsset } from './types';
import { AssetBadge, WalletIcon } from './WalletIcons';

interface AssetDetailModalProps {
  asset: SupportedAsset;
  balance: string;
  onSend: (asset: SupportedAsset) => void;
  onReceive: () => void;
  onClose: () => void;
  lastTxHash?: string | null;
}

export function AssetDetailModal({
  asset,
  balance,
  onSend,
  onReceive,
  onClose,
  lastTxHash,
}: AssetDetailModalProps) {
  const [copied, setCopied] = useState(false);
  const meta = ASSET_META[asset];

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleCopyHash = async () => {
    if (!lastTxHash) return;
    try {
      await navigator.clipboard.writeText(lastTxHash);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/35 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="asset-detail-title"
    >
      <div
        className="w-full max-w-[440px] rounded-t-3xl bg-[var(--color-paper-white)] p-6 shadow-xl sm:rounded-2xl sm:p-7"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <AssetBadge asset={asset} size={42} />
            <div>
              <h2
                id="asset-detail-title"
                className="duna-subheading text-[19px] text-[var(--color-aubergine-ink)]"
              >
                {meta.name}
              </h2>
              <p className="text-[13px] text-[var(--color-stone)]">
                {asset} · {meta.subtitle}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--color-stone)] hover:bg-[var(--color-bone)] hover:text-[var(--color-aubergine-ink)]"
            aria-label="Close asset details"
          >
            <WalletIcon name="x" size={18} />
          </button>
        </div>

        <div className="mt-6 rounded-2xl bg-[var(--color-bone)] p-5">
          <p className="text-[12px] text-[var(--color-stone)]">Available balance</p>
          <p className="mt-1 duna-heading-lg text-[36px] text-[var(--color-aubergine-ink)]">
            {formatAssetAmount(balance)} <span className="text-[20px] text-[var(--color-graphite)]">{asset}</span>
          </p>
          <p className="mt-2 text-[12px] text-[var(--color-warm-ash)]">
            Test tokens — no real-world value
          </p>
        </div>

        {lastTxHash && (
          <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-black/[0.06] px-4 py-3 text-[13px]">
            <div className="min-w-0">
              <p className="text-[11px] text-[var(--color-stone)]">Latest transaction</p>
              <button
                type="button"
                onClick={handleCopyHash}
                className="mt-0.5 inline-flex items-center gap-1.5 font-mono text-[12px] text-[var(--color-aubergine-ink)] hover:underline"
              >
                <span>{copied ? 'Copied' : shortenAddress(lastTxHash, 8, 6)}</span>
                <WalletIcon name={copied ? 'check' : 'copy'} size={13} />
              </button>
            </div>
            <a
              href={explorerTxUrl(lastTxHash)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex shrink-0 items-center gap-1 text-[12px] text-[var(--color-graphite)] hover:text-[var(--color-aubergine-ink)]"
            >
              <span>Explorer</span>
              <WalletIcon name="external" size={13} />
            </a>
          </div>
        )}

        <div className="mt-6 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => onSend(asset)}
            className="duna-btn-primary w-full gap-2 py-3"
          >
            <WalletIcon name="arrow-up" size={16} />
            <span>Send {asset}</span>
          </button>
          <button
            type="button"
            onClick={onReceive}
            className="duna-btn-ghost w-full gap-2 py-3"
          >
            <WalletIcon name="arrow-down" size={16} />
            <span>Receive</span>
          </button>
        </div>
      </div>
    </div>
  );
}
