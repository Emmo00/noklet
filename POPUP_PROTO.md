# How Coinbase Wallet talks to apps

Prepared by Claude · 30 December 2026 · From SDK source code and official docs

## Summary

- On the web, the app opens `https://keys.coinbase.com/connect` in a popup and exchanges messages with it using the browser’s `window.postMessage`.
- Requests after the handshake are encrypted end to end between the app’s SDK and the popup (ECDH P-256 key exchange, then AES-256-GCM).
- Apps see a standard EIP-1193 provider: `provider.request({ method, params })`.
- The popup is only one route. An extension or the wallet’s in-app browser injects a provider directly, and a phone wallet can be linked through a relay server (WalletLink).

The SDK side below was read from source. The popup at keys.coinbase.com is not in these repositories, so its internal behaviour is inferred from what the SDK expects or taken from the docs. Nothing here was tested in a live browser.

## Which SDK is which

| Package | What it is | Version checked |
| --- | --- | --- |
| `@base-org/account` | Base Account SDK (passkey smart wallet) | 2.6.0 on npm; source from `base/account-sdk` |
| `@coinbase/wallet-sdk` (published) | Coinbase Wallet SDK: smart wallet, extension and mobile linking | 4.4.0 on npm |
| `@coinbase/wallet-sdk` (GitHub main) | A rewrite with popup protocol v2 and Solana support | 5.0.0, newer than npm latest |

## Connection routes

| Route | When used | Transport |
| --- | --- | --- |
| Injected provider | Extension installed, or the page runs in the wallet’s browser | Direct JavaScript object |
| Popup | Smart wallet on the web | `postMessage` |
| WalletLink (4.x) | Phone wallet linked to a desktop page | WebSocket relay at walletlink.org |

In 4.4.0 the SDK checks `window.coinbaseWalletExtension` first (skipped when `preference.options` is `smartWalletOnly`), then `window.ethereum.isCoinbaseBrowser`. Only if neither exists does it use its own provider. The Base Account SDK checks only for `isCoinbaseBrowser`.

## The popup protocol

### Opening the window

- The SDK calls `window.open` with a 420 × 700 window, centred, named `wallet_<random UUID>`.
- It adds `sdkName`, `sdkVersion`, `origin` and `coop` to the URL query.
- If the browser blocks the popup, the SDK draws an in-page dialog with a **Continue** button. That click is a fresh user gesture, so the retry is usually allowed.
- An open popup is focused and reused.

### Message sequence

```text
App (SDK)                                   Popup (keys.coinbase.com)
    |--- window.open(url?origin=...) ------------->|
    |<-- { event: 'PopupLoaded', id } -------------|
    |--- { requestId, data: version, sdkName,      |
    |      metadata, preference, location } ------>|
    |--- handshake (plaintext, app public key) --->|
    |<-- response (wallet public key, encrypted) --|
    |    both sides derive the same AES key        |
    |--- encrypted { action, chainId } ----------->|
    |                                              |  user approves with passkey
    |<-- encrypted { result, data } ---------------|
    |<-- { event: 'PopupUnload' } -----------------|
```

### Message shapes

```ts
// Control messages (never encrypted)
{ id, event: 'PopupLoaded' | 'PopupUnload' }

// Request, app to popup
{
  id,              // random UUID
  correlationId,   // for telemetry
  sender,          // app's public key, hex
  content: { handshake: { method, params } }
        // or { encrypted: { iv, cipherText } }
  timestamp
}

// Response, popup to app
{
  id,
  requestId,       // equals the request's id
  sender,          // wallet's public key, hex
  content: { encrypted: { iv, cipherText } }
        // or { failure: error }
  timestamp
}
```

Decrypted, a request is `{ action, chainId }`, where `action` is the JSON-RPC call. A response is `{ result: { value } | { error }, data? }`, where `data` can carry chain RPC URLs, native currencies and wallet capabilities.

### Security checks

- The app sends only to the wallet’s origin (`postMessage(msg, url.origin)`), never `*`.
- The app ignores any incoming message whose `event.origin` is not that origin.
- Replies are matched to requests by `requestId`.
- Each AES-GCM message gets a fresh 12-byte IV.
- The handshake itself is plaintext, so trust in the key exchange rests on the browser’s origin checks.

### Closing and failure

- On `PopupUnload` the SDK closes the window if needed and rejects every pending request as user rejected.
- The Base docs say the popup stays open for 200 ms after replying, so an immediate follow-up request can reuse it. A later one needs a new popup, which the browser may block.
- The communicator code sets no timeout and does not poll `popup.closed`. If `PopupUnload` never arrives, a request could stay pending.

## Request flows

### First connection (`eth_requestAccounts`, Base Account SDK)

1. The popup opens and the load exchange runs.
2. The SDK sends a `handshake` to swap public keys.
3. It then sends an encrypted `wallet_connect`.
4. The user signs in and approves in the popup.
5. The SDK stores the accounts and returns them to the app.

### First connection (Coinbase Wallet SDK 4.4.0)

There is one extra step at the start. The SDK posts a `selectSignerType` message and the popup answers `scw` (smart wallet) or `walletlink` (phone wallet). The choice is saved. For `scw`, the handshake and encrypted flow follow. For `walletlink`, the popup sends `WalletLinkSessionRequest`, the app replies with `WalletLinkUpdate` carrying the session, and sends another when the phone has connected.

### Signing after connection

| Request | Where it goes |
| --- | --- |
| `personal_sign`, typed data, `eth_sendTransaction`, `wallet_sendCalls` | Popup, encrypted |
| `eth_accounts`, `eth_chainId` | Answered from SDK state |
| Other read calls, such as `eth_getBalance` | Chain RPC node, no popup |
| Requests from a sub account | Signed through the app’s sub account signer |

### One-off payment without connecting

`wallet_sendCalls` or `wallet_sign` can run while disconnected. The SDK performs a handshake, sends the request, then discards the session keys.

### Disconnect

The SDK clears keys, accounts, sub accounts and spend permissions, and emits `disconnect`. An unauthorized error (code 4100) also triggers this.

## Mobile linking (WalletLink, 4.x)

1. The app creates a random session ID and 32-byte secret.
2. It opens a WebSocket to the relay and sends `HostSession` with the ID and a `sessionKey`, which is a SHA-256 hash derived from the ID and secret. The secret itself is not sent to the relay.
3. The phone receives the ID and secret through the pairing step (QR code or deep link).
4. The app publishes `Web3Request` events and the phone answers with `Web3Response` events, encrypted with AES-256-GCM using the secret.
5. Heartbeats detect a dead connection, and missed events are fetched on reconnect.

## What changes in 5.0.0

- The load messages become `PopupLoadedV2` and `PopupSetupV2`, with `protocolVersion: 2`.
- Connecting uses `wallet_createSession` with CAIP-25 scopes, which covers both EVM and Solana.
- Encrypted payloads are `{ action }` only; the chain is named inside the request.
- The origin checks and encryption approach stay the same.
- The WalletLink 2.0 file is an empty placeholder.

## Dependencies

**Libraries (Base Account SDK):** `viem` and `ox` (Ethereum encoding and clients), `preact` (in-page dialog), `zustand` (state), `eventemitter3` (provider events), `idb-keyval` (IndexedDB storage), `clsx`, `brotli-wasm` and `@coinbase/cdp-sdk`.

**Browser features:** `window.open`, `postMessage`, Web Crypto and `localStorage`.

**Hosted services:** keys.coinbase.com (approval popup), rpc.wallet.coinbase.com (call status and permissions), chain RPC nodes, and walletlink.org (4.x mobile linking).

## Integration checklist

```ts
import { createBaseAccountSDK } from '@base-org/account';

const sdk = createBaseAccountSDK({ appName: 'My App', appChainIds: [8453] });
const provider = sdk.getProvider();

// Call from a click handler
const accounts = await provider.request({ method: 'eth_requestAccounts' });
```

- Do not serve your page with `Cross-Origin-Opener-Policy: same-origin`. It cuts the link between your page and the popup. Use `same-origin-allow-popups`.
- Avoid slow work between the user’s click and the request, or the popup may be blocked.
- The SDK keeps its session, including its session keys, in `localStorage`, so protect your site against script injection.

## Sources

- [base/account-sdk](https://github.com/base/account-sdk): `Communicator.ts`, `Signer.ts`, `cipher.ts`, `web.ts`
- [coinbase/coinbase-wallet-sdk](https://github.com/coinbase/coinbase-wallet-sdk): main branch, `core/transport/popup`
- [@coinbase/wallet-sdk on npm](https://www.npmjs.com/package/@coinbase/wallet-sdk): 4.4.0 build
- [Base docs: popup tips](https://docs.base.org/base-account/more/troubleshooting/usage-details/popups)
