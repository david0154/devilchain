# DevilChain Network — Complete Setup Guide

## Prerequisites

| Tool | Version | Install |
|---|---|---|
| Rust | 1.77+ | `curl https://sh.rustup.rs -sSf \| sh` |
| Node.js | 20+ | `nvm install 20` |
| Flutter | 3.19+ | [flutter.dev](https://flutter.dev/docs/get-started/install) |
| Docker | 24+ | [docker.com](https://docs.docker.com/get-docker/) |
| Python | 3.11+ | `pyenv install 3.11` |
| Git | Any | `apt install git` |

---

## 1. Clone Repository

```bash
git clone https://github.com/david0154/DevilChain.git
cd DevilChain
```

---

## 2. Blockchain Core (Rust)

```bash
cd core
cargo build --release --locked

# Run a mining node (defaults: REST :8545, GraphQL :8546, db /data/chain)
MINER_ADDR=db1xmining_pool_devilchain_000000000 \
DEVIL_DB_PATH=./devilchain-data \
  ./target/release/devilchain-node

# Run a read-only follower that syncs from another node
MINING_ENABLED=false BOOTSTRAP_PEERS=127.0.0.1:8545 DEVIL_DB_PATH=./node2-data \
  ./target/release/devilchain-node
```

The binary takes **no CLI arguments** — everything is configured through
environment variables (`NODE_PORT`, `GRAPHQL_PORT`, `DEVIL_DB_PATH`,
`MINER_ADDR`, `MINER_STAKE`, `MINING_ENABLED`, `BLOCK_TIME`, `BOOTSTRAP_PEERS`).
See [DOCKER.md §6](DOCKER.md#6-environment-variables-real-code-read).

APIs available after start:
- REST: `http://localhost:8545`
- GraphQL: `http://localhost:8546/graphql`

---

## 3. Smart Contracts (Hardhat)

```bash
cd contracts
npm install

# Compile all contracts
npx hardhat compile

# Run all tests
npx hardhat test

# Deploy to local testnet
npx hardhat run scripts/deploy.js --network localhost

# Deploy to DevilChain testnet
npx hardhat run scripts/deploy.js --network devilchain_testnet
```

---

## 4. DevilX Wallet (Flutter)

```bash
cd wallet
flutter pub get

# Run on Android
flutter run -d android

# Run on iOS
flutter run -d ios

# Build release APK
flutter build apk --release

# Build for Windows
flutter build windows --release

# Build for Linux
flutter build linux --release
```

---

## 5. DevilScan Explorer (Next.js)

```bash
cd explorer
npm install

# Development
npm run dev
# → http://localhost:3000

# Production build
npm run build && npm start

# Environment variables
cp .env.example .env.local
# Set NEXT_PUBLIC_API_URL=http://your-node:8545
```

---

## 6. DevilGuard AI (Python)

```bash
cd ai
pip install -r requirements.txt

# Start AI API service (port 8547)
python api.py

# Start AI node (validator/miner)
python node.py

# Run tests
pytest tests/
```

---

## 7. DevilStorage Node (Rust)

```bash
cd storage
cargo build --release
mkdir -p /data/devil-storage
./target/release/devil-storage-node
# → http://localhost:8548
```

---

## 8. DevilSocial (Next.js)

```bash
cd social
npm install && npm run dev
# → http://localhost:3001
```

## 9. DevilChat (Next.js)

```bash
cd chat
npm install && npm run dev
# → http://localhost:3002
```

---

## 10. Full Stack with Docker Compose

```bash
# Full product stack (run from the repository root)
docker compose -f docker/docker-compose.yml up --build -d
docker compose -f docker/docker-compose.yml ps

# 3-node blockchain testnet
docker compose up --build -d

# Logs / stop
docker compose -f docker/docker-compose.yml logs -f devilchain-node
docker compose -f docker/docker-compose.yml down

# Or use the wrapper: bash docker/start.sh {all|node|test|status|logs|stop|clean}
```

Services started:
| Service | URL |
|---|---|
| DevilChain Node | http://localhost:8545 |
| GraphQL API | http://localhost:8546/graphql |
| AI API | http://localhost:8547 |
| Storage Node | http://localhost:8548 |
| Bridge Relayer | http://localhost:8549 |
| DevilScan Explorer | http://localhost:3000 |
| DevilSocial | http://localhost:3001 |
| DevilChat | http://localhost:3002 |

No Postgres/MongoDB/Redis services are part of the stack — the node persists to
sled and the Python services keep state in memory.

Full guide: **[DOCKER.md](DOCKER.md)**.

---

## 11. Testnet Genesis (VPS / Server)

```bash
# On Ubuntu 22.04 VPS
sudo bash scripts/testnet_genesis.sh

# Monitor node
journalctl -u devilchain -f

# Test APIs
curl http://localhost:8545/api/status
curl http://localhost:8545/api/block/latest
```

---

## 12. Environment Variables Reference

| Variable | Default | Description |
|---|---|---|
| `RUST_LOG` | `info` | Core node log level |
| `NODE_PORT` | `8545` | REST API port |
| `GRAPHQL_PORT` | `8546` | GraphQL port |
| `DEVIL_DB_PATH` | `/data/chain` | sled data dir (chain snapshot) |
| `MINER_ADDR` | mining pool wallet | Validator that mines |
| `MINER_STAKE` | `500000000` (500 DVC, µDVC) | Registered miner stake |
| `MINING_ENABLED` | `true` | `false` = follower node |
| `BLOCK_TIME` | `3` | Seconds per mining attempt |
| `BOOTSTRAP_PEERS` | *(empty)* | Comma-separated `host:port` REST peers |
| `P2P_PORT` | `30303` | Reserved (gossip currently uses REST) |
| `NEXT_PUBLIC_API_URL` | `http://localhost:8545` | Explorer/social/chat API endpoint (build-time) |
| `STORAGE_PATH` | `/data/devil-storage` | Storage node data dir |
| `PORT` | service default | Python services / Next.js apps |

---

## 13. Node Types Quick Reference

| Type | Min CPU | Min RAM | Min Disk | Min Stake |
|---|---|---|---|---|
| Lite Node | 2 core | 2 GB | 25 GB SSD | None |
| Validator Node | 4 core | 8 GB | 100 GB SSD | 100 DVC |
| AI Node | 4 core | 8 GB | 100 GB SSD | 100 DVC |
| Archive Node | 8 core | 16 GB | 1 TB SSD | None |
| Storage Node | 2 core | 4 GB | 500 GB HDD | None |

---

## 14. Troubleshooting

**Node won't start:**
```bash
journalctl -u devilchain -n 50
cargo build --release  # Re-build
```

**API not responding:**
```bash
curl http://localhost:8545/api/status
ss -tlnp | grep 8545
```

**Explorer blank page:**
```bash
cd explorer && npm run build
echo 'NEXT_PUBLIC_API_URL=http://localhost:8545' > .env.local
npm start
```

**Contract test failures:**
```bash
cd contracts
npx hardhat clean
npx hardhat compile
npx hardhat test --verbose
```
