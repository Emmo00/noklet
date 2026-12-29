#!/usr/bin/env bash
set -euo pipefail

SOURCE_ACCOUNT="${1:-noklet-deployer}"
NETWORK="${2:-testnet}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "==> Checking Stellar CLI..."
stellar --version

cd "$SCRIPT_DIR/.."

echo "==> Building Soroban contracts (wasm32v1-none)..."
stellar contract build --package noklet-account
stellar contract build --package noklet-factory

ACCOUNT_WASM="target/wasm32v1-none/release/noklet_account.wasm"
FACTORY_WASM="target/wasm32v1-none/release/noklet_factory.wasm"

echo "==> Uploading noklet-account Wasm to $NETWORK..."
WASM_HASH="$(stellar contract upload \
  --wasm "$ACCOUNT_WASM" \
  --source-account "$SOURCE_ACCOUNT" \
  --network "$NETWORK" | tr -d '[:space:]')"

echo "ACCOUNT_WASM_HASH=$WASM_HASH"

echo "==> Deploying noklet-factory to $NETWORK..."
FACTORY_ID="$(stellar contract deploy \
  --wasm "$FACTORY_WASM" \
  --source-account "$SOURCE_ACCOUNT" \
  --network "$NETWORK" \
  -- --account_wasm_hash "$WASM_HASH" | tr -d '[:space:]')"

echo ""
echo "=== Deployment complete ==="
echo "NEXT_PUBLIC_FACTORY_CONTRACT_ID=$FACTORY_ID"
echo "ACCOUNT_WASM_HASH=$WASM_HASH"
echo ""
echo "Add NEXT_PUBLIC_FACTORY_CONTRACT_ID and RELAYER_SECRET_KEY to apps/web/.env.local"
