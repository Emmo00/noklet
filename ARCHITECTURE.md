# noklet — Architecture & Sprint Plan

**Date:** December 29, 2026  
**Source Brief:** `noklet.me/product.md`  
**Target Event:** Stellar Hacks: Full Orbit (Extended deadline: **Jan 1, 2027 at 09:00 UTC-8 / 18:00 UTC+1**)

> **Note:** Verify the live countdown on DoraHacks before submitting. Several third-party listings show Dec 29, 2026 20:00 UTC, while the DoraHacks extension runs to Jan 1, 2027.

---

## 1. Core Cryptographic & Deterministic Address Design

This resolves the open question from `product.md` (*"how a returning user's account address is found"*):

```text
Passkey (WebAuthn PRF extension, salt = "noklet/ml-dsa-65/v1")
  └─▶ 32-byte deterministic seed (never leaves noklet.me popup)
        └─▶ @noble/post-quantum 0.8.1 → ML-DSA-65 keypair
              ├─ public_key: 1,952 bytes
              └─ secret_key: ephemeral in popup memory only
                    └─▶ salt = sha256(public_key)
                          └─▶ noklet-factory.deploy_account(salt, public_key)
                                └─▶ Deterministic Soroban C... address
```

- **No database lookup required:** Any device holding the same synced passkey re-derives the exact same 32-byte seed → exact same ML-DSA-65 public key → exact same `sha256(public_key)` salt → exact same `C...` smart account address.
- **On-chain deployment:** `noklet-factory` calls `env.deployer().with_current_contract(salt).deploy_v2(account_wasm_hash, (pubkey,))` so the address is deterministic and verifiable across devices and origins.
- **Fixed derivation invariant:** The PRF salt (`noklet/ml-dsa-65/v1`) and key-derivation pipeline **must never change** once users exist, or returning users lose access.
- **On-chain verification (`noklet-account`):** `__check_auth` verifies the 3,309-byte ML-DSA-65 signature against the 32-byte authorization payload using `soroban-sdk 30.1.0` `env.crypto().ml_dsa_65_verify` with an **empty context** (`CAP-0087`, Protocol 30). **No passkey-only or classical Ed25519 fallback signer.**

---

## 2. Monorepo Layout

```text
noklet/
├── contracts/
│   ├── noklet-account/   # soroban-sdk 30.1.0 — stores ML-DSA-65 pubkey, __check_auth via ml_dsa_65_verify
│   └── noklet-factory/   # deterministic deploy_v2(salt = sha256(pubkey)) + address prediction
├── packages/
│   └── sdk/              # @noklet/sdk — connect(), signTransaction(), strict origin-checked postMessage popup bridge
├── apps/
│   ├── web/              # noklet.me — /popup (passkey ceremony, origin + summary approval, signing)
│   │                     #           — / (portfolio: address, XLM & test USDC balances, activity, send)
│   │                     #           — /api/relay (Testnet fee-sponsoring relayer; OpenZeppelin Relayer optional drop-in)
│   ├── demo-a/           # Distinct-origin demo app A (e.g., tip.noklet.me)
│   └── demo-b/           # Distinct-origin demo app B (e.g., poll.noklet.me)
├── DEMO_SCRIPT.md        # Phase 2 Gate (5-beat, ~90s script)
└── ARCHITECTURE.md       # This document
```

### Trust & Security Boundaries
- **Passkeys are RP-ID bound:** Production passkeys **must** be created on `noklet.me`.
- **Popup isolation:** Apps never receive the PRF seed or ML-DSA-65 secret key — only the `C...` address from `connect()` and the signed auth / tx hash (or explicit rejection) from `signTransaction()`.
- **Origin enforcement:** `@noklet/sdk` and `/popup` validate `event.origin` strictly on every `postMessage` exchange and display the requesting origin prominently on every approval prompt.
- **Explicit limits (documented in README):** Short-lived secret key exists in browser memory during signing (XSS on `noklet.me` is a critical threat); no recovery service, spending limits, key rotation, or upgrade path in MVP.

---

## 3. MVP Scope vs. Cut List

### In MVP
1. Real-device WebAuthn PRF test served from `noklet.me` (Build Step 1 gate).
2. `noklet-account` and `noklet-factory` deployed on **Stellar Testnet** (Protocol 30) with at least one verified ML-DSA-65 signature tx hash.
3. `@noklet/sdk` (`connect()`, `signTransaction()`) with strict origin checks.
4. `noklet.me` popup + portfolio web app (address, XLM + test USDC balances, recent activity, send).
5. Sponsored Testnet relay (`/api/relay` or OpenZeppelin Relayer drop-in).
6. Two demo apps on distinct origins (`apps/demo-a`, `apps/demo-b`) using the **same** `noklet` wallet.

### Out of MVP (Do Not Build During Sprint)
- Google / email login
- Recovery services
- Swaps, bridges, fiat off-ramps
- Other chains & Mainnet deployment
- Spending limits / key rotation / contract upgrade path

### Stretch (Only After Feature Complete)
- Publish `noklet-account` to Stellar Registry with a reproducible build
- Add EURC balance display
- SEP-45 backend sign-in challenge verification

---

## 4. Sprint Clock (~66 Hours to Jan 1, 2027 18:00 UTC+1)

| Milestone | Deadline (UTC+1) | Deliverable |
|---|---|---|
| **Phase 2 Gate** | Dec 30, 00:30 | `DEMO_SCRIPT.md` & `ARCHITECTURE.md` approved; toolchain confirmed |
| **Skeleton Deadline** | **Dec 30, 16:30** | PRF verified on real demo device on `noklet.me` + `noklet-account` & `noklet-factory` deployed on Testnet with 1 verified ML-DSA-65 tx + minimal SDK `connect()` |
| **v1 Feature Complete** | Dec 31, 22:00 | End-to-end create/connect/sign/sponsor + Demo App A & B + `noklet.me` portfolio |
| **Code Freeze / Ship** | Jan 1, 07:00 | UI polish, demo video recorded twice, README with Testnet contract IDs & tx hashes |
| **Submit (30m early)** | **Jan 1, 17:30** | DoraHacks submission live before **18:00 UTC+1** close |

### Build Order (Risk-First)
1. **Prove WebAuthn PRF on real demo devices served from `noklet.me`.** *(Hard stop gate: if real devices fail PRF, revisit the key-derivation design immediately.)*
2. **Deploy `noklet-account` + `noklet-factory` to Stellar Testnet** and verify one real ML-DSA-65 signature on-chain.
3. **Build `/popup`, `@noklet/sdk`, and fee sponsorship** (`/api/relay`).
4. **Build Demo App A, Demo App B, and the `noklet.me` portfolio view.**
