'use client';

import { useEffect, useState } from 'react';
import { explorerTxUrl, type WalletActivityItem } from '@/lib/stellar';
import {
  formatFullDateTime,
  parseActivityFields,
  shortenAddress,
  statusBadgeClasses,
} from './types';
import { AssetBadge, WalletIcon } from './WalletIcons';

interface TxDetailModalProps {
  item: WalletActivityItem;
  walletAddress: string;
  onClose: () => void;
}

export function TxDetailModal({ item, walletAddress, onClose }: TxDetailModalProps) {
  const [copiedField, setCopiedField] = useState<'id' | 'from' | 'to' | null>(null);
  const { direction, asset, amount, status, counterparty } = parseActivityFields(item);

  const fromAddr = item.from || (direction === 'Sent' ? walletAddress : counterparty) || 'Unknown';
  const toAddr = item.to || (direction === 'Received' ? walletAddress : counterparty) || 'Unknown';

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const copyText = async (value: string, field: 'id' | 'from' | 'to') => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      setTimeout(() => setCopiedField(null), 1600);
    } catch {
      // Ignore clipboard failures
    }
  };

  const hasExplorerLink = Boolean(item.txHash && !item.txHash.startsWith('pending-'));

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/35 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="tx-detail-title"
    >
      <div
        className="max-h-[90dvh] w-full max-w-[460px] overflow-y-auto rounded-t-3xl bg-[var(--color-paper-white)] p-6 shadow-xl sm:rounded-2xl sm:p-7"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <AssetBadge asset={asset} size={40} />
            <div>
              <h2
                id="tx-detail-title"
                className="duna-subheading text-[19px] text-[var(--color-aubergine-ink)]"
              >
                {direction} {asset}
              </h2>
              <p className="text-[13px] text-[var(--color-stone)]">
                {formatFullDateTime(item.createdAt)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--color-stone)] hover:bg-[var(--color-bone)] hover:text-[var(--color-aubergine-ink)]"
            aria-label="Close transaction details"
          >
            <WalletIcon name="x" size={18} />
          </button>
        </div>

        <div className="mt-5 flex items-baseline justify-between rounded-2xl bg-[var(--color-bone)] px-5 py-4">
          <p className="duna-heading-lg text-[32px] text-[var(--color-aubergine-ink)]">
            {direction === 'Sent' ? '-' : '+'}
            {amount} <span className="text-[18px] text-[var(--color-graphite)]">{asset}</span>
          </p>
          <span
            className={`inline-flex items-center rounded-full px-2.5 py-1 text-[12px] font-medium ${statusBadgeClasses(status)}`}
          >
            {status}
          </span>
        </div>

        <dl className="mt-5 divide-y divide-black/[0.06] text-[14px]">
          <DetailRow label="Status" value={status} />
          <DetailRow label="Type" value={direction} />
          <DetailRow label="Asset" value={asset} />
          <DetailRow label="Amount" value={`${amount} ${asset}`} />
          <DetailRow
            label="From"
            value={shortenAddress(fromAddr, 8, 6)}
            mono
            copyLabel={copiedField === 'from' ? 'Copied' : 'Copy'}
            onCopy={fromAddr !== 'Unknown' ? () => copyText(fromAddr, 'from') : undefined}
          />
          <DetailRow
            label="To"
            value={shortenAddress(toAddr, 8, 6)}
            mono
            copyLabel={copiedField === 'to' ? 'Copied' : 'Copy'}
            onCopy={toAddr !== 'Unknown' ? () => copyText(toAddr, 'to') : undefined}
          />
          <DetailRow label="Date" value={formatFullDateTime(item.createdAt)} />
          <DetailRow label="Network" value="Stellar Testnet" />
          <DetailRow
            label="Transaction ID"
            value={hasExplorerLink ? shortenAddress(item.txHash, 8, 6) : 'Awaiting hash…'}
            mono
            copyLabel={copiedField === 'id' ? 'Copied' : 'Copy'}
            onCopy={hasExplorerLink ? () => copyText(item.txHash, 'id') : undefined}
          />
          <DetailRow label="Fee" value="Sponsored" />
          <div className="flex items-center justify-between gap-4 py-3">
            <dt className="text-[var(--color-stone)]">Explorer</dt>
            <dd>
              {hasExplorerLink ? (
                <a
                  href={explorerTxUrl(item.txHash)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-[var(--color-aubergine-ink)] hover:underline underline-offset-4"
                >
                  <span>View on Stellar Explorer</span>
                  <WalletIcon name="external" size={14} />
                </a>
              ) : (
                <span className="text-[var(--color-warm-ash)]">Available after confirmation</span>
              )}
            </dd>
          </div>
        </dl>

        <button type="button" onClick={onClose} className="duna-btn-ghost mt-5 w-full py-2.5">
          Done
        </button>
      </div>
    </div>
  );
}

function DetailRow({
  label,
  value,
  mono,
  onCopy,
  copyLabel,
}: {
  label: string;
  value: string;
  mono?: boolean;
  onCopy?: () => void;
  copyLabel?: string;
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-3">
      <dt className="shrink-0 text-[var(--color-stone)]">{label}</dt>
      <dd className="flex min-w-0 items-center gap-2 text-right text-[var(--color-aubergine-ink)]">
        <span className={`truncate ${mono ? 'font-mono text-[13px]' : ''}`}>{value}</span>
        {onCopy && (
          <button
            type="button"
            onClick={onCopy}
            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--color-bone)] px-2 py-0.5 text-[11px] text-[var(--color-graphite)] hover:text-[var(--color-aubergine-ink)]"
            aria-label={`Copy ${label.toLowerCase()}`}
          >
            <WalletIcon name={copyLabel === 'Copied' ? 'check' : 'copy'} size={11} />
            <span>{copyLabel}</span>
          </button>
        )}
      </dd>
    </div>
  );
}
