'use client';

import Link from 'next/link';
import { useState } from 'react';
import { BrandMark, LineIcon } from '@/components/BrandMark';

const INSTALL_SNIPPET = `npm install @noklet/sdk
# or
pnpm add @noklet/sdk`;

const CONNECT_SNIPPET = `import { createNokletClient } from '@noklet/sdk';

const noklet = createNokletClient({
  popupUrl: 'https://noklet.me',
});

// Call directly from a click handler
const account = await noklet.connect();
console.log(account.address);     // Deterministic Soroban C... address
console.log(account.fingerprint); // SHA-256 fingerprint of 1,952 B ML-DSA-65 pubkey`;

const TRANSFER_SNIPPET = `const tx = await noklet.signTransaction({
  transfer: {
    from: account.address,
    to: 'GBWKCXSAXXPCI4MOB6KRQCPRKZQFVFVSVHQJOLYVX2XE4GKE4LRX5C3Q',
    amount: '1',
    asset: 'XLM', // 'XLM' | 'USDC' | 'EURC'
  },
  summary: {
    title: 'Send 1 test XLM tip',
    detail: 'Verified on-chain with ML-DSA-65 on Stellar Testnet.',
    amount: '1.00',
    asset: 'XLM',
    recipient: 'GBWKCXSAXXPCI4MOB6KRQCPRKZQFVFVSVHQJOLYVX2XE4GKE4LRX5C3Q',
  },
});

console.log(tx.txHash, tx.explorerUrl);`;

const CHALLENGE_SNIPPET = `let meta = { issuedAt: '', expiresAt: '' };

// Pass a lazy loader so the popup opens synchronously inside the click gesture
const signed = await noklet.signChallenge(async () => {
  const res = await fetch('https://noklet.me/api/auth/challenge', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ domain: window.location.host }),
  });
  const ch = await res.json();
  meta = { issuedAt: ch.issuedAt, expiresAt: ch.expiresAt };
  return {
    domain: ch.domain,
    nonce: ch.nonce,
    message: ch.message,
    payloadHex: ch.payloadHex,
  };
});

// Verify ML-DSA-65 signature + C... derivation (+ optional on-chain owner())
const verifyRes = await fetch('https://noklet.me/api/auth/verify', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ ...signed, ...meta }),
});
const verified = await verifyRes.json();`;

const COOP_SNIPPET = `Cross-Origin-Opener-Policy: same-origin-allow-popups`;

function CodeBlock({ title, code }: { title: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore clipboard errors
    }
  };

  return (
    <div className="duna-panel overflow-hidden">
      <div className="flex items-center justify-between border-b border-black/[0.06] px-4 py-2.5">
        <span className="text-[12px] font-medium text-[var(--color-stone)]">{title}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-stone)]/50 px-3 py-1 text-[11px] text-[var(--color-aubergine-ink)] hover:border-[var(--color-espresso)] transition-colors"
        >
          <LineIcon name={copied ? 'check' : 'copy'} size={12} />
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre className="overflow-x-auto p-4 font-mono text-[12.5px] leading-[1.6] text-[var(--color-aubergine-ink)]">
        <code>{code}</code>
      </pre>
    </div>
  );
}

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || '/app';

export default function DocsPage() {
  return (
    <div className="min-h-screen bg-[var(--color-linen)]">
      <header className="w-full bg-[var(--color-paper-white)] border-b border-black/[0.04]">
        <div className="mx-auto flex h-[72px] max-w-[1200px] items-center justify-between px-6">
          <div className="flex items-center gap-3">
            <Link href="/" className="flex items-center gap-2 text-[var(--color-aubergine-ink)]">
              <BrandMark size={18} />
              <span className="text-[16px] font-medium tracking-[-0.02em]">noklet</span>
            </Link>
            <span className="rounded-full bg-[var(--color-bone)] px-2.5 py-0.5 text-[11px] text-[var(--color-graphite)]">
              Docs
            </span>
          </div>

          <nav className="hidden items-center gap-7 text-[14px] text-[var(--color-charcoal)] md:flex">
            <a href="#install" className="hover:text-[var(--color-aubergine-ink)] transition-colors">
              Install
            </a>
            <a href="#transfer" className="hover:text-[var(--color-aubergine-ink)] transition-colors">
              Transfers
            </a>
            <a href="#challenge" className="hover:text-[var(--color-aubergine-ink)] transition-colors">
              Sign-in challenge
            </a>
            <a href="#contracts" className="hover:text-[var(--color-aubergine-ink)] transition-colors">
              Contracts
            </a>
          </nav>

          <a href={APP_URL} className="duna-btn-primary">
            Open wallet
          </a>
        </div>
      </header>

      <main className="mx-auto max-w-[920px] px-6 py-14 md:py-20">
        <div className="max-w-[660px]">
          <p className="text-[12px] uppercase tracking-[0.06em] text-[var(--color-stone)]">
            Developer Quickstart · Stellar Testnet
          </p>
          <h1 className="mt-2 duna-heading-lg text-[40px] text-[var(--color-aubergine-ink)] md:text-[52px]">
            Add Sign in with noklet in minutes.
          </h1>
          <p className="mt-4 text-[17px] leading-[1.6] text-[var(--color-graphite)]">
            Zero-dependency browser SDK using an isolated, end-to-end encrypted popup
            (<code className="font-mono text-[14px]">ECDH P-256 + AES-256-GCM</code>) to unlock a
            deterministic <code className="font-mono text-[14px]">ML-DSA-65</code> Stellar smart
            account.
          </p>
        </div>

        <div className="mt-12 space-y-10">
          <section id="install" className="duna-card p-6 sm:p-8 space-y-5">
            <div>
              <h2 className="duna-subheading text-[22px] text-[var(--color-aubergine-ink)]">
                1. Install
              </h2>
              <p className="mt-1.5 text-[15px] text-[var(--color-graphite)]">
                Works with any Vite, Next.js, or vanilla browser app.
              </p>
            </div>
            <CodeBlock title="Terminal" code={INSTALL_SNIPPET} />
          </section>

          <section id="connect" className="duna-card p-6 sm:p-8 space-y-5">
            <div>
              <h2 className="duna-subheading text-[22px] text-[var(--color-aubergine-ink)]">
                2. Connect a wallet
              </h2>
              <p className="mt-1.5 text-[15px] text-[var(--color-graphite)]">
                Returns only the public <code className="font-mono text-[13px]">C…</code> smart
                account address and ML-DSA-65 public key — never any passkey or secret material.
              </p>
            </div>
            <CodeBlock title="connect.ts" code={CONNECT_SNIPPET} />
          </section>

          <section id="transfer" className="duna-card p-6 sm:p-8 space-y-5">
            <div>
              <h2 className="duna-subheading text-[22px] text-[var(--color-aubergine-ink)]">
                3. Authorize a sponsored transfer
              </h2>
              <p className="mt-1.5 text-[15px] text-[var(--color-graphite)]">
                Supports native <code className="font-mono text-[13px]">XLM</code>, Circle Testnet{' '}
                <code className="font-mono text-[13px]">USDC</code>, and{' '}
                <code className="font-mono text-[13px]">EURC</code> via Soroban SAC. The relayer
                prepares the authorization entry, sponsors fees, and submits after{' '}
                <code className="font-mono text-[13px]">ml_dsa_65_verify</code> passes.
              </p>
            </div>
            <CodeBlock title="transfer.ts" code={TRANSFER_SNIPPET} />
          </section>

          <section id="challenge" className="duna-card p-6 sm:p-8 space-y-5">
            <div>
              <h2 className="duna-subheading text-[22px] text-[var(--color-aubergine-ink)]">
                4. Verify ownership on your backend
              </h2>
              <p className="mt-1.5 text-[15px] text-[var(--color-graphite)]">
                Use the lazy async loader pattern so the popup opens synchronously inside the user’s
                click before your network request completes.
              </p>
            </div>
            <CodeBlock title="challenge.ts" code={CHALLENGE_SNIPPET} />
          </section>

          <section id="popup-checklist" className="duna-card p-6 sm:p-8 space-y-4">
            <h2 className="duna-subheading text-[22px] text-[var(--color-aubergine-ink)]">
              5. Popup &amp; COOP requirements
            </h2>
            <ul className="space-y-2.5 text-[15px] leading-[1.55] text-[var(--color-graphite)]">
              <li>
                Do <strong>not</strong> serve your page with{' '}
                <code className="font-mono text-[13px]">Cross-Origin-Opener-Policy: same-origin</code>{' '}
                — it severs the <code className="font-mono text-[13px]">window.opener</code> link.
              </li>
              <li>
                Call <code className="font-mono text-[13px]">connect()</code>,{' '}
                <code className="font-mono text-[13px]">signTransaction()</code>, or{' '}
                <code className="font-mono text-[13px]">signChallenge()</code> directly from a
                click handler.
              </li>
              <li>
                On mount, call <code className="font-mono text-[13px]">noklet.consumeRedirectResult()</code>{' '}
                to handle WebViews where <code className="font-mono text-[13px]">window.open</code>{' '}
                is disabled.
              </li>
            </ul>
            <CodeBlock title="HTTP response header" code={COOP_SNIPPET} />
          </section>

          <section id="contracts" className="duna-card p-6 sm:p-8 space-y-4">
            <h2 className="duna-subheading text-[22px] text-[var(--color-aubergine-ink)]">
              Verified Stellar Testnet Contracts
            </h2>
            <p className="text-[14px] text-[var(--color-graphite)]">
              Pinned to Rust <code className="font-mono text-[13px]">1.96.0</code> (
              <code className="font-mono text-[13px]">wasm32v1-none</code>) and Stellar CLI{' '}
              <code className="font-mono text-[13px]">30.1.0</code>. Reproducible byte-for-byte
              with <code className="font-mono text-[13px]">--locked</code>.
            </p>
            <dl className="duna-panel p-4 space-y-3 text-[13px]">
              <div className="flex flex-col sm:flex-row sm:justify-between gap-1">
                <dt className="text-[var(--color-stone)]">noklet-factory (Testnet)</dt>
                <dd className="font-mono text-[12px] text-[var(--color-aubergine-ink)] break-all">
                  <a
                    href="https://stellar.expert/explorer/testnet/contract/CBHB3WSIRF2TTHW5ARVEML7PPK6EYZA66VNWN3BAAOMFHCQXVWRLGJCP"
                    target="_blank"
                    rel="noreferrer"
                    className="underline underline-offset-4"
                  >
                    CBHB3WSIRF2TTHW5ARVEML7PPK6EYZA66VNWN3BAAOMFHCQXVWRLGJCP
                  </a>
                </dd>
              </div>
              <div className="flex flex-col sm:flex-row sm:justify-between gap-1 border-t border-black/[0.06] pt-3">
                <dt className="text-[var(--color-stone)]">noklet-account Wasm SHA-256</dt>
                <dd className="font-mono text-[11.5px] text-[var(--color-aubergine-ink)] break-all">
                  8a44d81b3cb1ff0dac76982ae401858f90b0c76ea69df7b2b6b866694eb4ec2e
                </dd>
              </div>
              <div className="flex flex-col sm:flex-row sm:justify-between gap-1 border-t border-black/[0.06] pt-3">
                <dt className="text-[var(--color-stone)]">noklet-factory Wasm SHA-256</dt>
                <dd className="font-mono text-[11.5px] text-[var(--color-aubergine-ink)] break-all">
                  5f5b69a6a3ec80f220bd9ec55846631190787beb2341b3b04d9bbb01647ea0de
                </dd>
              </div>
              <div className="flex flex-col sm:flex-row sm:justify-between gap-1 border-t border-black/[0.06] pt-3">
                <dt className="text-[var(--color-stone)]">Live ML-DSA-65 tx proof</dt>
                <dd className="font-mono text-[12px] text-[var(--color-aubergine-ink)] break-all">
                  <a
                    href="https://stellar.expert/explorer/testnet/tx/09948506597bdf8cdb0f9e6b82c0b76f0ccf874d90fe63887c97e252251b0f43"
                    target="_blank"
                    rel="noreferrer"
                    className="underline underline-offset-4"
                  >
                    09948506597bdf…251b0f43
                  </a>
                </dd>
              </div>
            </dl>
            <div className="flex flex-wrap gap-3 pt-2">
              <a
                href="https://noklet-demo-a.vercel.app/"
                target="_blank"
                rel="noreferrer"
                className="duna-btn-primary inline-flex items-center gap-1.5"
              >
                <span>Demo A (Tip Jar)</span>
                <LineIcon name="arrow-up-right" size={14} />
              </a>
              <a
                href="https://noklet-demo-b.vercel.app/"
                target="_blank"
                rel="noreferrer"
                className="duna-btn-ghost inline-flex items-center gap-1.5"
              >
                <span>Demo B (Poll + Challenge)</span>
                <LineIcon name="arrow-up-right" size={14} />
              </a>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
