param(
  [string]$SourceAccount = "noklet-deployer",
  [string]$Network = "testnet"
)

$ErrorActionPreference = "Stop"

Write-Host "==> Checking Stellar CLI..."
stellar --version

Write-Host "==> Building Soroban contracts (wasm32v1-none)..."
Push-Location (Join-Path $PSScriptRoot "..")
try {
  stellar contract build --package noklet-account
  stellar contract build --package noklet-factory

  $accountWasm = "target/wasm32v1-none/release/noklet_account.wasm"
  $factoryWasm = "target/wasm32v1-none/release/noklet_factory.wasm"

  Write-Host "==> Uploading noklet-account Wasm to $Network..."
  $wasmHash = (stellar contract upload `
    --wasm $accountWasm `
    --source-account $SourceAccount `
    --network $Network).Trim()

  Write-Host "ACCOUNT_WASM_HASH=$wasmHash"

  Write-Host "==> Deploying noklet-factory to $Network..."
  $factoryId = (stellar contract deploy `
    --wasm $factoryWasm `
    --source-account $SourceAccount `
    --network $Network `
    -- --account_wasm_hash $wasmHash).Trim()

  Write-Host ""
  Write-Host "=== Deployment complete ==="
  Write-Host "NEXT_PUBLIC_FACTORY_CONTRACT_ID=$factoryId"
  Write-Host "ACCOUNT_WASM_HASH=$wasmHash"
  Write-Host ""
  Write-Host "Add NEXT_PUBLIC_FACTORY_CONTRACT_ID and RELAYER_SECRET_KEY to apps/web/.env.local"
} finally {
  Pop-Location
}
