noklet: product and technical brief
Prepared for a collaborating agent · 29 December 2026
Summary
noklet is a passkey wallet for Stellar that apps can embed, with quantum-resistant transaction authorization. A user creates one wallet on noklet.me, uses it in any integrated app, and views their portfolio on the noklet web app. It combines the ease of “Sign in with Google” with an embedded wallet in the style of Privy or Coinbase Wallet.
Pitch: Sign in with noklet: one quantum-resistant Stellar wallet that works across apps.
Current status: concept with a local proof of the core signing path. The app, SDK and testnet deployment are not built yet.
Problem and users
• End users face browser extensions and seed phrases, and often end up with a separate wallet inside each app.
• Developers, the primary market, want easy onboarding without building key management or locking users into their app.
End-to-end capabilities (MVP, planned)
1. Create a wallet
1.  The user clicks “Sign in with noklet” and a popup opens on noklet.me.
2.  The user creates a passkey with Face ID, a fingerprint or a device PIN.
3.  The popup derives an ML-DSA-65 key pair from the passkey.
4.  A smart account holding the public key is deployed on Stellar testnet, with fees sponsored.
5.  The app receives the account address, never any secret.
2. Connect from another app
The same passkey recreates the same key, so the user reaches the same account. The popup shows which app is asking and the user approves. Proving sign-in to an app’s backend needs a signed challenge; SEP-45 is the proposed standard to evaluate.
3. Sign and send a transaction
1.  The app builds a transaction and calls the SDK.
2.  The popup shows the requesting origin and a readable account of what will happen.
3.  The user verifies with the passkey.
4.  The popup signs the 32-byte authorization payload with ML-DSA-65.
5.  A relayer sponsors and submits the transaction, and the account contract verifies the signature.
6.  The app receives the transaction hash or a clear error.
4. Receive and view assets
The noklet web app shows the address, balances (XLM and test USDC first) and recent activity, and lets the user send funds without a third-party app.
Developer SDK (proposed)
• connect() returns the user’s account address.
• signTransaction(transaction) opens the approval popup and returns the signed authorization or a rejection.
The demo is two apps on different domains using one noklet wallet.
Architecture
Component	Responsibility
SDK	Runs in the developer’s app; opens the popup and exchanges messages with strict origin checks
noklet.me popup	Passkey ceremony, key derivation, approval screen, signing
noklet web app	Portfolio, receive and send
Smart account contract	Stores the ML-DSA-65 public key and verifies each authorization
Relayer	Sponsors fees and submits; OpenZeppelin’s relayer is proposed
Passkeys are bound to the domain, so production passkeys must be created for noklet.me.
Signing design
• The passkey’s PRF extension, evaluated with the salt noklet/ml-dsa-65/v1, gives a 32-byte seed.
• The seed generates the ML-DSA-65 key pair (@noble/post-quantum 0.8.1). The public key is 1,952 bytes and a signature is 3,309 bytes.
• The contract (soroban-sdk 30.1.0) verifies in __check_auth using ml_dsa_65_verify, with an empty context. This needs Protocol 30.
• The salt and derivation must stay fixed, or existing users lose access.
• There must be no passkey-only or classical fallback signer.
What has been verified
• In Chromium with a simulated authenticator on localhost, PRF produced the same key after a page reload.
• In a local Soroban test, a smart account accepted the browser-made signature and rejected a tampered signature and a wrong payload.
Not verified: real phones and laptops, testnet deployment and fees, the cross-domain popup, account recovery after sign-in, the relayer, and Smart Account Kit integration.
Security limits and open questions
• Claim “passkey-unlocked, quantum-resistant transaction authorization”, not a fully quantum-proof wallet. Passkey syncing and Stellar’s own transaction signatures are not made quantum-resistant.
• The secret key exists briefly in browser memory, so malicious code on noklet.me could steal it.
• Losing the passkey loses the wallet. Recovery is undesigned, and any recovery key must also be quantum-resistant.
• The test contract has no spending limits, key rotation or upgrade path.
• Still to decide: how a returning user’s account address is found (one option is to derive it from the public key).
Scope
Out of the MVP: Google or email login, recovery services, swaps, bridges, fiat off-ramps, other chains and mainnet.
Later, if time allows: publish the contract to Stellar Registry with a reproducible build, and add EURC balances.
Build order
1.  Test PRF on the real demo devices, served from noklet.me. If it fails, revisit the design.
2.  Deploy the account contract to testnet and verify one signature there.
3.  Build the popup and SDK, then fee sponsorship.
4.  Build the two demo apps and the portfolio page.
Hackathon context
Stellar Hacks: Full Orbit. Judging: working product 30, innovation 25, market fit 25, code quality 20. Entries need a public repository, run instructions and a verifiable testnet or mainnet deployment, and only work done during the event is scored.
Deadline needs checking: several listings say 29 December 2026 at 20:00 UTC, which has passed; one builder’s note says the DoraHacks countdown shows 1 January 2027. Confirm on DoraHacks before building for this event.