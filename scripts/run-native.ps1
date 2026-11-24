# DevilChain — run without Docker on Windows (PowerShell).
#
#   powershell -ExecutionPolicy Bypass -File scripts\run-native.ps1
#   powershell -ExecutionPolicy Bypass -File scripts\run-native.ps1 all
#
# Needs Rust (cargo) and Node.js 18+. The chain is stored in .\data\chain,
# so nothing else has to be installed.

param([string]$Profile = "core")

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

$Data = Join-Path $Root "data\chain"
New-Item -ItemType Directory -Force -Path $Data, (Join-Path $Root "logs") | Out-Null

if (-not (Get-Command cargo -ErrorAction SilentlyContinue)) { throw "cargo not found - install Rust from https://rustup.rs" }
if (-not (Get-Command npm -ErrorAction SilentlyContinue))   { throw "npm not found - install Node.js 18+" }

Write-Host "==> building the node (release)"
cargo build --release --manifest-path core/Cargo.toml

$env:DEVIL_DB_PATH = $Data
$env:NODE_PORT = "8545"
$env:GRAPHQL_PORT = "8546"
$env:P2P_PORT = "30303"
$env:BLOCK_TIME = "3"
$env:MINER_ADDR = "db1xmining_pool_devilchain_000000000"
$env:MINER_STAKE = "500000000"
$env:MINING_ENABLED = "true"
$env:CHAIN_NAME = "DevilChain"
$env:NETWORK_MODE = "testnet"
$env:UNBONDING_BLOCKS = "100"
$env:FAUCET_COOLDOWN_SECS = "21600"
$env:RUST_LOG = "info"

$node = Start-Process -PassThru -NoNewWindow `
  -FilePath (Join-Path $Root "core\target\release\devilchain-node.exe") `
  -RedirectStandardOutput (Join-Path $Root "logs\node.log") `
  -RedirectStandardError (Join-Path $Root "logs\node.err.log")

for ($i = 0; $i -lt 60; $i++) {
  try { Invoke-RestMethod "http://127.0.0.1:8545/api/status" -TimeoutSec 2 | Out-Null; break } catch { Start-Sleep 1 }
}

$env:NEXT_PUBLIC_API_URL = "http://localhost:8545"
$env:NEXT_PUBLIC_BRIDGE_URL = "http://localhost:8549"
$env:NEXT_PUBLIC_AI_URL = "http://localhost:8547"
$env:NEXT_PUBLIC_SCAN_URL = "http://localhost:3000"

function Start-Ui($dir, $port) {
  $path = Join-Path $Root $dir
  if (-not (Test-Path (Join-Path $path "node_modules"))) {
    Push-Location $path; npm install --no-audit --no-fund; Pop-Location
  }
  Write-Host "==> $dir on :$port"
  Start-Process -PassThru -NoNewWindow -WorkingDirectory $path -FilePath "cmd.exe" -ArgumentList "/c npm run dev"
}

$scan = Start-Ui "explorer" 3000
$wallet = Start-Ui "wallet-web" 3003

Write-Host @"

DevilChain is running without Docker:
  DevilScan   http://localhost:3000
  DevilWallet http://localhost:3003
  REST API    http://localhost:8545/api/status
  GraphQL     http://localhost:8546/graphql

Chain data: $Data   Logs: $Root\logs
Press Ctrl+C to stop (or close this window).

"@

try { Wait-Process -Id $node.Id } finally {
  foreach ($p in @($scan, $wallet)) { if ($p -and -not $p.HasExited) { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue } }
  if (-not $node.HasExited) { Stop-Process -Id $node.Id -Force -ErrorAction SilentlyContinue }
}
