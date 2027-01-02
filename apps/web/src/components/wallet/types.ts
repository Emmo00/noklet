import type { WalletActivityItem } from '@/lib/stellar';

export type SupportedAsset = 'XLM' | 'USDC' | 'EURC';

export type WalletTab = 'wallet' | 'activity' | 'settings';

export interface SessionWallet {
  address: string;
  publicKeyHex: string;
  fingerprint: string;
  saltHex: string;
  isPreview: boolean;
  deployed: boolean;
}

export interface AssetInfo {
  symbol: SupportedAsset;
  name: string;
  subtitle: string;
  balance: string;
  badge: string;
}

export const ASSET_META: Record<SupportedAsset, { name: string; subtitle: string; badge: string }> = {
  XLM: {
    name: 'Stellar Lumens',
    subtitle: 'Native network asset',
    badge: 'X',
  },
  USDC: {
    name: 'USD Coin',
    subtitle: 'Circle Testnet stablecoin',
    badge: '$',
  },
  EURC: {
    name: 'Euro Coin',
    subtitle: 'Circle Testnet stablecoin',
    badge: '€',
  },
};

export function shortenAddress(value: string, head = 6, tail = 4): string {
  if (!value) return '';
  if (value.length <= head + tail + 3) return value;
  return `${value.slice(0, head)}…${value.slice(-tail)}`;
}

export function formatTime(iso?: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

export function formatFullDateTime(iso?: string): string {
  if (!iso) return 'Just now';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function formatRelativeDateGroup(iso?: string): string {
  if (!iso) return 'Recent';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Recent';

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfDate) / (24 * 60 * 60 * 1000));

  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  return date.toLocaleDateString(undefined, {
    month: 'long',
    day: 'numeric',
    ...(date.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}),
  });
}

export function parseActivityFields(item: WalletActivityItem): {
  direction: 'Sent' | 'Received';
  asset: SupportedAsset;
  amount: string;
  status: 'Confirmed' | 'Pending' | 'Failed';
  counterparty: string;
} {
  const direction = item.direction ?? (item.type.startsWith('Received') ? 'Received' : 'Sent');
  const asset: SupportedAsset = item.asset ?? (item.type.includes('USDC') ? 'USDC' : item.type.includes('EURC') ? 'EURC' : 'XLM');
  const status = item.status ?? 'Confirmed';

  let amount = item.amount;
  if (!amount) {
    const match = item.type.match(/(\d+(?:\.\d+)?)/);
    amount = match ? match[1] : '0.00';
  }

  const counterparty = item.counterparty || (direction === 'Sent' ? item.to : item.from) || '';

  return { direction, asset, amount, status, counterparty };
}

export function statusBadgeClasses(status: 'Confirmed' | 'Pending' | 'Failed'): string {
  switch (status) {
    case 'Confirmed':
      return 'bg-[var(--color-bone)] text-[var(--color-aubergine-ink)] border border-black/[0.06]';
    case 'Pending':
      return 'bg-[var(--color-paper-white)] text-[var(--color-graphite)] border border-[var(--color-stone)]/50';
    case 'Failed':
      return 'bg-[var(--color-paper-white)] text-[var(--color-charcoal)] border border-[var(--color-espresso)]/60';
  }
}

export function formatAssetAmount(raw: string): string {
  const num = Number.parseFloat(raw);
  if (!Number.isFinite(num)) return '0.00';
  return num.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 7,
  });
}
