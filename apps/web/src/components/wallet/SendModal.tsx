'use client';

import { useEffect, useState } from 'react';
import {
  authenticatePasskeyAndDeriveKey,
  bytesToHex,
  hexToBytes,
  signMlDsa65,
} from '@/lib/passkey-prf';
import {
  explorerTxUrl,
  isFactoryConfigured,
  isValidStellarAddress,
  type WalletActivityItem,
  type WalletBalances,
} from '@/lib/stellar';
import {
  ASSET_META,
  formatAssetAmount,
  shortenAddress,
  type SessionWallet,
  type SupportedAsset,
} from './types';
import { AssetBadge, WalletIcon } from './WalletIcons';

type SendStep = 'asset' | 'recipient' | 'amount' | 'review' | 'status';
type TxStatusPhase = 'preparing' | 'passkey' | 'submitting' | 'confirmed' | 'failed';

interface SendModalProps {
  wallet: SessionWallet;
  balances: WalletBalances | null;
  initialAsset?: SupportedAsset;
  onClose: () => void;
  onPendingTx: (tx: WalletActivityItem) => void;
  onConfirmedTx: (pendingId: string, txHash: string, explorerUrl?: string) => void;
  onFailedTx: (pendingId: string) => void;
}

export function SendModal({
  wallet,
  balances,
  initialAsset,
  onClose,
  onPendingTx,
  onConfirmedTx,
  onFailedTx,
}: SendModalProps) {
  const [step, setStep] = useState<SendStep>(initialAsset ? 'recipient' : 'asset');
  const [asset, setAsset] = useState<SupportedAsset>(initialAsset ?? 'XLM');
  const [recipient, setRecipient] = useState('');
  const [amount, setAmount] = useState('');
  const [phase, setPhase] = useState<TxStatusPhase>('preparing');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [txHash, setTxHash] = useState<string | null>(null);
  const [txExplorerUrl, setTxExplorerUrl] = useState<string | null>(null);
  const [copiedHash, setCopiedHash] = useState(false);

  const isBusy =
    step === 'status' &&
    (phase === 'preparing' || phase === 'passkey' || phase === 'submitting');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isBusy) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isBusy, onClose]);

  const assetBalanceStr = (code: SupportedAsset): string => {
    if (!balances) return '0.00';
    if (code === 'USDC') return balances.usdc;
    if (code === 'EURC') return balances.eurc;
    return balances.xlm;
  };

  const availableStr = assetBalanceStr(asset);
  const availableNum = Number.parseFloat(availableStr) || 0;
  const trimmedRecipient = recipient.trim();
  const recipientValid = trimmedRecipient.length > 0 && isValidStellarAddress(trimmedRecipient);
  const isSelfSend = recipientValid && trimmedRecipient === wallet.address;

  const trimmedAmount = amount.trim();
  const amountPatternOk = /^\d+(\.\d{1,7})?$/.test(trimmedAmount);
  const amountNum = amountPatternOk ? Number.parseFloat(trimmedAmount) : Number.NaN;
  const amountPositive = Number.isFinite(amountNum) && amountNum > 0;
  const amountExceeds = amountPositive && amountNum > availableNum;
  const amountValid = amountPatternOk && amountPositive && !amountExceeds;

  const stepNumber =
    step === 'asset' ? 1 : step === 'recipient' ? 2 : step === 'amount' ? 3 : step === 'review' ? 4 : 5;

  const handleBack = () => {
    if (step === 'recipient') setStep('asset');
    else if (step === 'amount') setStep('recipient');
    else if (step === 'review') setStep('amount');
  };

  const handleMax = () => {
    if (availableNum > 0) {
      setAmount(availableStr);
    }
  };

  const handleSubmit = async () => {
    setErrorMsg(null);
    setTxHash(null);
    setTxExplorerUrl(null);

    if (!isFactoryConfigured()) {
      setStep('status');
      setPhase('failed');
      setErrorMsg('Testnet wallet services are not configured in this environment.');
      return;
    }

    if (!wallet.deployed) {
      setStep('status');
      setPhase('failed');
      setErrorMsg('Activate your wallet first before sending a payment.');
      return;
    }

    setStep('status');
    setPhase('preparing');

    const pendingId = `pending-${Date.now()}`;
    let pendingAdded = false;

    try {
      const prepRes = await fetch('/api/relay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'prepare',
          from: wallet.address,
          to: trimmedRecipient,
          amount: trimmedAmount,
          asset,
        }),
      });
      const prepJson = await prepRes.json();
      if (!prepRes.ok || !prepJson.ok) {
        setPhase('failed');
        setErrorMsg(prepJson.error || 'Could not prepare this payment.');
        return;
      }

      setPhase('passkey');
      const { identity } = await authenticatePasskeyAndDeriveKey();
      let signatureHex = '';
      try {
        const payloadBytes = hexToBytes(prepJson.payloadHex);
        const sig = signMlDsa65(payloadBytes, identity.secretKey);
        signatureHex = bytesToHex(sig);
      } finally {
        identity.wipe();
      }

      setPhase('submitting');
      onPendingTx({
        id: pendingId,
        txHash: pendingId,
        createdAt: new Date().toISOString(),
        direction: 'Sent',
        asset,
        amount: trimmedAmount,
        counterparty: trimmedRecipient,
        from: wallet.address,
        to: trimmedRecipient,
        status: 'Pending',
        type: `Sent ${trimmedAmount} ${asset}`,
        summary: `To ${shortenAddress(trimmedRecipient)}`,
      });
      pendingAdded = true;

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
        onFailedTx(pendingId);
        setPhase('failed');
        setErrorMsg(submitJson.error || 'The transaction was not confirmed on Stellar Testnet.');
        return;
      }

      const finalHash: string = submitJson.txHash ?? '';
      const finalUrl: string | undefined =
        submitJson.explorerUrl || (finalHash ? explorerTxUrl(finalHash) : undefined);

      setTxHash(finalHash || null);
      setTxExplorerUrl(finalUrl ?? null);
      setPhase('confirmed');
      onConfirmedTx(pendingId, finalHash, finalUrl);
    } catch (err) {
      if (pendingAdded) onFailedTx(pendingId);
      setPhase('failed');
      const message = err instanceof Error ? err.message : 'Payment failed.';
      const isCancelled =
        err instanceof DOMException && err.name === 'NotAllowedError'
          ? true
          : /cancel|abort|not allowed/i.test(message);
      setErrorMsg(
        isCancelled
          ? 'Passkey approval was cancelled. No funds were sent.'
          : message,
      );
    }
  };

  const handleCopyHash = async () => {
    if (!txHash) return;
    try {
      await navigator.clipboard.writeText(txHash);
      setCopiedHash(true);
      setTimeout(() => setCopiedHash(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/35 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={() => {
        if (!isBusy) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="send-modal-title"
    >
      <div
        className="w-full max-w-[460px] rounded-t-3xl bg-[var(--color-paper-white)] p-6 shadow-xl sm:rounded-2xl sm:p-7"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-[12px] text-[var(--color-stone)]">
              Send payment · Step {stepNumber} of 5
            </p>
            <h2
              id="send-modal-title"
              className="mt-0.5 duna-heading text-[24px] text-[var(--color-aubergine-ink)]"
            >
              {step === 'asset' && 'Choose an asset'}
              {step === 'recipient' && 'Enter recipient'}
              {step === 'amount' && 'Enter amount'}
              {step === 'review' && 'Review payment'}
              {step === 'status' &&
                (phase === 'confirmed'
                  ? 'Payment sent'
                  : phase === 'failed'
                    ? 'Payment failed'
                    : 'Sending payment')}
            </h2>
          </div>
          {!isBusy && (
            <button
              type="button"
              onClick={onClose}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--color-stone)] hover:bg-[var(--color-bone)] hover:text-[var(--color-aubergine-ink)]"
              aria-label="Close send dialog"
            >
              <WalletIcon name="x" size={18} />
            </button>
          )}
        </div>

        {/* Progress indicator */}
        <div className="mt-4 flex gap-1.5" aria-hidden="true">
          {[1, 2, 3, 4, 5].map((n) => (
            <div
              key={n}
              className={`h-1 flex-1 rounded-full transition-colors ${
                n <= stepNumber ? 'bg-[var(--color-espresso)]' : 'bg-[var(--color-bone)]'
              }`}
            />
          ))}
        </div>

        {/* Step 1: Asset */}
        {step === 'asset' && (
          <div className="mt-6 space-y-2.5">
            {(['XLM', 'USDC', 'EURC'] as SupportedAsset[]).map((code) => {
              const meta = ASSET_META[code];
              const bal = assetBalanceStr(code);
              return (
                <button
                  key={code}
                  type="button"
                  onClick={() => {
                    setAsset(code);
                    setAmount('');
                    setStep('recipient');
                  }}
                  className="flex w-full items-center justify-between gap-3 rounded-2xl border border-black/[0.06] px-4 py-3.5 text-left transition-colors hover:bg-[var(--color-linen)]"
                >
                  <div className="flex items-center gap-3">
                    <AssetBadge asset={code} size={38} />
                    <div>
                      <p className="text-[15px] font-medium text-[var(--color-aubergine-ink)]">
                        {code}
                      </p>
                      <p className="text-[13px] text-[var(--color-stone)]">{meta.name}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 text-right">
                    <div>
                      <p className="text-[15px] font-medium text-[var(--color-aubergine-ink)]">
                        {formatAssetAmount(bal)}
                      </p>
                      <p className="text-[12px] text-[var(--color-stone)]">Available</p>
                    </div>
                    <WalletIcon name="chevron-right" size={16} className="text-[var(--color-stone)]" />
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {/* Step 2: Recipient */}
        {step === 'recipient' && (
          <div className="mt-6">
            <label
              htmlFor="send-recipient"
              className="mb-1.5 block text-[13px] text-[var(--color-graphite)]"
            >
              Stellar wallet address
            </label>
            <input
              id="send-recipient"
              type="text"
              value={recipient}
              onChange={(e) => setRecipient(e.target.value)}
              placeholder="G... or C..."
              autoFocus
              spellCheck={false}
              className="duna-input w-full px-3.5 py-3 font-mono text-[14px]"
            />
            {trimmedRecipient.length > 0 && !recipientValid && (
              <p className="mt-2 text-[13px] text-[var(--color-espresso)]">
                Enter a valid 56-character Stellar address starting with G or C.
              </p>
            )}
            {isSelfSend && (
              <p className="mt-2 text-[13px] text-[var(--color-warm-ash)]">
                This is your own wallet address.
              </p>
            )}
            <p className="mt-3 text-[12px] leading-[1.5] text-[var(--color-warm-ash)]">
              Sending {ASSET_META[asset].name} ({asset}) on Stellar Testnet.
            </p>

            <div className="mt-6 flex gap-2.5">
              <button type="button" onClick={handleBack} className="duna-btn-ghost flex-1 py-3">
                Back
              </button>
              <button
                type="button"
                onClick={() => setStep('amount')}
                disabled={!recipientValid}
                className="duna-btn-primary flex-1 py-3"
              >
                Continue
              </button>
            </div>
          </div>
        )}

        {/* Step 3: Amount */}
        {step === 'amount' && (
          <div className="mt-6">
            <div className="rounded-2xl bg-[var(--color-bone)] p-5">
              <div className="flex items-center justify-between gap-2 text-[13px]">
                <span className="text-[var(--color-stone)]">
                  Available: {formatAssetAmount(availableStr)} {asset}
                </span>
                <button
                  type="button"
                  onClick={handleMax}
                  disabled={availableNum <= 0}
                  className="rounded-full bg-[var(--color-paper-white)] px-3 py-1 text-[12px] font-medium text-[var(--color-aubergine-ink)] hover:bg-[var(--color-mist)] disabled:opacity-40"
                >
                  MAX
                </button>
              </div>
              <div className="mt-3 flex items-baseline gap-2">
                <input
                  id="send-amount"
                  type="text"
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="0.00"
                  autoFocus
                  className="w-full bg-transparent text-[36px] font-normal tracking-[-0.04em] text-[var(--color-aubergine-ink)] placeholder:text-[var(--color-stone)]/50 focus:outline-none"
                />
                <span className="shrink-0 text-[18px] font-medium text-[var(--color-graphite)]">
                  {asset}
                </span>
              </div>
            </div>

            {trimmedAmount.length > 0 && !amountPatternOk && (
              <p className="mt-2.5 text-[13px] text-[var(--color-espresso)]">
                Enter a valid positive amount with up to 7 decimal places.
              </p>
            )}
            {amountPatternOk && !amountPositive && (
              <p className="mt-2.5 text-[13px] text-[var(--color-espresso)]">
                Amount must be greater than zero.
              </p>
            )}
            {amountExceeds && (
              <p className="mt-2.5 text-[13px] text-[var(--color-espresso)]">
                Insufficient balance. You have {formatAssetAmount(availableStr)} {asset} available.
              </p>
            )}
            {!wallet.deployed && (
              <p className="mt-2.5 text-[13px] text-[var(--color-warm-ash)]">
                Your wallet must be activated on Stellar Testnet before sending.
              </p>
            )}

            <div className="mt-6 flex gap-2.5">
              <button type="button" onClick={handleBack} className="duna-btn-ghost flex-1 py-3">
                Back
              </button>
              <button
                type="button"
                onClick={() => setStep('review')}
                disabled={!amountValid}
                className="duna-btn-primary flex-1 py-3"
              >
                Review
              </button>
            </div>
          </div>
        )}

        {/* Step 4: Review */}
        {step === 'review' && (
          <div className="mt-6">
            <div className="rounded-2xl bg-[var(--color-bone)] p-5 text-center">
              <p className="text-[12px] text-[var(--color-stone)]">You are sending</p>
              <p className="mt-1 duna-heading-lg text-[36px] text-[var(--color-aubergine-ink)]">
                {trimmedAmount} <span className="text-[20px] text-[var(--color-graphite)]">{asset}</span>
              </p>
              <p className="mt-1 text-[12px] text-[var(--color-warm-ash)]">
                Stellar Testnet · No real-world value
              </p>
            </div>

            <dl className="mt-5 divide-y divide-black/[0.06] text-[14px]">
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-[var(--color-stone)]">Asset</dt>
                <dd className="font-medium text-[var(--color-aubergine-ink)]">{asset}</dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-[var(--color-stone)]">Amount</dt>
                <dd className="font-medium text-[var(--color-aubergine-ink)]">
                  {trimmedAmount} {asset}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 py-2.5">
                <dt className="text-[var(--color-stone)]">Recipient</dt>
                <dd className="font-mono text-[13px] text-[var(--color-aubergine-ink)]">
                  {shortenAddress(trimmedRecipient, 8, 6)}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-[var(--color-stone)]">Network fee</dt>
                <dd className="font-medium text-[var(--color-aubergine-ink)]">Sponsored</dd>
              </div>
              <div className="flex items-center justify-between py-3">
                <dt className="font-medium text-[var(--color-aubergine-ink)]">Total</dt>
                <dd className="font-medium text-[var(--color-aubergine-ink)]">
                  {trimmedAmount} {asset}
                </dd>
              </div>
            </dl>

            <p className="mt-2 text-center text-[12px] text-[var(--color-warm-ash)]">
              Your wallet will ask you to approve this payment with your passkey.
            </p>

            <div className="mt-5 flex gap-2.5">
              <button type="button" onClick={handleBack} className="duna-btn-ghost py-3 px-5">
                Back
              </button>
              <button
                type="button"
                onClick={handleSubmit}
                className="duna-btn-primary flex-1 py-3"
              >
                Approve with passkey
              </button>
            </div>
          </div>
        )}

        {/* Step 5: Status */}
        {step === 'status' && (
          <div className="mt-6">
            {phase !== 'confirmed' && phase !== 'failed' && (
              <div className="py-6 text-center">
                <div className="mx-auto h-10 w-10 animate-spin rounded-full border-2 border-[var(--color-bone)] border-t-[var(--color-espresso)]" />
                <p className="mt-5 text-[16px] font-medium text-[var(--color-aubergine-ink)]">
                  {phase === 'preparing' && 'Preparing payment…'}
                  {phase === 'passkey' && 'Waiting for passkey…'}
                  {phase === 'submitting' && 'Submitting to Stellar Testnet…'}
                </p>
                <p className="mt-1.5 text-[13px] text-[var(--color-warm-ash)]">
                  {phase === 'preparing' && 'Building the transfer and checking your balance.'}
                  {phase === 'passkey' && 'Approve the request on your device.'}
                  {phase === 'submitting' &&
                    'Waiting for the network to confirm your payment.'}
                </p>
              </div>
            )}

            {phase === 'confirmed' && (
              <div className="text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--color-espresso)] text-white">
                  <WalletIcon name="check" size={22} />
                </div>
                <p className="mt-4 duna-heading-lg text-[28px] text-[var(--color-aubergine-ink)]">
                  {trimmedAmount} {asset}
                </p>
                <p className="mt-1 text-[14px] text-[var(--color-graphite)]">
                  Confirmed on Stellar Testnet to {shortenAddress(trimmedRecipient, 6, 4)}
                </p>

                <dl className="mt-5 divide-y divide-black/[0.06] rounded-2xl bg-[var(--color-bone)] px-4 text-left text-[13px]">
                  <div className="flex items-center justify-between py-2.5">
                    <dt className="text-[var(--color-stone)]">Status</dt>
                    <dd className="font-medium text-[var(--color-aubergine-ink)]">Confirmed</dd>
                  </div>
                  <div className="flex items-center justify-between py-2.5">
                    <dt className="text-[var(--color-stone)]">Network fee</dt>
                    <dd className="font-medium text-[var(--color-aubergine-ink)]">Sponsored</dd>
                  </div>
                  {txHash && (
                    <div className="flex items-center justify-between gap-3 py-2.5">
                      <dt className="text-[var(--color-stone)]">Transaction ID</dt>
                      <dd className="flex items-center gap-2">
                        <span className="font-mono text-[12px] text-[var(--color-aubergine-ink)]">
                          {shortenAddress(txHash, 8, 6)}
                        </span>
                        <button
                          type="button"
                          onClick={handleCopyHash}
                          className="inline-flex items-center gap-1 rounded-full bg-[var(--color-paper-white)] px-2 py-0.5 text-[11px] text-[var(--color-graphite)]"
                        >
                          <WalletIcon name={copiedHash ? 'check' : 'copy'} size={11} />
                          <span>{copiedHash ? 'Copied' : 'Copy'}</span>
                        </button>
                      </dd>
                    </div>
                  )}
                </dl>

                <div className="mt-5 space-y-2.5">
                  {txExplorerUrl && (
                    <a
                      href={txExplorerUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="duna-btn-ghost w-full gap-1.5 py-2.5"
                    >
                      <span>View on Stellar Explorer</span>
                      <WalletIcon name="external" size={14} />
                    </a>
                  )}
                  <button type="button" onClick={onClose} className="duna-btn-primary w-full py-3">
                    Done
                  </button>
                </div>
              </div>
            )}

            {phase === 'failed' && (
              <div>
                <div className="rounded-2xl bg-[var(--color-bone)] p-5 text-center">
                  <p className="text-[15px] font-medium text-[var(--color-aubergine-ink)]">
                    Could not complete payment
                  </p>
                  <p className="mt-2 text-[13px] leading-[1.5] text-[var(--color-graphite)]">
                    {errorMsg || 'Please review the details and try again.'}
                  </p>
                </div>
                <div className="mt-5 flex gap-2.5">
                  <button
                    type="button"
                    onClick={() => setStep('review')}
                    className="duna-btn-ghost flex-1 py-3"
                  >
                    Try again
                  </button>
                  <button type="button" onClick={onClose} className="duna-btn-primary flex-1 py-3">
                    Close
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
