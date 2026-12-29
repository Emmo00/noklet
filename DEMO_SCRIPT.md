# noklet — Demo Script (Phase 2 Gate)

**Runtime target:** ~90 seconds  
**Format:** Async screencast with clear voiceover (Stellar Hacks: Full Orbit — DoraHacks)  
**Pitch:** *Sign in with noklet: one quantum-resistant Stellar wallet that works across apps.*

---

## Five-Beat Script

### 1. The Problem (~10s)
> **Maya** is a developer building a Stellar app — and every time a new user clicks "Connect Wallet," she loses them to browser extensions, 12-word seed phrases, and per-app siloed wallets.

### 2. The "Before" (~15s)
> Today on Stellar, onboarding a normal user means installing Freighter, backing up a seed phrase, and funding XLM for fees — or locking them into an embedded wallet that only works inside one app. Worse, almost every wallet out there still signs authorizations with classical Ed25519 keys alone.

*(Visual: quick split of clunky seed-phrase/extension flow vs. blank login screen.)*

### 3. The Trigger (~20s)
> On **Demo App A** (`tip.noklet.me`), Maya clicks **"Sign in with noklet."**  
> A clean `noklet.me` popup opens. She verifies once with **Face ID / fingerprint / device PIN** (WebAuthn PRF).  
> Under the hood, `noklet.me` deterministically derives her **ML-DSA-65 post-quantum keypair** (1,952-byte public key), deploys her Protocol 30 smart account via our factory with **sponsored fees**, and hands App A only her `C...` address — **never any secret**.

*(Visual: live click on Demo App A → `noklet.me` popup → passkey ceremony → `C...` address appears in App A with zero extension and zero gas funded.)*

### 4. The "Aha" (~35s — *this is the entire demo*)
> First, on **Demo App A**, Maya sends a **1 test USDC tip**. The `noklet.me` popup shows the exact requesting origin (`tip.noklet.me`) and a plain-English summary. She taps her passkey; the popup signs the 32-byte authorization payload with a **3,309-byte ML-DSA-65 signature**. Our relayer sponsors fees and submits it to Stellar Testnet, where Soroban Protocol 30 verifies it natively in `__check_auth` via **`ml_dsa_65_verify` (`CAP-0087`)**. We open the live Stellar Expert link — verified on-chain.
>
> Now watch what happens when Maya opens **Demo App B** on a completely different domain (`poll.noklet.me`). She clicks **"Sign in with noklet,"** taps the **same passkey** — and lands in the **exact same `C...` wallet**, with zero setup, zero seed phrase, and her updated balance immediately visible on **`noklet.me`**.

*(Visual: approve tip → live Stellar Expert tx link showing Testnet confirmation → switch tab to Demo App B on different origin → click Sign in → identical `C...` address matches App A → switch to `noklet.me` portfolio showing updated balance + activity.)*

### 5. The Close (~10s)
> **Sign in with noklet:** one passkey-unlocked, quantum-resistant Stellar wallet that works across every app — powered by Protocol 30 `CAP-0087` ML-DSA-65.  
> Next: reproducible Stellar Registry verification, quantum-resistant social/guardian recovery, and SEP-45 backend sign-in proofs.

---

## Demo Honesty Callout (Keep Visible in Video & README)
We claim **passkey-unlocked, quantum-resistant transaction authorization** — *not* a fully quantum-proof wallet.
- **What IS quantum-resistant:** Soroban smart-account `__check_auth` authorization verification uses native Protocol 30 `CAP-0087` **ML-DSA-65** (empty context, no classical fallback signer).
- **What is NOT quantum-resistant yet:** Platform passkey syncing/enclaves and Stellar's outer fee-payer/transaction envelope remain classical Ed25519.
- **Out of MVP:** Key recovery (losing the passkey loses the wallet), spending limits/key rotation, Google/email login, swaps, bridges, fiat off-ramps, and mainnet.
