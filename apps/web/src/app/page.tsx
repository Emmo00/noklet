'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { BrandMark, LineIcon } from '@/components/BrandMark';
import { NOKLET_PRF_SALT_TEXT } from '@/lib/passkey-prf';

interface RelayStatus {
  configured: boolean;
  factoryConfigured: boolean;
  relayerMode: string;
}

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || '/app';

export default function HomePage() {
  const [relayStatus, setRelayStatus] = useState<RelayStatus | null>(null);

  useEffect(() => {
    fetch('/api/relay')
      .then((res) => res.json())
      .then((json) => setRelayStatus(json))
      .catch(() => setRelayStatus(null));
  }, []);

  return (
    <div className="min-h-screen bg-[var(--color-linen)]">
      {/* Top navigation bar — quiet, editorial */}
      <header className="w-full bg-[var(--color-paper-white)] border-b border-black/[0.04]">
        <div className="mx-auto flex h-[72px] max-w-[1200px] items-center justify-between px-6">
          <Link href="/" className="flex items-center gap-2 text-[var(--color-aubergine-ink)]">
            <BrandMark size={18} />
            <span className="text-[16px] font-medium tracking-[-0.02em]">noklet</span>
          </Link>

          <nav className="hidden items-center gap-7 text-[14px] text-[var(--color-charcoal)] md:flex">
            <a href="#how-it-works" className="hover:text-[var(--color-aubergine-ink)] transition-colors">
              Architecture
            </a>
            <a href="#demos" className="hover:text-[var(--color-aubergine-ink)] transition-colors">
              Live demos
            </a>
            <a href="#security" className="hover:text-[var(--color-aubergine-ink)] transition-colors">
              Security limits
            </a>
            <Link href="/docs" className="hover:text-[var(--color-aubergine-ink)] transition-colors">
              Docs
            </Link>
            <Link href="/prf-test" className="hover:text-[var(--color-aubergine-ink)] transition-colors">
              PRF diagnostic
            </Link>
          </nav>

          <a href={APP_URL} className="duna-btn-primary">
            Open wallet
          </a>
        </div>
      </header>

      {/* Hero — single painted sunset watercolor wash fading into Linen canvas */}
      <section className="noklet-hero-wash w-full">
        <div className="mx-auto max-w-[1200px] px-6 pt-20 pb-20 md:pt-28 md:pb-24">
          <div className="mx-auto max-w-[780px] text-center">
            <div className="mb-7 inline-flex items-center gap-2 rounded-full bg-[var(--color-espresso)] px-3.5 py-1.5 text-[12px] text-white">
              <span>Stellar Protocol 30</span>
              <span className="opacity-50">/</span>
              <span>CAP-0087 ML-DSA-65</span>
            </div>

            <h1 className="duna-display text-[48px] text-[var(--color-aubergine-ink)] sm:text-[64px] md:text-[72px]">
              One quantum-resistant wallet across apps.
            </h1>

            <p className="mx-auto mt-6 max-w-[560px] text-[18px] leading-[1.55] text-[var(--color-graphite)]">
              Create once on noklet.me with Face ID, a fingerprint, or your device PIN. Authorize
              Stellar transactions with native ML-DSA-65 verification and zero seed phrases.
            </p>

            <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
              <a href={APP_URL} className="duna-btn-hero">
                Launch wallet
              </a>
              <Link href="/prf-test" className="duna-btn-ghost px-6 py-4 text-[15px]">
                Run PRF device check
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Three oversized stats */}
      <section className="mx-auto max-w-[1200px] px-6 py-16 md:py-20">
        <div className="grid gap-10 md:grid-cols-3">
          <div>
            <p className="duna-display text-[56px] text-[var(--color-aubergine-ink)] md:text-[72px]">
              1,952 B
            </p>
            <p className="mt-3 text-[14px] text-[var(--color-stone)]">
              ML-DSA-65 public key stored inside your Soroban smart account
            </p>
          </div>
          <div>
            <p className="duna-display text-[56px] text-[var(--color-aubergine-ink)] md:text-[72px]">
              3,309 B
            </p>
            <p className="mt-3 text-[14px] text-[var(--color-stone)]">
              Post-quantum signature verified natively via Protocol 30 CAP-0087
            </p>
          </div>
          <div>
            <p className="duna-display text-[56px] text-[var(--color-aubergine-ink)] md:text-[72px]">
              0
            </p>
            <p className="mt-3 text-[14px] text-[var(--color-stone)]">
              Browser extensions, seed phrases, or classical fallback signers
            </p>
          </div>
        </div>
      </section>

      {/* Architecture cards */}
      <section id="how-it-works" className="mx-auto max-w-[1200px] px-6 py-12 md:py-20">
        <div className="mb-10 max-w-[620px]">
          <h2 className="duna-heading-lg text-[36px] text-[var(--color-aubergine-ink)] md:text-[44px]">
            Built like Sign in with Google. Verified on Stellar.
          </h2>
        </div>

        <div className="grid gap-6 md:grid-cols-3">
          <article className="duna-card p-8">
            <div className="text-[var(--color-charcoal)]">
              <LineIcon name="key" size={24} />
            </div>
            <h3 className="mt-5 duna-subheading text-[22px] text-[var(--color-aubergine-ink)]">
              Deterministic PRF derivation
            </h3>
            <p className="mt-3 text-[16px] leading-[1.6] text-[var(--color-graphite)]">
              Your passkey evaluates the fixed salt{' '}
              <code className="font-mono text-[13px]">{NOKLET_PRF_SALT_TEXT}</code> to derive a
              32-byte seed and regenerate the exact same ML-DSA-65 keypair on any device.
            </p>
          </article>

          <article className="duna-card p-8">
            <div className="text-[var(--color-charcoal)]">
              <LineIcon name="globe" size={24} />
            </div>
            <h3 className="mt-5 duna-subheading text-[22px] text-[var(--color-aubergine-ink)]">
              Cross-origin popup SDK
            </h3>
            <p className="mt-3 text-[16px] leading-[1.6] text-[var(--color-graphite)]">
              Apps call <code className="font-mono text-[13px]">connect()</code>,{' '}
              <code className="font-mono text-[13px]">signChallenge()</code>, and{' '}
              <code className="font-mono text-[13px]">signTransaction()</code>. Strict origin
              checks keep keys inside noklet.me.
            </p>
          </article>

          <article className="duna-card p-8">
            <div className="text-[var(--color-charcoal)]">
              <LineIcon name="shield" size={24} />
            </div>
            <h3 className="mt-5 duna-subheading text-[22px] text-[var(--color-aubergine-ink)]">
              Native Protocol 30 verifier
            </h3>
            <p className="mt-3 text-[16px] leading-[1.6] text-[var(--color-graphite)]">
              <code className="font-mono text-[13px]">__check_auth</code> verifies every 32-byte
              authorization payload using <code className="font-mono text-[13px]">ml_dsa_65_verify</code>{' '}
              with an empty context and zero Ed25519 fallback.
            </p>
          </article>
        </div>
      </section>

      {/* Live cross-domain demos */}
      <section id="demos" className="mx-auto max-w-[1200px] px-6 py-10 md:py-14">
        <div className="duna-panel p-8 md:p-10">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div className="max-w-[540px]">
              <p className="text-[12px] uppercase tracking-[0.06em] text-[var(--color-stone)]">
                Cross-origin verification
              </p>
              <h2 className="mt-2 duna-heading text-[32px] text-[var(--color-aubergine-ink)]">
                Two independent apps. One passkey wallet.
              </h2>
              <p className="mt-3 text-[15px] leading-[1.6] text-[var(--color-graphite)]">
                Connect on Tip Jar, send a live ML-DSA-65 Testnet tip, then open Community Poll on
                another origin to verify the exact same <code className="font-mono text-[13px]">C…</code>{' '}
                address and backend sign-in challenge.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <a
                href="https://noklet-demo-a.vercel.app/"
                target="_blank"
                rel="noreferrer"
                className="duna-btn-primary inline-flex items-center gap-1.5"
              >
                <span>Open Demo A (Tip Jar)</span>
                <LineIcon name="arrow-up-right" size={14} />
              </a>
              <a
                href="https://noklet-demo-b.vercel.app/"
                target="_blank"
                rel="noreferrer"
                className="duna-btn-ghost inline-flex items-center gap-1.5"
              >
                <span>Open Demo B (Poll)</span>
                <LineIcon name="arrow-up-right" size={14} />
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* Live deployment status & honest security limits */}
      <section id="security" className="mx-auto max-w-[1200px] px-6 py-12 pb-24">
        <div className="grid gap-6 md:grid-cols-2">
          <div className="duna-card p-8">
            <h2 className="duna-subheading text-[22px] text-[var(--color-aubergine-ink)]">
              Environment readiness
            </h2>
            <p className="mt-2 text-[15px] leading-[1.6] text-[var(--color-graphite)]">
              Honest status of this deployment — nothing is silently faked or mocked.
            </p>
            <dl className="mt-6 space-y-3 text-[14px]">
              <div className="flex items-center justify-between border-b border-black/[0.06] pb-2.5">
                <dt className="text-[var(--color-stone)]">Factory contract (Testnet)</dt>
                <dd className="font-medium text-[var(--color-aubergine-ink)]">
                  {relayStatus?.factoryConfigured ? 'Configured' : 'Pending deploy'}
                </dd>
              </div>
              <div className="flex items-center justify-between border-b border-black/[0.06] pb-2.5">
                <dt className="text-[var(--color-stone)]">Fee-sponsoring relayer</dt>
                <dd className="font-medium text-[var(--color-aubergine-ink)]">
                  {relayStatus?.configured ? relayStatus.relayerMode : 'Pending env keys'}
                </dd>
              </div>
              <div className="flex items-center justify-between border-b border-black/[0.06] pb-2.5">
                <dt className="text-[var(--color-stone)]">Wallet workspace</dt>
                <dd>
                  <a href={APP_URL} className="underline underline-offset-4 text-[var(--color-aubergine-ink)]">
                    {APP_URL.startsWith('http') ? APP_URL.replace(/^https?:\/\//, '') : APP_URL}
                  </a>
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-[var(--color-stone)]">Real-device PRF check</dt>
                <dd>
                  <Link href="/prf-test" className="underline underline-offset-4 text-[var(--color-aubergine-ink)]">
                    /prf-test
                  </Link>
                </dd>
              </div>
            </dl>
          </div>

          <div className="duna-panel p-8">
            <h2 className="duna-subheading text-[22px] text-[var(--color-aubergine-ink)]">
              Security boundaries (MVP)
            </h2>
            <ul className="mt-4 space-y-3 text-[15px] leading-[1.55] text-[var(--color-graphite)]">
              <li>
                We claim <strong>passkey-unlocked, quantum-resistant transaction authorization</strong>,
                not a fully quantum-proof wallet. Passkey syncing and Stellar’s outer transaction
                envelopes remain classical.
              </li>
              <li>
                The derived ML-DSA-65 secret key exists briefly in popup memory during signing and
                is wiped immediately afterward.
              </li>
              <li>
                Losing the passkey loses access to the wallet. Quantum-resistant recovery, spending
                limits, and key rotation are outside the MVP scope.
              </li>
            </ul>
          </div>
        </div>
      </section>

      <footer className="border-t border-black/[0.06] py-10">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-4 px-6 text-[13px] text-[var(--color-stone)]">
          <div className="flex items-center gap-2 text-[var(--color-aubergine-ink)]">
            <BrandMark size={14} />
            <span className="font-medium">noklet</span>
          </div>
          <p>Built for Stellar Hacks: Full Orbit · Testnet only · Protocol 30 CAP-0087</p>
        </div>
      </footer>
    </div>
  );
}
