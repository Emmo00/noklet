'use client';

import { useMemo, useState } from 'react';
import type { WalletActivityItem } from '@/lib/stellar';
import {
  formatRelativeDateGroup,
  formatTime,
  parseActivityFields,
  shortenAddress,
  statusBadgeClasses,
} from './types';
import { WalletIcon } from './WalletIcons';

type ActivityFilter = 'All' | 'Sent' | 'Received' | 'Pending';

interface ActivityViewProps {
  items: WalletActivityItem[];
  loading: boolean;
  onRefresh: () => void;
  onSelect: (item: WalletActivityItem) => void;
}

export function ActivityView({ items, loading, onRefresh, onSelect }: ActivityViewProps) {
  const [filter, setFilter] = useState<ActivityFilter>('All');

  const filtered = useMemo(() => {
    return items.filter((item) => {
      const parsed = parseActivityFields(item);
      if (filter === 'All') return true;
      if (filter === 'Pending') return parsed.status === 'Pending';
      return parsed.direction === filter;
    });
  }, [items, filter]);

  const grouped = useMemo(() => {
    const groups = new Map<string, WalletActivityItem[]>();
    for (const item of filtered) {
      const label = formatRelativeDateGroup(item.createdAt);
      const list = groups.get(label) ?? [];
      list.push(item);
      groups.set(label, list);
    }
    return Array.from(groups.entries());
  }, [filtered]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="duna-heading text-[28px] text-[var(--color-aubergine-ink)]">Activity</h1>
          <p className="mt-1 text-[14px] text-[var(--color-stone)]">
            Payments and transfers on Stellar Testnet.
          </p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="duna-btn-ghost gap-1.5 px-4 py-2 text-[13px]"
        >
          <WalletIcon name="refresh" size={14} className={loading ? 'animate-spin' : ''} />
          <span>{loading ? 'Refreshing…' : 'Refresh'}</span>
        </button>
      </div>

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Filter activity">
        {(['All', 'Sent', 'Received', 'Pending'] as ActivityFilter[]).map((tab) => {
          const active = filter === tab;
          return (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setFilter(tab)}
              className={
                active
                  ? 'duna-btn-primary px-4 py-2 text-[13px]'
                  : 'duna-btn-ghost px-4 py-2 text-[13px]'
              }
            >
              {tab}
            </button>
          );
        })}
      </div>

      {grouped.length === 0 ? (
        <div className="duna-card p-8 text-center">
          <p className="text-[15px] font-medium text-[var(--color-aubergine-ink)]">
            {filter === 'All' ? 'No transactions yet' : `No ${filter.toLowerCase()} transactions`}
          </p>
          <p className="mt-1.5 text-[14px] text-[var(--color-warm-ash)]">
            {filter === 'All'
              ? 'Get test XLM or send a payment to see your recent activity here.'
              : 'Try another filter or refresh to check for recent updates.'}
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {grouped.map(([dateLabel, groupItems]) => (
            <section key={dateLabel}>
              <h2 className="mb-2.5 text-[12px] font-medium uppercase tracking-[0.06em] text-[var(--color-stone)]">
                {dateLabel}
              </h2>
              <div className="duna-card divide-y divide-black/[0.06] overflow-hidden">
                {groupItems.map((item) => {
                  const { direction, asset, amount, status, counterparty } =
                    parseActivityFields(item);
                  const peer = counterparty
                    ? `${direction === 'Sent' ? 'To' : 'From'} ${shortenAddress(counterparty)}`
                    : item.summary;
                  const time = formatTime(item.createdAt);

                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onSelect(item)}
                      className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left transition-colors hover:bg-[var(--color-linen)]"
                    >
                      <div className="flex min-w-0 items-center gap-3.5">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--color-bone)] text-[var(--color-aubergine-ink)]">
                          <WalletIcon
                            name={direction === 'Sent' ? 'arrow-up' : 'arrow-down'}
                            size={16}
                          />
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-[15px] font-medium text-[var(--color-aubergine-ink)]">
                            {direction} {asset}
                          </p>
                          <p className="truncate text-[13px] text-[var(--color-stone)]">
                            {peer}
                            {time ? ` · ${time}` : ''}
                          </p>
                        </div>
                      </div>

                      <div className="shrink-0 text-right">
                        <p className="text-[15px] font-medium text-[var(--color-aubergine-ink)]">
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
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
