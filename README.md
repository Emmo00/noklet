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
| `apps/demo-a` | Demo App A (**Tip Jar**, port `3001`) integrating `@noklet/sdk` — [live](https://noklet-demo-a.vercel.app/) |
| `apps/demo-b` | Demo App B (**Community Poll**, port `3002`) proving the same wallet connects across independent origins — [live](https://noklet-demo-b.vercel.app/) |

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

## Verified Stellar Testnet Deployment (Protocol 30)

| Item | Value |
|---|---|
| `noklet-account` Wasm Hash | `8a44d81b3cb1ff0dac76982ae401858f90b0c76ea69df7b2b6b866694eb4ec2e` ([upload tx](https://stellar.expert/explorer/testnet/tx/1cf5a159c71d62dc3e356c54a85a6f25ec4a7cc422121dc46300304b41210ae4)) |
| `noklet-factory` Contract ID | [`CBHB3WSIRF2TTHW5ARVEML7PPK6EYZA66VNWN3BAAOMFHCQXVWRLGJCP`](https://stellar.expert/explorer/testnet/contract/CBHB3WSIRF2TTHW5ARVEML7PPK6EYZA66VNWN3BAAOMFHCQXVWRLGJCP) ([deploy tx](https://stellar.expert/explorer/testnet/tx/7b32dc7f11b41d0b781322b59c150d2abcba39d61089025d74b9f0af887fe425)) |
| Sample deployed `noklet-account` | [`CAWIRGP5EK5XMZ3V7CWI5K5ITZN26PKCYFOKYKTK2G47HZKPOHAATNKL`](https://stellar.expert/explorer/testnet/contract/CAWIRGP5EK5XMZ3V7CWI5K5ITZN26PKCYFOKYKTK2G47HZKPOHAATNKL) ([deploy tx](https://stellar.expert/explorer/testnet/tx/0f785873621cbeca70a62d58c8316c2550afbb4d8a8d8a81b0df7e845aa5a9e0)) |
| Sample funding (5 XLM via native XLM SAC) | [`7c203f58bc2d544fc58d0f560a1fce86bdee869ad124282b9fe1c0c86f7f8991`](https://stellar.expert/explorer/testnet/tx/7c203f58bc2d544fc58d0f560a1fce86bdee869ad124282b9fe1c0c86f7f8991) |
| **Live ML-DSA-65 `__check_auth` transfer (1 XLM)** | [`09948506597bdf8cdb0f9e6b82c0b76f0ccf874d90fe63887c97e252251b0f43`](https://stellar.expert/explorer/testnet/tx/09948506597bdf8cdb0f9e6b82c0b76f0ccf874d90fe63887c97e252251b0f43) (ledger `6513331`, tampered sig rejected) |
| Deployer / Testnet sponsor | `GBWKCXSAXXPCI4MOB6KRQCPRKZQFVFVSVHQJOLYVX2XE4GKE4LRX5C3Q` |

- `compute_address` on-chain matches `deriveDeterministicAddress()` in `apps/web/src/lib/stellar.ts` **character-for-character**.
- `owner()` on the sample deployed account returns the exact 1,952-byte ML-DSA-65 public key, and `is_deployed()` returns `true`.
- End-to-end native XLM SAC `transfer` authorized by a **3,309-byte ML-DSA-65 signature** verified on-chain via Protocol 30 `CAP-0087` `ml_dsa_65_verify` (balance dropped from `5.00 XLM` to `4.00 XLM`), while a tampered signature was rejected during simulation.

---

## Build Verification Status (Honest Real vs. Pending)

- **Verified:**
  - Real-device WebAuthn PRF on `https://noklet.me/prf-test` (laptop + reload + phone): identical 32-byte seed (`d86efe…7bf34d`), identical 1,952 B ML-DSA-65 pubkey (`63efa5...674404`), 3,309 B signature verified, tampered sig & wrong payload rejected.
  - `@noble/post-quantum@0.8.1` deterministic check + full production builds for `@noklet/sdk`, `@noklet/web`, `@noklet/demo-a`, `@noklet/demo-b`.
  - Soroban `cargo test --workspace` (3/3 `noklet-account` tests passed), Wasm release builds (`noklet_account.wasm` 4,331 B, `noklet_factory.wasm` 2,537 B), Testnet upload/deploy, and live `deploy_account` parity check.
  - **Live on-chain `ml_dsa_65_verify` `__check_auth` transfer** on Stellar Testnet (ledger `6513331`, tx `09948506597bdf8cdb0f9e6b82c0b76f0ccf874d90fe63887c97e252251b0f43`) + tampered signature rejected.
  - Real SAC `balance(Address)` reads (XLM + USDC), `fund` (10 Testnet XLM), `prepare`, and `submit` wired in `/api/relay`, `apps/web` Send form, `/popup`, `@noklet/sdk`, and Demo App A (`Send 1 test XLM tip`).
- **Pending:**
  1. Set `NEXT_PUBLIC_FACTORY_CONTRACT_ID` and `RELAYER_SECRET_KEY` in production hosting env vars for `noklet.me`, and deploy Demo App A & B on separate origins.
  2. Test the full browser flow on `noklet.me` (create passkey → deploy → fund 10 XLM → Send / Tip from Demo App A → reconnect on Demo App B).
  3. SEP-45 backend sign-in challenge verification.
  4. Stellar Registry reproducible build for `noklet-account` + EURC balance support.
  5. Post-MVP security: quantum-resistant recovery/guardian design, spending limits, key rotation, and upgrade path.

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
