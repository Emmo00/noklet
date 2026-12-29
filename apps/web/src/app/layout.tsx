import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';

const inter = Inter({
  subsets: ['latin'],
  weight: ['400', '500'],
  variable: '--font-inter',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'noklet — Quantum-resistant passkey wallet for Stellar',
  description:
    'Sign in with noklet: one passkey-unlocked, quantum-resistant Stellar smart account wallet (Protocol 30 ML-DSA-65) that works across apps.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={inter.variable}>
      <body className="min-h-screen bg-[var(--color-linen)] text-[var(--color-aubergine-ink)] antialiased">
        {children}
      </body>
    </html>
  );
}
