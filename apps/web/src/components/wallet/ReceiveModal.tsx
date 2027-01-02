'use client';

import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { WalletIcon } from './WalletIcons';

interface ReceiveModalProps {
  address: string;
  onClose: () => void;
}

export function ReceiveModal({ address, onClose }: ReceiveModalProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [qrError, setQrError] = useState(false);
  const [copied, setCopied] = useState(false);
  const [canShare, setCanShare] = useState(false);

  useEffect(() => {
    setCanShare(typeof navigator !== 'undefined' && typeof navigator.share === 'function');
  }, []);

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(address, {
      width: 240,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#1b0624',
        light: '#ffffff',
      },
    })
      .then((url) => {
        if (active) {
          setQrDataUrl(url);
          setQrError(false);
        }
      })
      .catch(() => {
        if (active) setQrError(true);
      });
    return () => {
      active = false;
    };
  }, [address]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleShare = async () => {
    try {
      await navigator.share({
        title: 'My Stellar Testnet address',
        text: address,
      });
    } catch {
      // User dismissed share sheet
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/35 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="receive-modal-title"
    >
      <div
        className="w-full max-w-[440px] rounded-t-3xl bg-[var(--color-paper-white)] p-6 shadow-xl sm:rounded-2xl sm:p-7"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-[12px] text-[var(--color-stone)]">Receive</p>
            <h2
              id="receive-modal-title"
              className="mt-0.5 duna-heading text-[24px] text-[var(--color-aubergine-ink)]"
            >
              Receive assets
            </h2>
            <p className="mt-1 text-[14px] text-[var(--color-graphite)]">
              Share your wallet address to receive funds.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--color-stone)] hover:bg-[var(--color-bone)] hover:text-[var(--color-aubergine-ink)]"
            aria-label="Close receive dialog"
          >
            <WalletIcon name="x" size={18} />
          </button>
        </div>

        <div className="mt-6 flex flex-col items-center rounded-2xl bg-[var(--color-bone)] p-6">
          <div className="flex h-[224px] w-[224px] items-center justify-center rounded-2xl bg-[var(--color-paper-white)] p-3 shadow-sm">
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt="QR code for your Stellar wallet address"
                width={200}
                height={200}
                className="h-[200px] w-[200px] rounded-lg"
              />
            ) : qrError ? (
              <p className="px-4 text-center text-[13px] text-[var(--color-warm-ash)]">
                Could not generate QR code. Copy your address below.
              </p>
            ) : (
              <div className="h-[200px] w-[200px] animate-pulse rounded-lg bg-[var(--color-mist)]" />
            )}
          </div>
          <span className="mt-4 inline-flex items-center rounded-full bg-[var(--color-paper-white)] px-3 py-1 text-[12px] text-[var(--color-graphite)] shadow-sm">
            Stellar Testnet
          </span>
        </div>

        <div className="mt-5">
          <p className="text-[12px] text-[var(--color-stone)]">Your wallet address</p>
          <div className="mt-1.5 rounded-xl bg-[var(--color-mist)] px-3.5 py-3">
            <code className="block break-all font-mono text-[13px] leading-[1.5] text-[var(--color-aubergine-ink)]">
              {address}
            </code>
          </div>
        </div>

        <div className={`mt-4 grid gap-2.5 ${canShare ? 'grid-cols-2' : 'grid-cols-1'}`}>
          <button type="button" onClick={handleCopy} className="duna-btn-primary w-full gap-2 py-3">
            <WalletIcon name={copied ? 'check' : 'copy'} size={16} />
            <span>{copied ? 'Copied' : 'Copy address'}</span>
          </button>
          {canShare && (
            <button type="button" onClick={handleShare} className="duna-btn-ghost w-full gap-2 py-3">
              <WalletIcon name="share" size={16} />
              <span>Share</span>
            </button>
          )}
        </div>

        <p className="mt-4 text-center text-[12px] leading-[1.5] text-[var(--color-warm-ash)]">
          Only send supported assets (XLM, USDC, EURC) on the Stellar Testnet network to this
          address. Test tokens have no real-world value.
        </p>
      </div>
    </div>
  );
}
