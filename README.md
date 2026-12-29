# noklet

> **Sign in with noklet:** one passkey-unlocked, quantum-resistant Stellar wallet that works across apps.

Built for **Stellar Hacks: Full Orbit** on **Stellar Testnet (Protocol 30 / CAP-0087)**.

---

## Architecture

```text
Passkey (WebAuthn PRF, fixed salt = "noklet/ml-dsa-65/v1")
  └─▶ 32-byte deterministic seed (popup memory only)
        └─▶ @noble/post-quantum 0.8.1 → ML-DSA-65 keypair (1,952 B pubkey / 3,309 B sig)
              └─▶ salt = sha256(public_key)
                    └─▶ noklet-factory.deploy_account(owner)
                          └─▶ Deterministic Soroban C... smart account
                                └─▶ __check_auth verifies via ml_dsa_65_verify (empty context)
```

| Directory | Purpose |
|---|---|
| `contracts/noklet-account` | Soroban smart account (`soroban-sdk 30.1.0`) verifying ML-DSA-65 signatures natively in `__check_auth` with **no classical Ed25519 or passkey-only fallback** |
| `contracts/noklet-factory` | Deterministic `deploy_v2` factory (`salt = sha256(pubkey)`) so any device with the synced passkey resolves the exact same `C...` address with zero database lookup |
| `packages/sdk` | `@noklet/sdk` — `connect()` and `signTransaction()` over a strict origin-checked popup `postMessage` bridge |
| `apps/web` | `noklet.me` — landing & portfolio (`/`), real-device PRF diagnostic (`/prf-test`), isolated approval popup (`/popup`), and Testnet fee-sponsoring relayer (`/api/relay`) |
| `apps/demo-a` | Demo App A (**Tip Jar**, port `3001`) integrating `@noklet/sdk` |
| `apps/demo-b` | Demo App B (**Community Poll**, port `3002`) proving the same wallet connects across independent origins |

---

## Local Setup & Run

```bash
pnpm install
pnpm build
```

Run the three origins in separate terminals:

```bash
pnpm dev:web      # http://localhost:3000  (noklet.me popup + portfolio + /prf-test)
pnpm dev:demo-a   # http://localhost:3001  (Demo App A: Tip Jar)
pnpm dev:demo-b   # http://localhost:3002  (Demo App B: Community Poll)
```

For production deployment of `apps/web` to `noklet.me`, set `VITE_NOKLET_POPUP_URL=https://noklet.me` when building Demo App A and Demo App B.

---

## Deploy Contracts to Stellar Testnet

Requires **Rust** (`wasm32v1-none` target) and **Stellar CLI 30.x**.

```powershell
# PowerShell
.\contracts\scripts\deploy-testnet.ps1 -SourceAccount noklet-deployer -Network testnet
```

```bash
# Bash / Linux / macOS / WSL
./contracts/scripts/deploy-testnet.sh noklet-deployer testnet
```

Then copy `apps/web/.env.example` to `apps/web/.env.local` and fill in:
- `NEXT_PUBLIC_FACTORY_CONTRACT_ID` — printed by the deploy script
- `RELAYER_SECRET_KEY` — funded Testnet `S...` account (server-only) or configure `OZ_RELAYER_URL`

---

## Build Verification Status (Honest Real vs. Pending)

- **Verified locally (Node 24):** `@noble/post-quantum@0.8.1` deterministic `ml_dsa65.keygen(seed)` (1,952 B pubkey), `ml_dsa65.sign` (3,309 B sig), `ml_dsa65.verify` positive + tampered-sig/wrong-payload rejection; TypeScript builds for `@noklet/sdk`, `@noklet/web`, `@noklet/demo-a`, and `@noklet/demo-b`.
- **Pending (requires real devices + Rust/Stellar CLI):**
  1. Run `https://noklet.me/prf-test` on every real demo phone and laptop.
  2. Compile and deploy `noklet-account` & `noklet-factory` to Stellar Testnet and verify a live ML-DSA-65 `__check_auth` transaction hash.
  3. Wire full SAC transfer unsigned XDR construction in `apps/web` and Demo App A once the factory is live on Testnet (currently, requests without an `xdr` cleanly return `SIGNED_LOCAL_NO_XDR` instead of faking an on-chain tx).

---

## Security Limits (MVP)

We claim **passkey-unlocked, quantum-resistant transaction authorization** — *not* a fully quantum-proof wallet.
- Passkey syncing/enclaves and Stellar's outer fee-payer transaction envelope remain classical.
- The ML-DSA-65 secret key exists briefly in `noklet.me` popup memory during signing and is zeroed (`wipe()`) immediately afterward. XSS on `noklet.me` is a critical threat.
- Losing the passkey loses access to the wallet. Quantum-resistant recovery, spending limits, key rotation, and upgrade paths are outside the MVP.
- The PRF salt (`noklet/ml-dsa-65/v1`) and derivation pipeline must remain fixed forever once users exist.

---

## Documents

- [product.md](product.md) — product and technical brief
- [DESIGN.md](DESIGN.md) — Duna editorial style reference
- [DEMO_SCRIPT.md](DEMO_SCRIPT.md) — 90-second demo script (Phase 2 Gate)
- [ARCHITECTURE.md](ARCHITECTURE.md) — deterministic address design and sprint plan
