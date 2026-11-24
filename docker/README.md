# 🐳 DevilChain Docker Stack

> **Developed by [Nexuzy Lab](https://nexuzy.in) | Powered by [Devil One](https://devilone.in)**
>
> Full installation details, environment variables and troubleshooting:
> **[docs/DOCKER.md](../docs/DOCKER.md)**

---

## What is in this folder

| File | Purpose |
|---|---|
| `docker-compose.yml` | Full product stack (node, AI, storage, bridge, explorer, social, chat) |
| `start.sh` | Wrapper: build/start by RAM profile, status, logs, tests, clean |
| `quick_test.sh` | End-to-end API test with real Ed25519 wallets and signed transfers |
| `deploy.sh` | Ubuntu/Debian VPS bootstrap (Docker install, swap, clone, start) |
| `tests/` | pytest suite + wallet/coin generator CLIs |
| `sql/init.sql` | Reference schema only — no Postgres service is started |

The 3-node blockchain testnet compose file lives at the **repository root**
(`../docker-compose.yml`).

---

## Prerequisites

| Tool | Version |
|---|---|
| Docker Engine | 24+ |
| Docker Compose | v2 (`docker compose …`) |
| Python | 3.11+ (only for the test suite / `quick_test.sh`) |
| curl | any (health checks) |

Windows: use WSL2 or Git Bash.

---

## Quick start

```bash
# Full product stack
docker compose -f docker/docker-compose.yml up --build -d

# or via the wrapper (auto-detects RAM: minimal / lite / full)
bash docker/start.sh all
```

3-node testnet instead:

```bash
docker compose up --build -d          # from the repository root
```

---

## Service map (full stack)

| Container | Port | Service |
|---|---|---|
| `devilchain_node` | 8545 | Blockchain REST API |
| `devilchain_node` | 8546 | GraphQL API (`/graphql`) |
| `devilguard_ai` | 8547 | DevilGuard AI (scan, moderate, fake-node detection) |
| `devilstorage` | 8548 | Content-addressed storage |
| `devilbridge` | 8549 | Cross-chain bridge relayer |
| `devilscan` | 3000 | DevilScan explorer |
| `devilsocial` | 3001 | DevilSocial (posts stored via DevilStorage records) |
| `devilchat` | 3002 | DevilChat (wallet-to-wallet messages) |
| `devilwallet` | 3003 | DevilWallet — key generation, transfers, staking, validator login |

Only the node mines; the explorer/social/chat containers are stateless Next.js
servers. Chain data lives in the `chain_data` volume, uploads in `storage_data`.

---

## Commands

```bash
bash docker/start.sh all      # build + start by RAM profile
bash docker/start.sh node     # node + AI only (≈700 MB)
bash docker/start.sh test     # pytest suite (docker/tests)
bash docker/start.sh status   # containers + health + docker stats
bash docker/start.sh logs     # follow node + AI logs
bash docker/start.sh stop     # stop all services
bash docker/start.sh clean    # remove containers + volumes
```

Direct compose equivalents:

```bash
docker compose -f docker/docker-compose.yml ps
docker compose -f docker/docker-compose.yml logs -f devilchain-node
docker compose -f docker/docker-compose.yml build --no-cache devilchain-node
docker compose -f docker/docker-compose.yml down -v
```

---

## Testing

```bash
# 1. Full pytest suite against the running stack
bash docker/start.sh test

# 2. Quick API smoke test (real Ed25519 wallets, signed transfer)
pip install cryptography requests
bash docker/quick_test.sh

# 3. Wallet / coin helper CLIs
python docker/tests/generate_wallets.py --count 3 --export
python docker/tests/generate_coin.py --balance db1x<address>
```

`quick_test.sh` covers: node health, `/api/blocks`, faucet funding, a signed
transfer (mined and looked up by hash), stake/unstake, GraphQL, AI endpoints,
storage store/retrieve and block production.

---

## Notes that trip people up

* **Amounts are integers in µDVC.** `"amount": 50000000` is 50 DVC.
* **Signed endpoints need `public_key` + `signature` + `timestamp`.**
  A made-up signature string is rejected with `400 Invalid signature`.
* **`NEXT_PUBLIC_API_URL` is a build-time value.** To use a non-localhost node,
  rebuild the web images with `--build-arg NEXT_PUBLIC_API_URL=…`.
* **`clean` deletes volumes** and therefore the chain and uploaded files.

---

<p align="center">
  <a href="https://nexuzy.in">Nexuzy Lab</a> &nbsp;|&nbsp;
  <a href="https://devilone.in">Devil One</a> &nbsp;|&nbsp;
  <a href="https://github.com/david0154/DevilChain">GitHub</a>
</p>
