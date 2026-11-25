# DevilChain API Reference

Two HTTP interfaces run in every node container:

| Interface | Default port | Purpose |
|-----------|--------------|---------|
| REST | `8545` (`NODE_PORT`) | Wallets, DevilScan, bridge, social/chat apps, P2P gossip |
| GraphQL | `8546` (`GRAPHQL_PORT`) | Read-only query playground at `/graphql` |

> **Units.** Every amount on the wire is an integer in **µDVC** (micro-DVC).
> `1 DVC = 1_000_000 µDVC` (`DECIMALS = 1_000_000`). Never send floats.
> `balance_dvc` / `amount_dvc` fields are display-only conveniences.

---

## Response envelope

Every REST endpoint answers with the same JSON envelope, success or failure:

```json
{ "ok": true,  "data": { ... }, "error": null }
{ "ok": false, "data": null,    "error": "Invalid nonce" }
```

* `ok` — boolean.
* `data` — payload object (or `null` on error).
* `error` — message string (or `null` on success).

Failures use HTTP `400`. Always check `ok` before reading `data`.

```bash
curl -s http://localhost:8545/api/status | jq '.data.height'
```

---

## Reads

### `GET /api/status`

Node and chain summary.

```json
{
  "node": "DevilChain", "version": "1.0.0",
  "chain_name": "DevilChain",
  "network": "devilchain-testnet", "chain_id": "devl-testnet-1",
  "coin": "DevilCoin", "symbol": "DVC",
  "height": 42, "chain_length": 42,
  "total_txs": 17, "validator_count": 1,
  "circulating": 2100000000,
  "dev_wallet": "db1xdev_nexuzy_lab_david0154_00000000",
  "mining_pool": "db1xmining_pool_devilchain_000000000"
}
```

`height` is the index of the latest block; `chain_length` is the same number
kept for older clients.

### `GET /api/block/latest`

The full latest block object (see [Block object](#block-object)).
Returns `400` with `"No blocks"` before genesis.

### `GET /api/block/{height}`

Block by height. `400` + `"Block not found"` when out of range.

### `GET /api/blocks?limit=10`

Newest blocks first. `limit` defaults to `10`, clamped to `1..=200`.

```json
{ "blocks": [ { "height": 42, "block_hash": "…", "block_height": 42,
                "previous_hash": "…", "merkle_root": "…", "validator": "…",
                "tx_count": 3, "timestamp": 1763000000, "ai_score": 98,
                "block_reward": 50000000, "total_fees": 30000 } ],
  "count": 1 }
```

### `GET /api/tx/{hash}`

Transaction by hash, resolved through the in-memory tx index (O(1), no chain
scan). `400` + `"TX not found"` when unknown.

### `GET /api/transactions?limit=10`

Newest transactions first, `limit` default `10`, clamped to `1..=200`.

```json
{ "transactions": [ { "tx_hash": "…", "from": "db1x…", "to": "db1x…",
                      "amount": 1500000, "amount_dvc": 1.5,
                      "gas_fee": 10000, "gas_fee_dvc": 0.01,
                      "nonce": 3, "timestamp": 1763000000 } ],
  "count": 1 }
```

### `GET /api/wallet/{address}`

```json
{ "address": "db1x…", "balance": 100000000, "balance_dvc": 100.0,
  "staked": 500000000, "staked_dvc": 500.0, "nonce": 0,
  "tx_count": 2, "transactions": [ … ] }
```

`balance` excludes staked funds (stake is tracked by the validator registry).

### `GET /api/network`

Everything needed to add DevilChain to a wallet: text + numeric chain id, symbol,
decimals, JSON-RPC/REST/GraphQL/explorer URLs, faucet flag and the supported
read-only JSON-RPC methods.

```json
{"chain_id":"devl-testnet-1","numeric_chain_id":18545,"numeric_chain_id_hex":"0x4871",
 "symbol":"DVC","decimals":6,"json_rpc":"http://localhost:8545/","faucet":true,
 "evm_compatible":false}
```

### `POST /` (JSON-RPC facade)

Read-only JSON-RPC 2.0 for EVM wallets: `eth_chainId`, `net_version`,
`eth_blockNumber`, `eth_getBalance`, `eth_getTransactionByHash`, `eth_gasPrice`,
`eth_syncing`, `net_listening`, `web3_clientVersion`. Other methods return
`-32601` — DevilChain is not EVM and transfers are signed in DevilWallet.

### `GET /` (HTML)

Node landing page: chain id, height, validator/account counts and an API map.

### AI (DevilGuard, port 8547)

`GET /trust` (Trust API index), `GET /trust/{address}` (1-100 trust score with auditable factors),
`POST /report`, `GET /reports`, `POST /liquidity/check`, `GET /alerts`,
`GET /summary`, `POST /scan/address|/scan/tx|/scan/contract|/moderate`.
See [AI.md](AI.md).

### `GET /api/holders?limit=25`

Richest accounts by balance (the explorer's holders table), plus total staked.

```json
{"holders":[{"rank":1,"address":"db1x…","balance":100000000000000,"balance_dvc":100000000.0,"share_pct":14.2}],
 "count":25,"total_staked":100000000}
```

### `GET /api/validators`

```json
{ "validators": [ { "address": "db1x…", "stake": 500000000, "staked_dvc": 500.0,
                    "reputation": 50, "reputation_score": 50,
                    "blocks": 12, "blocks_validated": 12,
                    "voting_power": 500000000, "active": true } ],
  "count": 1 }
```

Duplicate keys (`reputation`/`reputation_score`, `blocks`/`blocks_validated`)
are kept for older dashboards.

### `GET /api/coin`

Static token parameters plus the live fee split. `type` is `"native"` and `contract` is `null`:
DVC has no token contract on DevilChain (supply, balances, staking, NFTs and chat are native
chain state). The ERC-20 in `contracts/DevilCoin.sol` exists only as the bridge representation on
EVM chains; `contracts/DevilBridge.sol` is the EVM-side bridge contract.

```json
{
  "name": "DevilCoin", "symbol": "DVC", "ticker": "DVL",
  "decimals": 1000000,
  "max_supply": 1000000000000000,
  "block_reward": 50000000,
  "min_gas_fee": 10000,
  "min_stake": 100000000,
  "burn_address": "db1x000000000000000000000000000burn",
  "dev_wallet": "db1xdev_nexuzy_lab_david0154_00000000",
  "fee_split": { "miner": "55%", "dev": "18%", "burn": "10%",
                 "liquidity": "10%", "marketing": "7%" }
}
```

`max_supply` is 1,000,000,000 DVC and `block_reward` 50 DVC in µDVC.
After the 200M DVC burn cap is reached the split becomes
55 / 23 / 0 / 15 / 7 (miner / dev / burn / liquidity / marketing).

### `GET /api/dao/proposals`

Active proposals only.

```json
{ "proposals": [ { "id": 1, "title": "…", "description": "…",
                   "proposer": "db1x…", "votes_yes": 500000000,
                   "votes_no": 0, "status": "Active",
                   "expires_at": 100 } ] }
```

### `GET /api/validators/{address}`

Single validator profile. `400` + `"Validator not found"` when the address is
not staked.

```json
{ "address": "db1x…", "stake": 500000000, "staked_dvc": 500.0,
  "reputation": 100, "blocks_produced": 208,
  "voting_power": 50000000000, "active": true, "min_stake": 100000000 }
```

### `POST /api/auth/login`

Stateless proof of key ownership — this is the "validator login" the wallet uses.
Sign the message `login:{address}:{timestamp}` (±600 s window).

```json
{ "address": "db1x…", "public_key": "<hex 32 bytes>",
  "signature": "<hex 64 bytes over login:{address}:{timestamp}>",
  "timestamp": 1763000000 }
```

Response:

```json
{ "authenticated": true, "address": "db1x…",
  "balance": 100000000, "nonce": 0,
  "is_validator": false, "stake": 0, "reputation": 0,
  "blocks_produced": 0, "min_stake": 100000000 }
```

There is no session token by design: every write endpoint verifies its own
signature, so a login only needs to answer "does this key own this address?".

### `GET /api/peers`

The node's configured `BOOTSTRAP_PEERS`, split into a list. This is what
`network::start_p2p` uses for discovery.

```json
{ "peers": ["node1:8545"], "count": 1 }
```

---

## Writes

All write endpoints require a real **Ed25519** signature. Addresses are derived
from the public key:

```
address = "db1x" + hex(SHA-256(public_key_bytes))[..32]
```

The node recomputes that from `public_key` and rejects the request when it does
not equal `from` / `address`.

### `POST /api/send`

```json
{
  "from": "db1x…", "to": "db1x…",
  "amount": 1500000, "gas_fee": 10000, "nonce": 0,
  "timestamp": 1763000000,
  "tx_type": "Transfer",
  "public_key": "<hex 32 bytes>",
  "signature": "<hex 64 bytes>",
  "data": null
}
```

Signing works in two steps (same as `Transaction::compute_hash` /
`verify_signature` in the node):

```
message  = "{from}:{to}:{amount}:{gas_fee}:{nonce}:{timestamp}"
tx_hash  = hex( SHA-256(message) )        # 64 lowercase hex chars
signature = Ed25519_sign(secret_key, tx_hash.as_bytes())
```

**Sign the hex hash string, not the raw message.** Signing the raw
`from:to:amount…` message is the single most common integration mistake and is
rejected with `Invalid signature — transaction rejected`.

Rules enforced before the transaction reaches the mempool:

| Check | Detail |
|-------|--------|
| `amount > 0` | zero transfers rejected |
| `gas_fee >= MIN_GAS_FEE` | 10,000 µDVC (0.01 DVC) floor |
| gas rate | `max(amount * bp / 10000, MIN_GAS_FEE)` — Transfer 30 bp (0.30%), DexSwap 150 bp, NftSale 200 bp, Contract 500 bp |
| timestamp | must be within **±600 s** of node time (replay window); omit it and the node substitutes its own clock, which will break the signature you sent |
| signature | Ed25519 over `tx_hash` (hex SHA-256 of the message above) |
| address | derived from `public_key` must equal `from` |
| nonce | must equal the sender's current nonce |
| balance | `balance >= amount + gas_fee` |

Success:

```json
{ "ok": true, "data": { "tx_hash": "…", "status": "pending",
                        "message": "Transaction accepted into mempool" } }
```

The returned `tx_hash` is exactly the value the client signed.

### `POST /api/stake`

```json
{ "address": "db1x…", "amount": 500000000,
  "public_key": "<hex>", "signature": "<hex over stake:{address}:{amount}>" }
```

Minimum stake is **100 DVC** (`100000000` µDVC). Success returns
`{ "staked": 500000000, "address": "db1x…" }`.

### `POST /api/unstake`

Same body shape, signed over `unstake:{address}:{amount}`. The amount must not
exceed the currently staked amount; the remainder stays bonded. Success:
`{ "unstaked": …, "address": … }`.

### `POST /api/vote`

```json
{ "address": "db1x…", "proposal_id": 1, "vote": true,
  "public_key": "<hex>", "signature": "<hex over vote:{proposal_id}:{vote}>" }
```

Voting power is the validator's stake (falls back to `1000000` for addresses
with no registered stake).

### `POST /api/faucet`

Testnet only, **unsigned**.

```json
{ "address": "db1x…" }
```

Credits 100 DVC (`100000000` µDVC) directly to the ledger. It is not a
transaction, so it does not appear in `/api/transactions` and cannot be replayed
on another chain.

> This endpoint is intentionally unauthenticated so local development works out
> of the box. Do not expose a faucet-enabled node to the public internet.

### `POST /api/p2p/block`

Internal gossip ingest: peers POST a full block object. Already-known heights
answer `{ "status": "already_known", "height": N }`; accepted blocks answer
`{ "status": "accepted", "height": N }`. The node validates the block hash,
previous-hash link and difficulty before appending it.

---

## Block object

Returned by `/api/block/*` and embedded in `/api/blocks`.

```json
{
  "height": 42,
  "timestamp": 1763000000,
  "previous_hash": "…",
  "block_hash": "…",
  "merkle_root": "…",
  "transactions": [ { "tx_hash": "…", "from": "…", "to": "…",
                      "amount": 1500000, "gas_fee": 10000, "nonce": 0,
                      "tx_type": "Transfer", "data": null,
                      "signature": "…", "public_key": "…",
                      "timestamp": 1763000000 } ],
  "validator": "db1xmining_pool_devilchain_000000000",
  "nonce": 0,
  "difficulty": 16,
  "block_reward": 50000000,
  "total_fees": 10000,
  "ai_score": 98,
  "dao_signature": ""
}
```

`block_hash = SHA-256(height:timestamp:previous_hash:merkle_root:nonce:validator)`.

---

## GraphQL

`http://localhost:8546/graphql` serves GraphiQL in the browser and accepts
`POST` queries. It is read-only (no mutations); writes go through REST.

```graphql
query {
  status
  latestBlock { height blockHash txCount aiScore blockReward totalFees }
  block(height: 0) { height blockHash previousHash validator timestamp }
  transaction(hash: "…") { txHash from to amount gasFee nonce timestamp }
  wallet(address: "db1x…")
}
```

* `status` is a plain string: `height=<n> circulating=<µDVC>`.
* `wallet` returns a JSON scalar `{ address, balance, nonce }`.
* `block` / `latestBlock` / `transaction` return `null` when not found.
* Field names are camelCase in GraphQL, snake_case over REST.

---

## DevilStorage API (port 8548)

Content-addressed files plus queryable JSON records. DevilSocial and DevilChat
store their data here through their own Next.js `/api/*` routes.

### Files

| Method | Path | Body / result |
|---|---|---|
| `POST` | `/store` | `{ data_b64, file_name, owner, is_public }` → `{ success, cid, size }` |
| `GET` | `/retrieve/{cid}` | `{ cid, size, data_b64 }` |
| `GET` | `/stats` | capacity, used bytes, file count, record count |
| `GET` | `/health` | `{ status: "ok" }` |

### Records

Small JSON documents in one of four collections: `social`, `chat`, `profile`,
`validator`. Max 16 KB per record, 5,000 records retained, persisted to
`/data/devil-storage/records.json`.

```bash
# create
curl -s -X POST http://localhost:8548/records -H 'content-type: application/json' \
  -d '{"collection":"social","owner":"db1x…","data":{"type":"post","content":"gm"}}'

# list newest first (optional: owner, a+b for chat conversations)
curl -s 'http://localhost:8548/records/social?limit=20'
curl -s 'http://localhost:8548/records/chat?limit=50&a=db1xalice&b=db1xbob'

# one record
curl -s http://localhost:8548/records/social/<id>
```

Responses are `{ success, records|record, count }` or `{ success: false, error }`.

---

## Health checks

```bash
curl -fsS http://localhost:8545/api/status   # node
curl -fsS http://localhost:8546/graphql -H 'content-type: application/json' \
  -d '{"query":"{ status }"}'                # graphql
curl -fsS http://localhost:8547/health       # DevilGuard AI
curl -fsS http://localhost:8548/stats        # storage
curl -fsS http://localhost:8549/health       # bridge
```

---

## End-to-end example

Runs against `docker compose up -d` from the repo root, using the supplied
helper script (real Ed25519 keys, timestamp-signed transfer):

```bash
bash docker/quick_test.sh
```

Or by hand with Python:

```python
import hashlib, json, time, urllib.request
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives import serialization

node = "http://localhost:8545"

def post(path, body):
    req = urllib.request.Request(node + path, json.dumps(body).encode(),
                                {"content-type": "application/json"})
    return json.load(urllib.request.urlopen(req))

key = Ed25519PrivateKey.generate()
pub = key.public_key().public_bytes(
    serialization.Encoding.Raw, serialization.PublicFormat.Raw).hex()
addr = "db1x" + hashlib.sha256(bytes.fromhex(pub)).hexdigest()[:32]

post("/api/faucet", {"address": addr})                    # 100 DVC, unsigned

ts = int(time.time())
payload = f"{addr}:db1xmining_pool_devilchain_000000000:1500000:10000:0:{ts}"
tx_hash = hashlib.sha256(payload.encode()).hexdigest()
sig = key.sign(tx_hash.encode()).hex()   # sign the HASH, not the payload

print(post("/api/send", {
    "from": addr, "to": "db1xmining_pool_devilchain_000000000",
    "amount": 1500000, "gas_fee": 10000, "nonce": 0,
    "timestamp": ts, "public_key": pub, "signature": sig,
}))
```

---

## Errors you will actually see

| `error` | Cause |
|---------|-------|
| `Invalid signature — transaction rejected` | payload signed differently (wrong field order or timestamp) |
| `Timestamp outside the ±600s replay window` | client clock drift |
| `Invalid nonce` | sender nonce already used |
| `Insufficient balance` | `amount + gas_fee` exceeds balance |
| `Gas fee below the rate required for this tx type` | `gas_fee` under the computed rate |
| `Public key does not match from address` | address not derived from that key |
| `Insufficient stake` | stake below 100 DVC |
| `Block not found` / `TX not found` | unknown height/hash |

## Known limitations

* P2P is REST polling, not a libp2p gossip mesh: nodes compare `/api/status`
  heights and push blocks to `/api/p2p/block`. `P2P_PORT` is reserved but unused.
* Nonces are incremented when a block is applied; two pending transfers from one
  address need sequential nonces, not concurrent ones.
* The faucet is unsigned by design (testnet only).
* The Flutter wallet in `wallet/` is a UI prototype — sign from a real Ed25519
  client (see the example above or `docker/quick_test.sh`).

## Protocol / treasury endpoints (v1.1)

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/status` | includes `network_mode`, `faucet_enabled`, `min_stake`, `unbonding_blocks`, `admin_configured` |
| GET | `/api/treasury` | dev / marketing / liquidity / DAO / burn / mining-pool balances + fee split |
| POST | `/api/admin/withdraw` | move protocol funds (admin-signed `admin:withdraw:{fund}:{to}:{amount}:{ts}`) |
| POST | `/api/admin/token` | list a token (admin-signed `admin:token:{SYMBOL}:{ts}`) |
| GET | `/api/tokens` | public token registry used by exchanges / swaps |
| POST | `/api/stake` | bonds DVC (debits the spendable balance) |
| POST | `/api/unstake` | starts the unbonding queue, returns `unbonding_until_block` |
| POST | `/api/faucet` | testnet only, 6 h cooldown per address |

See `docs/PROTOCOL.md` for the rules behind them.

### Wallet auth for social / chat

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/auth/callback?address&pk&ts&sig` | verifies `login:{address}:{ts}`, sets session cookie |
| GET | `/api/auth/me` | current session address (401 when signed out) |
| POST | `/api/auth/logout` | clears the session |

### Admin visibility

| Method | Path | Payload |
|---|---|---|
| POST | `/api/admin/check` | `{"timestamp", "public_key", "signature"}` over `admin:check:{timestamp}` |

Returns `{"admin": true, "totp_required": ...}` only when `public_key` equals the node's
`DEV_ADMIN_PUBKEY` **and** the signature verifies. Any other key gets `{"admin": false}`
with no treasury data. DevilWallet's `/admin` page calls this before it loads anything,
and no public page links to `/admin`.

### NFTs (`:8545`)

NFTs are native chain state (`Blockchain::nfts`), not EVM contracts. Ownership,
listings and transfer counts are persisted with the chain snapshot.

| Method | Path | Notes |
|---|---|---|
| GET | `/api/nft?limit=50` | newest first |
| GET | `/api/nft/market?limit=50` | only `price > 0`, cheapest first |
| GET | `/api/nft/{id}` | single NFT |
| GET | `/api/nft/owner/{address}` | owned **or** created |
| POST | `/api/nft/mint` | `name`, `uri`, optional `description`/`collection`, signed `nft:mint:{name}:{uri}:{ts}` |
| POST | `/api/nft/list` | `id`, `price` (uDVC, `0` unlists), signed `nft:list:{id}:{price}:{ts}` - owner only |
| POST | `/api/nft/transfer` | `id`, `to`, signed `nft:transfer:{id}:{to}:{ts}` - owner only |
| POST | `/api/nft/buy` | `id`, signed `nft:buy:{id}:{ts}` - pays `price + MIN_GAS_FEE` |

A successful buy debits the buyer, credits the seller, sends the 0.01 DVC gas fee to the
dev fund and rewrites the owner in one call. Wallet UI: `:3003/nft`.

### Chain-indexed chat (`:8545`)

DevilChat keeps its wallet-session cookie; the message is then written to chain state.

| Method | Path | Notes |
|---|---|---|
| POST | `/api/chat/messages` | wallet-signed, payload `chat:{room}:{sha256(text)}:{ts}` |
| POST | `/api/chat/relay` | service-only, `x-chat-key: $CHAT_RELAY_KEY`, body `{room, from, text, to}` |
| GET | `/api/chat/messages?room=...&limit=200` | oldest to newest slice |
| GET | `/api/chat/rooms` | rooms with message counts |

DM rooms are `dm:<lower-address>:<higher-address>`. Text is capped at 2000 chars and rooms
allow `a-z 0-9 : _ - .`. `CHAT_RELAY_KEY` must be set (compose wires it into the node and
`devilchat`); without it the relay refuses every request.
