#!/usr/bin/env bash
# DevilChain Quick API Test — real Ed25519 wallets, correctly signed transactions
# Usage: bash docker/quick_test.sh
#
# Requires python3 + the "cryptography" package for the signed endpoints:
#   pip install cryptography
# Read-only endpoints (status/block/wallet/graphql/AI/storage) work without it.
set -uo pipefail

NODE=${NODE_API:-http://localhost:8545}
GQL=${GRAPHQL_API:-http://localhost:8546}
AI=${AI_API:-http://localhost:8547}
STORE=${STORAGE_API:-http://localhost:8548}

GREEN='\033[0;32m'; RED='\033[0;31m'; CYAN='\033[0;36m'; YELLOW='\033[1;33m'; NC='\033[0m'; BOLD='\033[1m'

pass()    { echo -e "${GREEN}  ✅ PASS${NC} $1"; }
fail()    { echo -e "${RED}  ❌ FAIL${NC} $1"; }
warn()    { echo -e "${YELLOW}  ⚠️  WARN${NC} $1"; }
section() { echo -e "\n${CYAN}${BOLD}=== $1 ===${NC}"; }

echo -e "${RED}${BOLD}"
echo ' ██████╗ ███████╗██╗   ██╗██╗██╗      ██████╗██╗  ██╗ █████╗ ██╗███╗   ██╗'
echo ' ██╔══██╗██╔════╝██║   ██║██║██║     ██╔════╝██║  ██║██╔══██╗██║████╗  ██║'
echo ' ██║  ██║█████╗  ██║   ██║██║██║     ██║     ███████║███████║██║██╔██╗ ██║'
echo ' ██║  ██║██╔══╝  ╚██╗ ██╔╝██║██║     ██║     ██╔══██║██╔══██║██║██║╚██╗██║'
echo ' ██████╔╝███████╗ ╚████╔╝ ██║███████╗╚██████╗██║  ██║██║  ██║██║██║ ╚████║'
echo " ╚═════╝ ╚══════╝  ╚═══╝  ╚═╝╚══════╝ ╚═════╝╚═╝  ╚═╝╚═╝  ╚═╝╚═╝╚═╝  ╚═══╝"
echo -e "${NC}  ${CYAN}DevilChain Network — Quick Test Runner${NC}\n"

# ─── helpers ────────────────────────────────────────────────────
PY=""
for cand in python3 python; do
  command -v "$cand" >/dev/null 2>&1 && PY="$cand" && break
done
[ -z "$PY" ] && { echo -e "${RED}python3 not found${NC}"; exit 1; }

have_crypto() { $PY -c "import cryptography" >/dev/null 2>&1; }

new_wallet() {
  $PY - <<'PY'
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat, PrivateFormat, NoEncryption
import hashlib
k   = Ed25519PrivateKey.generate()
pub = k.public_key().public_bytes(Encoding.Raw, PublicFormat.Raw)
priv= k.private_bytes(Encoding.Raw, PrivateFormat.Raw, NoEncryption())
print(priv.hex(), pub.hex(), "db1x" + hashlib.sha256(pub).hexdigest()[:32])
PY
}

sign_msg() {  # priv_hex message
  $PY - "$1" "$2" <<'PY'
import sys
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
print(Ed25519PrivateKey.from_private_bytes(bytes.fromhex(sys.argv[1]))
      .sign(sys.argv[2].encode()).hex())
PY
}

json_field() { $PY -c "import sys,json;d=json.load(sys.stdin);print(d$1)" 2>/dev/null; }

# The node verifies the signature over the *hex SHA-256 hash* of the payload,
# which is also the tx_hash (see Transaction::compute_hash / verify_signature).
tx_hash() {
  $PY - "$1" <<'PY'
import hashlib, sys
print(hashlib.sha256(sys.argv[1].encode()).hexdigest())
PY
}

# ─── STEP 1: wallets ────────────────────────────────────────────
section "TEST WALLETS (Ed25519, db1x format)"
SIGNED=1
if have_crypto; then
  read -r A_PRIV A_PUB ALICE <<< "$(new_wallet)"
  read -r B_PRIV B_PUB BOB     <<< "$(new_wallet)"
  echo "  Alice : $ALICE"
  echo "  Bob   : $BOB"
  pass "Wallets generated (address = db1x + SHA256(pubkey)[0..32])"
else
  SIGNED=0
  warn "python 'cryptography' not installed — signed steps will be skipped"
  warn "install with: pip install cryptography"
  ALICE="db1x"$($PY -c "import secrets;print(secrets.token_hex(16))")
  BOB="db1x"$($PY -c "import secrets;print(secrets.token_hex(16))")
fi

# ─── STEP 2: node health ────────────────────────────────────────
section "BLOCKCHAIN NODE"
curl -fsS $NODE/api/status        >/dev/null && pass "GET /api/status"        || fail "GET /api/status"
curl -fsS $NODE/api/block/latest  >/dev/null && pass "GET /api/block/latest"  || fail "GET /api/block/latest"
curl -fsS $NODE/api/blocks?limit=5 >/dev/null && pass "GET /api/blocks"       || fail "GET /api/blocks"
curl -fsS $NODE/api/validators    >/dev/null && pass "GET /api/validators"    || fail "GET /api/validators"
curl -fsS $NODE/api/coin          >/dev/null && pass "GET /api/coin"          || fail "GET /api/coin"
curl -fsS $NODE/api/peers         >/dev/null && pass "GET /api/peers"         || fail "GET /api/peers"

# ─── STEP 3: faucet ─────────────────────────────────────────────
section "FAUCET (100 DVC per call)"
for ADDR in "$ALICE" "$BOB"; do
  CODE=$(curl -sS -o /dev/null -w "%{http_code}" -X POST $NODE/api/faucet \
    -H 'Content-Type: application/json' -d "{\"address\":\"$ADDR\"}")
  [ "$CODE" = "200" ] && pass "Funded $ADDR" || fail "Faucet returned $CODE"
done

sleep 1
BAL=$(curl -sS $NODE/api/wallet/$ALICE | json_field "['data']['balance']")
[ -n "$BAL" ] && pass "Alice balance: $BAL µDVC" || warn "Could not read Alice balance"

# ─── STEP 4: signed transaction ─────────────────────────────────
section "SIGNED TRANSACTION (Alice → Bob, 50 DVC)"
if [ "$SIGNED" = "1" ]; then
  AMOUNT=50000000            # 50 DVC in µDVC
  FEE=150000                 # 0.3% of 50 DVC
  NONCE=$(curl -sS $NODE/api/wallet/$ALICE | json_field "['data']['nonce']")
  NONCE=${NONCE:-0}
  TS=$($PY -c "import time;print(int(time.time()))")
  PAYLOAD="$ALICE:$BOB:$AMOUNT:$FEE:$NONCE:$TS"
  TXHASH=$(tx_hash "$PAYLOAD")     # sign the hash, not the raw payload
  SIG=$(sign_msg "$A_PRIV" "$TXHASH")

  RESP=$(curl -sS -X POST $NODE/api/send -H 'Content-Type: application/json' -d "{
    \"from\":\"$ALICE\",\"to\":\"$BOB\",\"amount\":$AMOUNT,\"gas_fee\":$FEE,
    \"nonce\":$NONCE,\"timestamp\":$TS,
    \"public_key\":\"$A_PUB\",\"signature\":\"$SIG\"}")
  TXHASH=$(echo "$RESP" | json_field "['data']['tx_hash']")
  if [ -n "$TXHASH" ]; then
    pass "TX accepted into mempool: $TXHASH"
    echo "  waiting 8s for the miner..."
    sleep 8
    if curl -fsS $NODE/api/tx/$TXHASH >/dev/null; then
      pass "TX confirmed on-chain"
    else
      warn "TX not in a block yet (check /api/tx/$TXHASH)"
    fi
    BOB_BAL=$(curl -sS $NODE/api/wallet/$BOB | json_field "['data']['balance']")
    pass "Bob balance: $BOB_BAL µDVC"
  else
    fail "TX rejected: $RESP"
  fi

  # ─── STEP 5: staking ─────────────────────────────────────────
  # Bob is used: staking now debits the spendable balance, and Alice just
  # spent 50 DVC + fees, so she can no longer cover the 100 DVC minimum bond.
  section "STAKING (bond debits balance, 100-block unbonding)"
  STAKE=100000000            # 100 DVC
  SIG=$(sign_msg "$B_PRIV" "stake:$BOB:$STAKE")
  R=$(curl -sS -X POST $NODE/api/stake -H 'Content-Type: application/json' \
      -d "{\"address\":\"$BOB\",\"amount\":$STAKE,\"public_key\":\"$B_PUB\",\"signature\":\"$SIG\"}")
  echo "$R" | grep -q '"ok":true' && pass "Staked 100 DVC (balance debited)" || warn "Stake: $R"

  SIG=$(sign_msg "$A_PRIV" "stake:$ALICE:$STAKE")
  R=$(curl -sS -X POST $NODE/api/stake -H 'Content-Type: application/json' \
      -d "{\"address\":\"$ALICE\",\"amount\":$STAKE,\"public_key\":\"$A_PUB\",\"signature\":\"$SIG\"}")
  echo "$R" | grep -q 'Insufficient balance' && pass "Unfunded stake correctly rejected" \
    || warn "Expected an insufficient-balance rejection: $R"

  UNSTAKE=50000000           # 50 DVC
  SIG=$(sign_msg "$B_PRIV" "unstake:$BOB:$UNSTAKE")
  R=$(curl -sS -X POST $NODE/api/unstake -H 'Content-Type: application/json' \
      -d "{\"address\":\"$BOB\",\"amount\":$UNSTAKE,\"public_key\":\"$B_PUB\",\"signature\":\"$SIG\"}")
  echo "$R" | grep -q 'unbonding_until_block' && pass "Unstake queued for unbonding" || warn "Unstake: $R"

  curl -fsS $NODE/api/validators | grep -q "$BOB" && pass "Validator listed in /api/validators" \
    || warn "Bob not in validator list"

  # ─── STEP 5b: treasury / network mode ───────────────────────
  section "TREASURY & NETWORK MODE"
  curl -fsS $NODE/api/treasury | grep -q '"fee_split"' && pass "GET /api/treasury" || fail "GET /api/treasury"
  curl -fsS $NODE/api/status | grep -q '"network_mode"' && pass "Network mode exposed in /api/status" \
    || fail "network_mode missing"
  R=$(curl -sS -X POST $NODE/api/admin/withdraw -H 'Content-Type: application/json' \
      -d '{"fund":"dev","to":"db1xnotadmin","amount":1,"public_key":"","signature":""}')
  echo "$R" | grep -q '"ok":false' && pass "Unsigned admin withdrawal rejected" \
    || fail "Admin API is not fail-closed: $R"
else
  warn "Skipped signed transaction + staking (cryptography missing)"
fi

# ─── STEP 6: GraphQL ────────────────────────────────────────────
section "GRAPHQL API"
curl -fsS -X POST $GQL/graphql -H 'Content-Type: application/json' \
  -d '{"query":"{ status }"}' | grep -q '"data"' && pass "status query" || fail "status query"
curl -fsS -X POST $GQL/graphql -H 'Content-Type: application/json' \
  -d '{"query":"{ latestBlock { height blockHash txCount aiScore } }"}' | grep -q '"data"' \
  && pass "latestBlock query" || fail "latestBlock query"

# ─── STEP 7: DevilGuard AI ──────────────────────────────────────
section "DEVILGUARD AI"
curl -fsS $AI/health >/dev/null && pass "AI health" || fail "AI health"
curl -fsS -X POST $AI/scan/tx -H 'Content-Type: application/json' \
  -d "{\"from_addr\":\"$ALICE\",\"to_addr\":\"$BOB\",\"amount\":50,\"gas_fee\":0.15}" >/dev/null \
  && pass "scan safe TX" || fail "scan safe TX"
curl -fsS -X POST $AI/scan/tx -H 'Content-Type: application/json' \
  -d '{"from_addr":"db1xscam001","to_addr":"db1xvictim","amount":999999,"gas_fee":0.0001}' >/dev/null \
  && pass "scan scam TX" || fail "scan scam TX"
curl -fsS -X POST $AI/scan/contract -H 'Content-Type: application/json' \
  -d '{"source_code":"function withdrawAll() onlyOwner { selfdestruct(owner); }","name":"RugToken"}' >/dev/null \
  && pass "scan rug contract" || fail "scan rug contract"
curl -fsS -X POST $AI/moderate -H 'Content-Type: application/json' \
  -d '{"text":"FREE AIRDROP! Guaranteed profit!"}' >/dev/null && pass "NLP moderation" || fail "NLP moderation"
curl -fsS -X POST $AI/detect/fake-node -H 'Content-Type: application/json' \
  -d '{"address":"db1xfake","staked":0,"is_validator":true,"uptime_percent":2}' >/dev/null \
  && pass "fake-node detection" || fail "fake-node detection"

# ─── STEP 8: storage ────────────────────────────────────────────
section "DEVILSTORAGE"
curl -fsS $STORE/stats >/dev/null && pass "storage stats" || fail "storage stats"
FILE_B64=$($PY -c "import base64;print(base64.b64encode(b'DevilChain test 2026').decode())")
CID=$(curl -sS -X POST $STORE/store -H 'Content-Type: application/json' \
  -d "{\"data_b64\":\"$FILE_B64\",\"file_name\":\"test.txt\",\"owner\":\"$ALICE\",\"is_public\":true}" \
  | json_field "['cid']" 2>/dev/null)
if [ -n "$CID" ]; then
  pass "file stored: $CID"
  curl -fsS $STORE/retrieve/$CID >/dev/null && pass "file retrieved" || fail "file retrieve"
else
  warn "storage store failed (is devilstorage running?)"
fi

# ─── STEP 9: mining ─────────────────────────────────────────────
section "MINING"
H1=$(curl -fsS $NODE/api/status | json_field "['data']['height']")
echo "  waiting 8s for mining cycles..."
sleep 8
H2=$(curl -fsS $NODE/api/status | json_field "['data']['height']")
echo -e "  Block height: ${YELLOW}${H1:-?}${NC} → ${GREEN}${H2:-?}${NC}"
if [ -n "${H1:-}" ] && [ -n "${H2:-}" ] && [ "$H2" -gt "$H1" ]; then
  pass "mining is producing blocks"
else
  warn "height did not increase (node may be a follower: MINING_ENABLED=false)"
fi

echo ""
echo -e "${CYAN}${BOLD}════════════════════════════════════════════${NC}"
echo -e "  ${GREEN}${BOLD}DevilChain Quick Test Complete${NC}"
[ "$SIGNED" = "1" ] && echo -e "  Alice : ${GREEN}$ALICE${NC}"
echo -e "${CYAN}${BOLD}════════════════════════════════════════════${NC}"
