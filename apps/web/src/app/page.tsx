import Link from 'next/link';
import { BrandMark, LineIcon } from '@/components/BrandMark';

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || '/app';

const STEPS = [
  {
    title: 'Create a wallet',
    body: 'Your users make a wallet with Face ID, a fingerprint, or a device PIN.',
  },
  {
    title: 'Connect to your app',
    body: 'Add noklet to your app. Users can open the same wallet in every app that uses noklet.',
  },
  {
    title: 'Approve actions',
    body: 'Users see what your app wants to do and approve it with their passkey.',
  },
];

const FEATURES: Array<{ icon: 'layers' | 'globe' | 'key' | 'shield'; title: string; body: string }> = [
  {
    icon: 'layers',
    title: 'Easy to add',
    body: 'Use our SDK to connect users and ask them to approve actions.',
  },
  {
    icon: 'globe',
    title: 'One wallet across apps',
    body: "Your users don't need a new wallet for every app. They can use the same wallet wherever noklet is supported.",
  },
  {
    icon: 'key',
    title: 'No secret keys in your app',
    body: 'Your app gets the wallet address. It never gets the secret key.',
  },
  {
    icon: 'shield',
    title: 'Built for Stellar',
    body: 'noklet uses Stellar smart accounts and ML-DSA-65 signatures to protect wallet actions from future quantum attacks.',
  },
];

const SECURITY = [
  {
    title: 'No seed words',
    body: "Users don't need to write down or store a seed phrase.",
  },
  {
    title: 'Quantum-resistant signing',
    body: 'noklet uses ML-DSA-65 signatures to protect wallet actions from future quantum attacks. This does not make the whole wallet quantum-proof.',
  },
  {
    title: 'Your app never sees the secret key',
    body: 'Wallet signing happens in the noklet popup, away from your app.',
  },
  {
    title: 'Know the limits',
    body: 'Your passkey controls access to your wallet. Losing it can mean losing access. Wallet recovery is not ready yet.',
  },
];

export default function HomePage() {
  return (
    <div className="min-h-screen bg-[var(--color-linen)]">
      <header className="w-full bg-[var(--color-paper-white)] border-b border-black/[0.04]">
        <div className="mx-auto flex h-[72px] max-w-[1200px] items-center justify-between px-6">
          <Link href="/" className="flex items-center gap-2 text-[var(--color-aubergine-ink)]">
            <BrandMark size={18} />
            <span className="text-[16px] font-medium tracking-[-0.02em]">noklet</span>
          </Link>

          <nav className="hidden items-center gap-7 text-[14px] text-[var(--color-charcoal)] md:flex">
            <a href="#how-it-works" className="hover:text-[var(--color-aubergine-ink)] transition-colors">
              How it works
            </a>
            <a href="#demo" className="hover:text-[var(--color-aubergine-ink)] transition-colors">
              Demo
            </a>
            <a href="#security" className="hover:text-[var(--color-aubergine-ink)] transition-colors">
              Security
            </a>
            <Link href="/docs" className="hover:text-[var(--color-aubergine-ink)] transition-colors">
              Docs
            </Link>
          </nav>

          <a href={APP_URL} className="duna-btn-primary">
            Open wallet
          </a>
        </div>
      </header>

      {/* Hero */}
      <section className="noklet-hero-wash w-full">
        <div className="mx-auto max-w-[1200px] px-6 pt-20 pb-20 md:pt-28 md:pb-24">
          <div className="mx-auto max-w-[780px] text-center">
            <div className="mb-7 inline-flex items-center gap-2 rounded-full bg-[var(--color-espresso)] px-3.5 py-1.5 text-[12px] text-white">
              <span>Wallets for Stellar apps</span>
              <span className="opacity-50">/</span>
              <span>Live on testnet</span>
            </div>

            <h1 className="duna-display text-[48px] text-[var(--color-aubergine-ink)] sm:text-[64px] md:text-[72px]">
              One wallet for every app you build.
            </h1>

            <p className="mx-auto mt-6 max-w-[580px] text-[18px] leading-[1.55] text-[var(--color-graphite)]">
              Give your users a simple way to create a wallet, sign in, and approve payments. They
              use one passkey and keep the same Stellar wallet across apps.
            </p>
            <p className="mx-auto mt-3 max-w-[580px] text-[16px] leading-[1.55] text-[var(--color-warm-ash)]">
              No seed words. No wallet setup for every app.
            </p>

            <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
              <Link href="/docs" className="duna-btn-hero">
                Read the docs
              </Link>
              <a href="#demo" className="duna-btn-ghost px-6 py-4 text-[15px]">
                Try the demo
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* How it works */}
      <section id="how-it-works" className="mx-auto max-w-[1200px] px-6 py-16 md:py-24">
        <div className="mb-10 max-w-[620px]">
          <h2 className="duna-heading-lg text-[36px] text-[var(--color-aubergine-ink)] md:text-[44px]">
            One wallet. Three simple steps.
          </h2>
        </div>

        <div className="grid gap-10 md:grid-cols-3">
          {STEPS.map((step, i) => (
            <div key={step.title}>
              <p className="duna-display text-[56px] text-[var(--color-aubergine-ink)] md:text-[72px]">
                {i + 1}
              </p>
              <h3 className="mt-3 duna-subheading text-[22px] text-[var(--color-aubergine-ink)]">
                {step.title}
              </h3>
              <p className="mt-2 text-[16px] leading-[1.6] text-[var(--color-graphite)]">
                {step.body}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Developer features */}
      <section className="mx-auto max-w-[1200px] px-6 py-12 md:py-20">
        <div className="mb-10 max-w-[620px]">
          <h2 className="duna-heading-lg text-[36px] text-[var(--color-aubergine-ink)] md:text-[44px]">
            Everything you need to add a wallet.
          </h2>
        </div>

        <div className="grid gap-6 sm:grid-cols-2">
          {FEATURES.map((f) => (
            <article key={f.title} className="duna-card p-8">
              <div className="text-[var(--color-charcoal)]">
                <LineIcon name={f.icon} size={24} />
              </div>
              <h3 className="mt-5 duna-subheading text-[22px] text-[var(--color-aubergine-ink)]">
                {f.title}
              </h3>
              <p className="mt-3 text-[16px] leading-[1.6] text-[var(--color-graphite)]">{f.body}</p>
            </article>
          ))}
        </div>
      </section>

      {/* Demo */}
      <section id="demo" className="mx-auto max-w-[1200px] px-6 py-10 md:py-14">
        <div className="duna-panel p-8 md:p-10">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div className="max-w-[540px]">
              <h2 className="duna-heading text-[32px] text-[var(--color-aubergine-ink)]">
                One wallet. Two apps.
              </h2>
              <p className="mt-3 text-[15px] leading-[1.6] text-[var(--color-graphite)]">
                Connect to one app, then open another. Your users keep the same wallet. Try it with
                our live demos.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <a
                href="https://noklet-demo-a.vercel.app/"
                target="_blank"
                rel="noreferrer"
                className="duna-btn-primary inline-flex items-center gap-1.5"
              >
                <span>Try Tip Jar</span>
                <LineIcon name="arrow-up-right" size={14} />
              </a>
              <a
                href="https://noklet-demo-b.vercel.app/"
                target="_blank"
                rel="noreferrer"
                className="duna-btn-ghost inline-flex items-center gap-1.5"
              >
                <span>Try Community Poll</span>
                <LineIcon name="arrow-up-right" size={14} />
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* Security */}
      <section id="security" className="mx-auto max-w-[1200px] px-6 py-12 md:py-20">
        <div className="mb-10 max-w-[620px]">
          <h2 className="duna-heading-lg text-[36px] text-[var(--color-aubergine-ink)] md:text-[44px]">
            Built with security in mind.
          </h2>
        </div>

        <div className="grid gap-6 sm:grid-cols-2">
          {SECURITY.map((s) => (
            <div key={s.title} className="duna-panel p-8">
              <h3 className="duna-subheading text-[20px] text-[var(--color-aubergine-ink)]">
                {s.title}
              </h3>
              <p className="mt-2 text-[15px] leading-[1.6] text-[var(--color-graphite)]">{s.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Final CTA */}
      <section className="mx-auto max-w-[1200px] px-6 pb-24 pt-8">
        <div className="duna-card p-10 text-center md:p-14">
          <h2 className="duna-heading-lg text-[36px] text-[var(--color-aubergine-ink)] md:text-[44px]">
            Give your users one wallet.
          </h2>
          <p className="mx-auto mt-3 max-w-[480px] text-[16px] leading-[1.6] text-[var(--color-graphite)]">
            Add noklet to your app and make wallet setup simple.
          </p>
          <div className="mt-7 flex flex-wrap justify-center gap-3">
            <Link href="/docs" className="duna-btn-hero">
              Read the docs
            </Link>
            <a href={APP_URL} className="duna-btn-ghost px-6 py-4 text-[15px]">
              Try noklet
            </a>
          </div>
        </div>
      </section>

      <footer className="border-t border-black/[0.06] py-10">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-4 px-6 text-[13px] text-[var(--color-stone)]">
          <div className="flex items-center gap-2 text-[var(--color-aubergine-ink)]">
            <BrandMark size={14} />
            <span className="font-medium">noklet</span>
          </div>
          <p>Live on Stellar testnet · Mainnet is not available yet</p>
        </div>
      </footer>
    </div>
  );
}
