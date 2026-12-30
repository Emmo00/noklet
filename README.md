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

## Reproducible Build & Stellar Registry (SEP-58)

Both Soroban contracts are pinned to **Rust `1.96.0`** (`wasm32v1-none`, [contracts/rust-toolchain.toml](contracts/rust-toolchain.toml)) and **Stellar CLI `30.1.0`** with `[package.metadata.stellar]` SEP-58 metadata. Two independent clean builds (`--locked`) matched byte-for-byte and matched our live Testnet deployment:

| Contract | Reproducible Wasm SHA-256 | Size |
|---|---|---|
| `noklet-account` | `8a44d81b3cb1ff0dac76982ae401858f90b0c76ea69df7b2b6b866694eb4ec2e` | `4,331 B` |
| `noklet-factory` | `5f5b69a6a3ec80f220bd9ec55846631190787beb2341b3b04d9bbb01647ea0de` | `2,537 B` |

Independently verify from a clean checkout:

```bash
cd contracts
stellar contract build --package noklet-account --locked
stellar contract build --package noklet-factory --locked
sha256sum target/wasm32v1-none/release/noklet_*.wasm
stellar contract build archive --dry-run
```

- **CI Attestation:** [.github/workflows/contract-reproducible-build.yml](.github/workflows/contract-reproducible-build.yml) runs `cargo test --workspace --locked`, builds both `.wasm` binaries, creates a SEP-58 source archive, and attaches GitHub build provenance attestations (`actions/attest-build-provenance@v2`).
- **Stellar Registry publish script:** `./contracts/scripts/publish-registry.sh noklet-deployer noklet-account 0.1.0 testnet` (requires `cargo install --locked stellar-registry-cli`).

---

## Build Verification Status (Honest Real vs. Pending)

- **Verified:**
  - Real-device WebAuthn PRF on `https://noklet.me/prf-test` (laptop + reload + phone): identical 32-byte seed (`d86efe…7bf34d`), identical 1,952 B ML-DSA-65 pubkey (`63efa5...674404`), 3,309 B signature verified, tampered sig & wrong payload rejected.
  - `@noble/post-quantum@0.8.1` deterministic check + full production builds for `@noklet/sdk`, `@noklet/web`, `@noklet/demo-a`, `@noklet/demo-b`.
  - Soroban `cargo test --workspace` (3/3 `noklet-account` tests passed), Wasm release builds verified **byte-for-byte reproducible** against live Testnet hashes.
  - **Live on-chain `ml_dsa_65_verify` `__check_auth` transfer** on Stellar Testnet (ledger `6513331`, tx `09948506597bdf8cdb0f9e6b82c0b76f0ccf874d90fe63887c97e252251b0f43`) + tampered signature rejected.
  - Real SAC `balance(Address)` reads & transfers (XLM + Test USDC + Test EURC), `fund`, Send, `/popup`, `@noklet/sdk`, Demo App A, Demo App B backend-verified ML-DSA-65 sign-in challenge, Soroban `getEvents` activity feed, and `app.noklet.me` subdomain middleware + shared WebAuthn `rpId`.
- **Pending:**
  1. Push and run `.github/workflows/contract-reproducible-build.yml` on GitHub for public build attestation, then optionally run `publish-registry.sh` (after `cargo install --locked stellar-registry-cli`).
  2. Post-MVP security: quantum-resistant recovery/guardian design, spending limits, key rotation, and upgrade path.

---

## Integrating `@noklet/sdk` (Popup Protocol)

- **COOP Header:** Do **not** serve your app with `Cross-Origin-Opener-Policy: same-origin` — it cuts the `window.opener` link. Use `same-origin-allow-popups` (already configured in `apps/web/next.config.ts`).
- **Popup Security:** `@noklet/sdk` and `noklet.me/popup` open the popup synchronously from the user's click (with an in-page **Continue** retry dialog if blocked, and redirect fallback only if `window.open` does not exist), wait for `NOKLET_LOADED`, validate **both** `event.origin` and `event.source` on every message (never `'*'`), reuse & focus an open popup (200 ms post-reply grace window), clean up all pending requests on `NOKLET_UNLOAD` / `popup.closed` polling / timeout, and encrypt every request and response after the handshake using **ECDH P-256 + AES-256-GCM** (pure Web Crypto, fresh 12-byte IV per message).
- **Async Prep Before Signing:** Pass a lazy loader to `signChallenge(async () => ...)` or `signTransaction(async () => ...)` so any backend `fetch` runs *after* `window.open` instead of expiring the click gesture.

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
