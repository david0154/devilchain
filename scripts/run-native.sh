#!/usr/bin/env bash
# DevilChain — run the whole stack WITHOUT Docker (low-resource mode).
#
#   bash scripts/run-native.sh          # node + explorer + wallet
#   bash scripts/run-native.sh all      # + bridge + AI (needs python deps)
#
# Requirements: Rust (cargo), Node.js 18+ (npm). No Docker, no database server —
# the node stores the chain in an embedded sled database under ./data/chain.
#
# Ctrl+C stops everything it started.

set -euo pipefail
cd "$(dirname "$0")/.."

PROFILE="${1:-core}"
ROOT="$(pwd)"
DATA="$ROOT/data/chain"
mkdir -p "$DATA" "$ROOT/logs"

command -v cargo >/dev/null || { echo "cargo not found — install Rust from https://rustup.rs"; exit 1; }
command -v npm   >/dev/null || { echo "npm not found — install Node.js 18+"; exit 1; }

echo "==> building the node (release)"
cargo build --release --manifest-path core/Cargo.toml

export DEVIL_DB_PATH="$DATA"
export NODE_PORT="${NODE_PORT:-8545}"
export GRAPHQL_PORT="${GRAPHQL_PORT:-8546}"
export P2P_PORT="${P2P_PORT:-30303}"
export BLOCK_TIME="${BLOCK_TIME:-3}"
export MINER_ADDR="${MINER_ADDR:-db1xmining_pool_devilchain_000000000}"
export MINER_STAKE="${MINER_STAKE:-500000000}"
export MINING_ENABLED="${MINING_ENABLED:-true}"
export CHAIN_NAME="${CHAIN_NAME:-DevilChain}"
export NETWORK_MODE="${NETWORK_MODE:-testnet}"
export UNBONDING_BLOCKS="${UNBONDING_BLOCKS:-100}"
export FAUCET_COOLDOWN_SECS="${FAUCET_COOLDOWN_SECS:-21600}"
export RUST_LOG="${RUST_LOG:-info}"
# Optional:
#   export DEV_ADMIN_PUBKEY=<64 hex public key>
#   export ADMIN_TOTP_SECRET=<base32, legacy fallback>

PIDS=()
cleanup() {
  echo
  echo "==> stopping"
  for pid in "${PIDS[@]:-}"; do kill "$pid" 2>/dev/null || true; done
  wait 2>/dev/null || true
}
trap cleanup EXIT INT TERM

echo "==> node on :$NODE_PORT (REST) / :$GRAPHQL_PORT (GraphQL)"
"$ROOT/core/target/release/devilchain-node" 2>&1 | tee "$ROOT/logs/node.log" &
PIDS+=($!)

# wait for the node before starting the UIs
for _ in $(seq 1 60); do
  if curl -fsS "http://127.0.0.1:$NODE_PORT/api/status" >/dev/null 2>&1; then break; fi
  sleep 1
done

start_next() {
  local dir="$1" port="$2" name="$3"
  echo "==> $name on :$port"
  ( cd "$ROOT/$dir"
    [ -d node_modules ] || npm install --no-audit --no-fund
    NEXT_PUBLIC_API_URL="http://localhost:$NODE_PORT" \
    NEXT_PUBLIC_BRIDGE_URL="http://localhost:${BRIDGE_PORT:-8549}" \
    NEXT_PUBLIC_AI_URL="http://localhost:${AI_PORT:-8547}" \
    NEXT_PUBLIC_SCAN_URL="http://localhost:3000" \
    npm run dev ) 2>&1 | tee "$ROOT/logs/$name.log" &
  PIDS+=($!)
}

start_next explorer 3000 explorer
start_next wallet-web 3003 wallet

if [ "$PROFILE" = "all" ]; then
  echo "==> bridge on :8549"
  ( cd "$ROOT/bridge"
    [ -d .venv ] || python -m venv .venv
    . .venv/Scripts/activate 2>/dev/null || . .venv/bin/activate
    pip install -q -r requirements.txt
    PORT=8549 python src/main.py ) 2>&1 | tee "$ROOT/logs/bridge.log" &
  PIDS+=($!)

  echo "==> AI guard on :8547"
  ( cd "$ROOT/ai"
    [ -d .venv ] || python -m venv .venv
    . .venv/Scripts/activate 2>/dev/null || . .venv/bin/activate
    pip install -q -r requirements.txt
    python api.py ) 2>&1 | tee "$ROOT/logs/ai.log" &
  PIDS+=($!)
fi

cat <<EOF

DevilChain is running without Docker:
  DevilScan   http://localhost:3000
  DevilWallet http://localhost:3003
  REST API    http://localhost:$NODE_PORT/api/status
  GraphQL     http://localhost:$GRAPHQL_PORT/graphql
$( [ "$PROFILE" = "all" ] && echo "  Bridge      http://localhost:8549/health
  AI guard    http://localhost:8547/health" )

Chain data: $DATA   Logs: $ROOT/logs
Press Ctrl+C to stop.
EOF

wait
