# `@noklet/sdk`

Zero-dependency browser SDK for integrating **Sign in with noklet** — a passkey-unlocked, quantum-resistant (**ML-DSA-65**, Protocol 30 `CAP-0087`) Stellar smart account wallet that works across independent origins.

- **Docs:** https://noklet.me/docs
- **Wallet:** https://app.noklet.me
- **Source:** https://github.com/Emmo00/noklet

## Install

```bash
npm install @noklet/sdk
# or
pnpm add @noklet/sdk
```

## Quickstart

```ts
import { createNokletClient } from '@noklet/sdk';

const noklet = createNokletClient({
  popupUrl: 'https://noklet.me',
});

// 1. Connect (call directly inside a click handler)
const account = await noklet.connect();
console.log(account.address); // Deterministic Soroban C... address

// 2. Send a sponsored Testnet transfer (XLM, USDC, or EURC)
const tx = await noklet.signTransaction({
  transfer: {
    from: account.address,
    to: 'G...',
    amount: '1',
    asset: 'XLM',
  },
  summary: {
    title: 'Send 1 test XLM tip',
    detail: 'Verified on-chain with ML-DSA-65 on Stellar Testnet.',
    amount: '1.00',
    asset: 'XLM',
    recipient: 'G...',
  },
});
console.log(tx.txHash, tx.explorerUrl);
```

## Backend Sign-In Challenge (Lazy Loader Pattern)

Pass a lazy async loader so the popup opens **synchronously from the user's click** before your backend `fetch` expires the browser gesture:

```ts
const signed = await noklet.signChallenge(async () => {
  const res = await fetch('https://noklet.me/api/auth/challenge', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ domain: window.location.host }),
  });
  const ch = await res.json();
  return {
    domain: ch.domain,
    nonce: ch.nonce,
    message: ch.message,
    payloadHex: ch.payloadHex,
  };
});

// Verify server-side (checks ML-DSA-65 signature, C... derivation, and optional on-chain owner())
await fetch('https://noklet.me/api/auth/verify', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ ...signed, issuedAt, expiresAt }),
});
```

## Redirect Fallback (WebViews without `window.open`)

If `window.open` exists but is blocked, `@noklet/sdk` displays a built-in **Continue** retry dialog inside a fresh click gesture. Only when `window.open` is unavailable does it fall back to a same-tab redirect. On mount, consume any returned result:

```ts
const result = noklet.consumeRedirectResult();
if (result?.ok) {
  // result.action is 'connect' | 'sign' | 'challenge'
}
```

## Integration Requirements

- **COOP Header:** Do **not** serve your app with `Cross-Origin-Opener-Policy: same-origin` (it cuts `window.opener`). Use `same-origin-allow-popups`.
- **Encryption:** After `NOKLET_LOADED`, every request and response between your app and `noklet.me/popup` is end-to-end encrypted with **ECDH P-256 + AES-256-GCM** (pure Web Crypto, fresh 12-byte IV per message), with strict `event.origin` and `event.source` validation on both sides.
- **Session cleanup:** Call `noklet.disconnect()` to close the popup and clear pending requests.

## Security Limits (MVP)

We claim **passkey-unlocked, quantum-resistant transaction authorization** — not a fully quantum-proof wallet. Passkey syncing and Stellar's outer fee-payer envelopes remain classical. Private keys never leave `noklet.me`. Currently **Stellar Testnet** only.
