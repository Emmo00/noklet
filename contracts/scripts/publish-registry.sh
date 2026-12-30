#!/usr/bin/env bash
set -euo pipefail

# Publishes `noklet-account` to the on-chain Stellar Registry (rgstry.xyz) with
# reproducible build checks and a SEP-58 source archive.
#
# Usage:
#   ./contracts/scripts/publish-registry.sh [source-account] [package-name] [version] [network]

SOURCE_ACCOUNT="${1:-noklet-deployer}"
WASM_NAME="${2:-noklet-account}"
BINVER="${3:-0.1.0}"
NETWORK="${4:-testnet}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CONTRACTS_DIR="$SCRIPT_DIR/.."

cd "$CONTRACTS_DIR"

echo "==> Verifying toolchain..."
rustc --version
stellar --version

if ! stellar registry --help >/dev/null 2>&1; then
  echo ""
  echo "ERROR: stellar-registry CLI plugin is not installed."
  echo "Install it with:"
  echo "  cargo install --locked stellar-registry-cli"
  echo "Then re-run this script."
  exit 1
fi

echo "==> Building $WASM_NAME (--locked)..."
mkdir -p /tmp/noklet-registry-dist
stellar contract build --package "$WASM_NAME" --locked --out-dir /tmp/noklet-registry-dist

WASM_FILE="/tmp/noklet-registry-dist/${WASM_NAME//-/_}.wasm"
if [ ! -f "$WASM_FILE" ]; then
  echo "ERROR: Expected Wasm not found at $WASM_FILE"
  exit 1
fi

WASM_SHA256="$(sha256sum "$WASM_FILE" | awk '{print $1}')"
echo "WASM_SHA256=$WASM_SHA256"

echo "==> Generating SEP-58 source archive..."
ARCHIVE_FILE="/tmp/noklet-registry-dist/${WASM_NAME}-v${BINVER}-source.tar.gz"
stellar contract build archive -o "$ARCHIVE_FILE"
echo "SOURCE_ARCHIVE=$ARCHIVE_FILE"
sha256sum "$ARCHIVE_FILE"

echo "==> Publishing $WASM_NAME@$BINVER to Stellar Registry ($NETWORK)..."
stellar registry publish \
  --wasm "$WASM_FILE" \
  --source-account "$SOURCE_ACCOUNT" \
  --network "$NETWORK" \
  --wasm-name "$WASM_NAME" \
  --binver "$BINVER"

echo ""
echo "=== Published $WASM_NAME@$BINVER ($WASM_SHA256) to Stellar Registry ($NETWORK) ==="
