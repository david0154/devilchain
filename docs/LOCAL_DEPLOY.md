# DevilChain — Local Docker Deployment (test environment)

Everything below runs on **your own machine**. No cloud account, no API keys, no
licence server. One command starts the whole product stack.

```bash
# from the repository root
docker compose -f docker/docker-compose.yml up -d --build
docker compose -f docker/docker-compose.yml ps        # wait for all "healthy"
```

Stop / start / wipe:

```bash
docker compose -f docker/docker-compose.yml stop
docker compose -f docker/docker-compose.yml up -d
docker compose -f docker/docker-compose.yml down -v   # also deletes chain + storage data
```

---

## 1. Access details

There is **no login server and no user database** in this build: identity is an
Ed25519 key pair, so "accounts" are wallets you create yourself. Nothing here
ships a shared password.

| Service | URL | What it is |
|---|---|---|
| **DevilScan** (explorer) | http://localhost:3000 | Blocks, transactions, wallets, validators, coin |
| **DevilSocial** | http://localhost:3001 | Feed stored on DevilStorage |
| **DevilChat** | http://localhost:3002 | Wallet-to-wallet messages |
| **DevilWallet** | http://localhost:3003 | Generate/import wallet, transfers, staking, validator login |
| Node REST API | http://localhost:8545 | `/api/status`, `/api/send`, … |
| Node GraphQL | http://localhost:8546/graphql | GraphiQL playground |
| DevilGuard AI | http://localhost:8547 | `/health`, `/scan/tx`, `/scan/contract`, `/moderate` |
| DevilStorage | http://localhost:8548 | `/stats`, `/store`, `/records` |
| DevilBridge | http://localhost:8549 | `/health` |

### Getting test DVC (no password needed)

1. Open **http://localhost:3003**.
2. *Create wallet* → **Generate Ed25519 keypair** → **save the recovery seed** →
   choose a password (minimum 6 characters) → **Save & open wallet**.
3. Press **Testnet faucet (100 DVC)**. The balance updates within ~5 seconds.
4. Send DVC from the **Send DVC** tab, or stake from the **Validator** tab.

The wallet password only unlocks the encrypted seed in *your browser*
(PBKDF2-SHA256 150k iterations + AES-GCM). It is never sent anywhere. If you
lose it, import the recovery seed again — the seed, not the password, owns the
funds.

### Pre-funded genesis wallets (already on chain)

These exist in every fresh chain and hold the genesis allocation. They have no
known private keys (they are display/accounting addresses), so use the faucet
for testing instead of trying to spend from them.

| Address | Allocation |
|---|---|
| `db1xmining_pool_devilchain_000000000` | 100,000,000 DVC + all block rewards |
| `db1xdev_nexuzy_lab_david0154_00000000` | 100,000,000 DVC |
| `db1xecosystem` | 200,000,000 DVC |
| `db1xdao_treasury` | 150,000,000 DVC |
| `db1xinvestors` | 50,000,000 DVC |
| `db1xcommunity` | 50,000,000 DVC |
| `db1xmarketing_fund_devilchain_000000` | 50,000,000 DVC |

The miner address is `db1xmining_pool_devilchain_000000000`; it is registered as
a validator with 500 DVC and produces every block.

---

## 2. Which AI is used

**DevilGuard AI** (`ai/`) is a *local, rule-based* risk engine — no external
LLM, no API key, no network calls, works fully offline:

| Component | File | What it does |
|---|---|---|
| `DevilGuardAI` | `ai/guard.py` | Contract rug-pull patterns, blacklist/spam checks, anomaly rules |
| `AIRiskScorer` | `ai/scorer.py` | Scores a transaction 0–1 (amount, fee, freshness, blacklist) |
| `NLPModerator` | `ai/node.py` | Banned-phrase moderation for social/chat content |
| `GraphAIFraudDetector` | `ai/node.py` | Contract signals (selfdestruct, unlimited mint, 100% fee, …) |
| `AutoHealer` | `ai/node.py` | Node liveness helper |

The chain's own consensus AI score (`ai_score` in each block) is computed in
Rust (`core/src/ai/mod.rs`) over the block's transactions and is stored in the
block header.

Endpoints:

```bash
curl -s http://localhost:8547/health
curl -s -X POST http://localhost:8547/scan/tx -H 'content-type: application/json' \
  -d '{"from_addr":"db1xa","to_addr":"db1xb","amount":5,"gas_fee":0.015}'
curl -s -X POST http://localhost:8547/scan/contract -H 'content-type: application/json' \
  -d '{"source_code":"function withdrawAll() onlyOwner { selfdestruct(owner); }","name":"Rug"}'
```

To plug in an external model later, add your key as a container env var — the
current build intentionally needs none.

---

## 3. How the apps store data

| Layer | Where | Survives restart? |
|---|---|---|
| Chain (blocks, balances, nonces) | sled volume `chain_data` → `/data/chain` | yes |
| Files (`/store`, CID-addressed) | volume `storage_data` → `/data/devil-storage/files` | yes |
| Social posts, chat messages, profiles | `storage_data/records.json` | yes |
| Wallet keys | your browser (encrypted) | yes, per browser |

DevilSocial and DevilChat talk to DevilStorage through their own `/api/*`
routes (`STORAGE_URL=http://devilstorage:8548`), so no CORS setup is needed and
no third-party service is involved.

---

## 4. Customising the chain name

```bash
# docker/docker-compose.yml → devilchain-node → environment
CHAIN_NAME: "YourChain"
```

It is returned by `GET /api/status` (`chain_name`) and shown in the explorer.
Coin name, symbol and decimals come from `core/src/tokenomics.rs`.

---

## 5. Verify the deployment

```bash
curl -s http://localhost:8545/api/status | head -c 300; echo
curl -s http://localhost:8548/records/social?limit=3
bash docker/quick_test.sh      # 28 smoke checks
bash docker/start.sh test      # pytest suite (42 tests)
```

Logos for the chain, coin, wallet, scan, social and chat live in `image/` and are
copied into each app's `public/` directory, so every UI shows the official
artwork and favicon.

---

## 6. Troubleshooting

| Symptom | Fix |
|---|---|
| A web app shows "DevilStorage unreachable" | `docker compose -f docker/docker-compose.yml restart devilstorage` |
| Wallet says "Invalid nonce" | another transaction from that wallet is still pending — wait for the next block (~3 s) |
| "Amount must be greater than 0" | amounts are entered in DVC; the UI converts to µDVC |
| Port already in use | change the host side of the mapping, e.g. `"3103:3003"` |
| Need a clean chain | `docker compose -f docker/docker-compose.yml down -v` |

## Protocol controls added in v1.1

| Feature | Where |
|---|---|
| Testnet / mainnet switch | `NETWORK_MODE=testnet|mainnet` in compose or `.env` |
| Faucet (testnet only, 6 h cooldown per address) | wallet → "Testnet faucet" |
| Staking debits balance; 100-block unbonding | wallet → Validator tab |
| Validator earnings (subsidy + 55 % of fees) | `GET /api/validators/{address}` → `earned_dvc` |
| Treasury balances + fee split | `GET /api/treasury`, wallet → **Treasury** |
| Developer/marketing/liquidity/DAO withdrawals | wallet → Treasury (needs `DEV_ADMIN_PUBKEY`) |
| Token listings for exchanges / swaps | wallet → Treasury → "Listed coins", `GET /api/tokens` |
| Wallet login for social & chat | social/chat "Sign in with wallet" → wallet `/login` |

### Enabling developer control of the funds

1. Create (or unlock) your wallet at http://localhost:3003 — the public key is shown.
2. Put it in a `.env` file next to `docker-compose.yml`:
   ```
   DEV_ADMIN_PUBKEY=<64 hex chars from the wallet>
   SESSION_SECRET=<any long random string>
   NETWORK_MODE=testnet
   ```
3. `docker compose -f docker/docker-compose.yml up -d`
4. Open http://localhost:3003/admin, unlock, and the treasury actions become active.

With `DEV_ADMIN_PUBKEY` unset the admin API is disabled entirely (fail-closed).

Rules, fee splits and limitations are documented in `docs/PROTOCOL.md`.

## Admin login, `.env` and 2FA — quick reference

**There is no admin password.** The password on `/admin` is only the password
of the wallet stored in *that* browser; it decrypts the seed locally. Admin
rights come from the wallet's **public key** matching `DEV_ADMIN_PUBKEY`.

* Find your public key: http://localhost:3003 → Overview → *Wallet profile* →
  **Public key**.
* The config file lives at `docker/.env` in this repository (next to
  `docker-compose.yml`). If it does not exist, copy `docker/.env.example`.
* After editing it, run `docker compose -f docker/docker-compose.yml up -d
  --force-recreate devilchain-node` (the container has to be recreated to read new
  values — a plain restart keeps the old environment).

### 2FA does not match the authenticator?

1. Generate a secret in `/admin` → *Generate a new 2FA secret + QR code* and
   **scan the QR** (don't type the `otpauth://` URL into the secret field).
2. Put that exact secret in `docker/.env` as `ADMIN_TOTP_SECRET=…`, recreate the
   node, then press **Test code against the node** in `/admin`. If the app shows
   a different code than the node expects, fix the phone clock (automatic time).
3. No phone handy? `python docker/totp_code.py` prints the current code from
   `docker/.env`.
4. To turn 2FA off entirely, delete the `ADMIN_TOTP_SECRET` line and recreate
   the node.

## Mainnet (real PoS network, no faucet)

Testnet and mainnet run side by side from the same code with different env:

```
docker compose -f docker/docker-compose.mainnet.yml up -d --build
```

| | Testnet (default) | Mainnet |
|---|---|---|
| REST | http://localhost:8545 | http://localhost:9545 |
| GraphQL | http://localhost:8546/graphql | http://localhost:9546/graphql |
| AI | http://localhost:8547 | http://localhost:9547 |
| Chain id | `devl-testnet-1` | `devl-mainnet-1` |
| Faucet | on (6 h cooldown) | **off** |
| Data volume | `chain_data` | `devilchain_mainnet_data` |

Mainnet uses the same proof-of-stake consensus (`/api/status` →
`consensus`, and the public `/api/chain/params`):

* validators bond ≥ 100 DVC (stake × reputation weighted VRF selection);
* 100-block unbonding, gas split 55 % validator / 18 % dev / 10 % burn /
  10 % liquidity / 7 % marketing;
* no free coins — DVC only comes from mining rewards, staking rewards or
  transfers, so wallets and exchanges must fund themselves.

### API for wallets / exchanges

`GET /api/chain/params` is the machine-readable handshake (works on both nets):

```json
{
  "chain_id": "devl-mainnet-1",
  "network_mode": "mainnet",
  "symbol": "DVC", "decimals": 6,
  "consensus": { "type": "proof_of_stake", "min_stake": 100000000,
                 "unbonding_blocks": 100, "validators": 1, "total_staked": 500000000 },
  "fees": { "min_gas_fee": 10000, "split": { "validator": 55, "dev": 18, "burn": 10,
                                            "liquidity": 10, "marketing": 7 } },
  "endpoints": { "rest": "...", "graphql": "...", "explorer": "..." },
  "features": { "faucet": false, "token_registry": true, "staking": true, "transfers": true }
}
```

Set `PUBLIC_REST_URL`, `PUBLIC_GRAPHQL_URL` and `PUBLIC_EXPLORER_URL` so the
advertised endpoints match your real host. Token listings for exchanges are
served by `GET /api/tokens` (admin-managed).
