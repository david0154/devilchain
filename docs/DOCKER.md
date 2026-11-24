# DevilChain Network — Docker & Installation Guide

> **Developed by [Nexuzy Lab](https://nexuzy.in) | Powered by [Devil One](https://devilone.in)**

This is the single source of truth for running DevilChain with Docker: what each
image builds, what every port does, which environment variables are actually read
by the code, how data is persisted, and how to verify a deployment.

---

## Table of contents

1. [Requirements](#1-requirements)
2. [Two compose stacks](#2-two-compose-stacks)
3. [Quick start](#3-quick-start)
4. [Image map](#4-image-map)
5. [Ports](#5-ports)
6. [Environment variables (real, code-read)](#6-environment-variables-real-code-read)
7. [Persistence and volumes](#7-persistence-and-volumes)
8. [Verifying a deployment](#8-verifying-a-deployment)
9. [Building images individually](#9-building-images-individually)
10. [Resource sizing](#10-resource-sizing)
11. [VPS deployment](#11-vps-deployment)
12. [Troubleshooting](#12-troubleshooting)
13. [Known limitations](#13-known-limitations)

---

## 1. Requirements

| Tool | Minimum | Notes |
|---|---|---|
| Docker Engine | 24+ | Docker Desktop on Windows/macOS |
| Docker Compose | v2 (`docker compose`) | `docker-compose` v1 is not supported |
| RAM | 2 GB (node + AI ≈ 700 MB) | 4 GB for the full product stack |
| Disk | 5 GB free | Rust builder layers are the bulk; runtime images are small |
| curl | any | health checks and verification |

Ports used by default: `8545`, `8546`, `8547`, `8548`, `8549`, `3000`, `3001`, `3002`, `3003`.
Ports `8555/8556` and `8565/8566` are only used by the optional 3-node testnet.

---

## 2. Two compose stacks

The repository ships **two** compose files on purpose:

| File | What it runs | When to use it |
|---|---|---|
| `docker-compose.yml` (repo root) | 3-node testnet (`node1` miner + 2 followers) + DevilGuard AI | Testing consensus, block gossip and sync |
| `docker/docker-compose.yml` | Full product stack: node, AI, storage, bridge, explorer, social, chat, wallet | Running the demo dApp suite / a public testnet box |

Per-service URLs, test-wallet instructions and the AI engine are documented in
**[LOCAL_DEPLOY.md](LOCAL_DEPLOY.md)**.

Both build from the per-service Dockerfiles in `core/`, `ai/`, `storage/`,
`bridge/`, `explorer/`, `social/` and `chat/`.

---

## 3. Quick start

### 3.1 Blockchain testnet (3 nodes)

```bash
git clone https://github.com/david0154/DevilChain.git
cd DevilChain
docker compose up --build -d
docker compose ps           # wait for node1..node3 to report "healthy"
```

Check it:

```bash
curl -s http://localhost:8545/api/status | head -c 400; echo
curl -s http://localhost:8545/api/block/latest | head -c 400; echo
```

* `node1` mines (`MINING_ENABLED=true`) and is the bootstrap seed.
* `node2`/`node3` are followers (`MINING_ENABLED=false`) that sync from `node1`
  through `BOOTSTRAP_PEERS` (REST gossip — see [§13](#13-known-limitations)).
* Chain data lives in the `node1-data`, `node2-data`, `node3-data` volumes.

### 3.2 Full product stack

```bash
docker compose -f docker/docker-compose.yml up --build -d
docker compose -f docker/docker-compose.yml ps
bash docker/start.sh status      # containers + health + resource usage
```

### 3.3 Scripted start (recommended on a VPS)

```bash
bash docker/start.sh all      # auto-selects minimal/lite/full from available RAM
bash docker/start.sh node     # node + AI only
bash docker/start.sh test     # pytest suite against the running stack
bash docker/start.sh status
bash docker/start.sh logs
bash docker/start.sh stop
bash docker/start.sh clean    # removes containers AND volumes
```

---

## 4. Image map

| Image | Dockerfile | Built from | Runtime | Purpose |
|---|---|---|---|---|
| `devilchain-node:local` | `core/Dockerfile` (or root `Dockerfile`) | Rust 1.x → Debian slim | `devilchain-node` | L1 node: REST, GraphQL, gossip, mining, sled store |
| `devilguard-ai:local` | `ai/Dockerfile` | Python 3.11 | `uvicorn api:app` | DevilGuard risk scoring, contract scan, NLP moderation |
| `devilstorage:local` | `storage/Dockerfile` | Rust 1.x → Debian slim | `devil-storage-node` | Content-addressed file store (CID) |
| `devilbridge:local` | `bridge/Dockerfile` | Python 3.11 | `uvicorn src.main:app` | Bridge relayer API |
| `devilscan:local` | `explorer/Dockerfile` | Node 20 alpine | `node server.js` | Block explorer (Next.js standalone) |
| `devilsocial:local` | `social/Dockerfile` | Node 20 alpine | `node server.js` | Social feed UI |
| `devilchat:local` | `chat/Dockerfile` | Node 20 alpine | `node server.js` | Wallet-to-wallet chat UI |

Notes:

* Rust images build with a **committed `Cargo.lock`** (`cargo build --release --locked`),
  so dependency versions are reproducible. If you change `Cargo.toml`, regenerate
  the lock (`cd core && cargo generate-lockfile`).
* All images run a container health check, so `depends_on: condition: service_healthy`
  is meaningful.
* Node, storage and the Next.js apps run as non-root users.

---

## 5. Ports

| Port | Service | Protocol |
|---|---|---|
| 8545 | Node REST API | HTTP/JSON |
| 8546 | Node GraphQL (`/graphql`) | HTTP/JSON |
| 8547 | DevilGuard AI | HTTP/JSON |
| 8548 | DevilStorage | HTTP/JSON |
| 8549 | DevilBridge | HTTP/JSON |
| 3000 | DevilScan explorer | HTTP |
| 3001 | DevilSocial | HTTP |
| 3002 | DevilChat | HTTP |
| 3003 | DevilWallet (web wallet) | HTTP |
| 8555 / 8556 | node2 REST / GraphQL (host mapping) | HTTP |
| 8565 / 8566 | node3 REST / GraphQL (host mapping) | HTTP |

`P2P_PORT` (30303) is reserved for the future libp2p transport. Today peer
gossip and chain sync run over the REST API, so no P2P port mapping is required.

---

## 6. Environment variables (real, code-read)

Only the variables below are read by the code. Anything else in an old compose
file or doc has no effect.

### Node (`core`)

| Variable | Default | Meaning |
|---|---|---|
| `NODE_PORT` | `8545` | REST API bind port |
| `GRAPHQL_PORT` | `8546` | GraphQL bind port |
| `P2P_PORT` | `30303` | Reserved / logged |
| `DEVIL_DB_PATH` | `/data/chain` | sled directory for the chain snapshot |
| `MINER_ADDR` | mining pool wallet | Validator address that mines and earns rewards |
| `MINER_STAKE` | `500000000` (500 DVC, µDVC) | Stake registered for the miner (min 100 DVC) |
| `MINING_ENABLED` | `true` | `false` = follower node (sync only, no blocks) |
| `BLOCK_TIME` | `3` | Seconds between mining attempts |
| `BOOTSTRAP_PEERS` | *(empty)* | Comma-separated `host:port` REST peers, e.g. `node1:8545` |
| `RUST_LOG` | `info` | `error` / `warn` / `info` / `debug` |

### AI, storage, bridge, web apps

| Variable | Default | Service |
|---|---|---|
| `PORT` | `8548` / `8549` / `300x` | storage, bridge, Next.js apps |
| `STORAGE_PATH` | `/data/devil-storage` | storage |
| `CAPACITY_GB` | `100` | storage quota |
| `NODE_ADDR` | `db1xstorage001` | storage node identity |
| `NODE_API` | — | bridge → node REST URL |
| `NEXT_PUBLIC_API_URL` | `http://localhost:8545` | explorer / social / chat → node REST URL |

> `NEXT_PUBLIC_*` values are baked in at **build** time. If you point the explorer
> at a different node, rebuild the image with
> `--build-arg NEXT_PUBLIC_API_URL=http://your-host:8545` and set the same value
> in the compose `environment:` block.

---

## 7. Persistence and volumes

| Volume | Container path | Contents |
|---|---|---|
| `node1-data` / `node2-data` / `node3-data` | `/data/chain` | sled database + chain snapshot |
| `chain_data` | `/data/chain` | sled database (full stack) |
| `storage_data` | `/data/devil-storage` | uploaded files, keyed by CID |

The node writes a **full chain snapshot** (blocks, balances, nonces, supply,
timelocks) to sled after every accepted block, and restores it on boot. A mined
chain therefore survives `docker compose restart` and image rebuilds.

```bash
# Wipe chain + storage data
bash docker/start.sh clean
```

---

## 8. Verifying a deployment

```bash
# Node
curl -s http://localhost:8545/api/status
curl -s http://localhost:8545/api/block/latest
curl -s "http://localhost:8545/api/blocks?limit=5"
curl -s http://localhost:8545/api/validators
curl -s http://localhost:8545/api/coin

# GraphQL
curl -s -X POST http://localhost:8546/graphql \
  -H 'Content-Type: application/json' -d '{"query":"{ status }"}'

# AI / storage / bridge
curl -s http://localhost:8547/health
curl -s http://localhost:8548/stats
curl -s http://localhost:8549/health

# End-to-end wallet + signed transaction flow
bash docker/quick_test.sh
```

`docker/quick_test.sh` generates real Ed25519 keys, funds them from the faucet,
signs a transfer, waits for the block and checks balances. It needs
`pip install cryptography` (signed steps are skipped otherwise).

State-changing endpoints **require a valid Ed25519 signature**:

* `POST /api/send` — build `from:to:amount:gas_fee:nonce:timestamp`,
  hex-SHA-256 it, then sign **that hash string** (client-supplied `timestamp`,
  ±600 s window), plus `public_key`.
* `POST /api/stake` — over `stake:{address}:{amount}`.
* `POST /api/unstake` — over `unstake:{address}:{amount}`.
* `POST /api/vote` — over `vote:{proposal_id}:{vote}`.

Amounts are **integers in µDVC** (`1 DVC = 1_000_000`). `GET /api/faucet`-style
JSON bodies with `"amount": 50` mean 50 µDVC, not 50 DVC.

### Automated checks

```bash
bash docker/quick_test.sh    # 28 smoke checks, needs python3 + cryptography
bash docker/start.sh test    # pytest suite (42 tests) inside the compose network
```

`start.sh test` runs the tester container attached to the compose network, so
service names (`devilchain-node`, `devilguard-ai`, `devilscan`, …) resolve.
Last full run of the stack below: **42 passed, 0 failed**.

### What was verified end to end

| Surface | Check | Result |
|---|---|---|
| `devilchain-node` | mining, REST + GraphQL, sled snapshot | ✅ blocks every `BLOCK_TIME` |
| 3-node testnet | `node2`/`node3` catch up to `node1` over `BOOTSTRAP_PEERS` | ✅ identical heights |
| Signed transfer | faucet → signed `/api/send` → mined → `/api/tx/{hash}` | ✅ |
| Stake / unstake | Ed25519-signed, registry updated | ✅ |
| `devilguard-ai` | `/health`, `/scan/tx`, `/scan/contract`, `/moderate`, `/detect/fake-node` | ✅ |
| `devilstorage` | `/stats`, `/store`, `/retrieve/{cid}` | ✅ round-trip |
| `devilbridge` | `/health` | ✅ |
| `devilscan` / `devilsocial` / `devilchat` | HTTP 200 + rendered HTML | ✅ |
| `sdk/python` | `sign_transfer` + `send_dvc` against a live node | ✅ accepted |
| `sdk/js` | WebCrypto Ed25519 `sendDvc` against a live node | ✅ accepted |

> The root testnet stack and the full product stack both publish `8545`/`8546`.
> Run one at a time (`bash docker/start.sh stop` before switching).

---

## 9. Building images individually

Each service builds on its own (context = its directory):

```bash
docker build -t devilchain-node ./core
docker build -t devilguard-ai ./ai
docker build -t devilstorage ./storage
docker build -t devilbridge ./bridge
docker build -t devilscan ./explorer
docker build -t devilsocial ./social
docker build -t devilchat ./chat
```

Run a single node:

```bash
docker run --rm -p 8545:8545 -p 8546:8546 \
  -v devilchain-data:/data/chain \
  -e MINING_ENABLED=true \
  -e MINER_ADDR=db1xmining_pool_devilchain_000000000 \
  devilchain-node
```

---

## 10. Resource sizing

| Profile | Services | RAM | CPU | Disk |
|---|---|---|---|---|
| Minimal | node + AI | ~700 MB | 1 | 5 GB |
| Lite | + storage + bridge + explorer | ~1.1 GB | 2 | 10 GB |
| Full | all seven services | ~1.5 GB | 2 | 20 GB |
| 3-node testnet | 3 × node + AI | ~1.6 GB | 2 | 10 GB |

Compose `mem_limit` / `cpus` values in `docker/docker-compose.yml` are enforced
by `docker compose`. (The Swarm-only `deploy.resources` block is deliberately not
used, because it is ignored by plain `docker compose up`.)

---

## 11. VPS deployment

```bash
# Ubuntu 22.04/24.04, as root
apt update && apt install -y docker.io docker-compose-plugin git
git clone https://github.com/david0154/DevilChain.git /opt/devilchain
cd /opt/devilchain
bash docker/start.sh all
```

`docker/deploy.sh` automates this (installs Docker, creates swap below 2 GB RAM,
applies kernel tuning, clones, starts). It uses `sudo`-level paths, so review it
before piping it into `bash`.

---

## 12. Troubleshooting

**A service is stuck in `unhealthy`**

```bash
docker compose -f docker/docker-compose.yml ps
docker compose -f docker/docker-compose.yml logs --tail=100 devilchain-node
docker inspect --format '{{json .State.Health}}' devilchain_node | head -c 500
```

**`cargo build` fails inside Docker**

* Rebuild without cache: `docker build --no-cache -t devilchain-node ./core`.
* If Cargo reports "requires rustc 1.8x", your `Cargo.lock` was edited/removed —
  regenerate it (`cd core && cargo generate-lockfile`) and rebuild.
* If `apt-get` fails with DNS errors, the build host has no network access to
  Debian mirrors; fix Docker DNS and retry.

**Explorer shows no blocks** — it polls `NEXT_PUBLIC_API_URL`. Inside Docker the
browser must reach the node on the *host* (`http://localhost:8545`), not the
container name. The full-stack compose already does this.

**Port already in use** — `ss -tlnp | grep 8545` (Linux) or
`netstat -ano | findstr :8545` (Windows), then change the host side of the
mapping (`"9545:8545"`).

**Everything is wedged** — `bash docker/start.sh clean && bash docker/start.sh all`.

---

## 13. Known limitations

These are honest constraints of the current testnet, not Docker issues:

* **Gossip is REST-based.** Nodes poll `BOOTSTRAP_PEERS/api/status` every 5 s,
  push their latest block to `/api/p2p/block` when a peer is behind, and pull
  missing blocks from peers that are ahead. There is no libp2p transport yet,
  so peers must be reachable by hostname/IP and REST port.
* **The chain snapshot is node-local.** There is no state trie or light client;
  a fresh follower starts at genesis and catches up by pulling blocks.
* **The Flutter wallet (`wallet/`) is a UI prototype.** It performs no real
  Ed25519 signing, so transfers must be sent with a signer such as
  `docker/quick_test.sh` or the SDKs in `sdk/`.
* **`POST /api/vote` needs an existing proposal**, and proposals are only created
  in-engine (`DaoGovernance::create_proposal`) — there is no REST endpoint yet.
* **The devteam fee split is 55/18/10/10/7** (miner/dev/burn/liquidity/marketing),
  as implemented in `core/src/tokenomics.rs` and reported by `GET /api/coin`.

---

<p align="center">
  DevilChain Docker Guide &nbsp;|&nbsp;
  <a href="https://nexuzy.in">Nexuzy Lab</a> &nbsp;|&nbsp;
  <a href="https://devilone.in">Devil One</a>
</p>
