# DevilChain Network — Deployment Guide

> **Developed by [Nexuzy Lab](https://nexuzy.in) | Powered by [Devil One](https://devilone.in)**

---

## Minimum Requirements

| Tier | CPU | RAM | Disk | Services |
|---|---|---|---|---|
| **Minimal** | 1 Core | 512MB + swap | 5 GB | Node + AI only |
| **Lite** | 1 Core | 1 GB | 10 GB | Node + AI + Storage + Bridge + Explorer |
| **Standard** | 2 Core | 2 GB | 20 GB | All services (no miner) |
| **Full** | 4 Core | 4 GB | 40 GB | All services + miner |

---

## Option 1 — One-Line VPS Deploy (Recommended)

```bash
curl -fsSL https://raw.githubusercontent.com/david0154/DevilChain/main/docker/deploy.sh | bash
```

This script:
- Installs Docker if missing (Ubuntu/Debian/CentOS/Fedora)
- Creates 1GB swap if RAM < 2GB
- Applies Linux kernel optimizations
- Clones repo + starts all services
- Prints public URLs

---

## Option 2 — Manual Docker

```bash
git clone https://github.com/david0154/DevilChain.git
cd DevilChain
bash docker/start.sh all
```

---

## Option 3 — Node Only (512MB VPS)

```bash
bash docker/start.sh node
# Starts: node + AI + redis only
# Uses ~350MB RAM total
```

---

## Resource Usage Per Service

| Service | CPU Limit | RAM Limit | Image Size |
|---|---|---|---|
| devilchain-node | 0.6 CPU | 400 MB | ~120 MB (Debian slim + static-ish binary) |
| devilguard-ai | 0.4 CPU | 256 MB | ~150 MB (python:3.11-slim) |
| devilstorage | 0.2 CPU | 128 MB | ~110 MB |
| devilbridge | 0.2 CPU | 128 MB | ~150 MB |
| devilscan | 0.3 CPU | 256 MB | ~180 MB (Next.js standalone) |
| devilsocial | 0.2 CPU | 192 MB | ~180 MB |
| devilchat | 0.2 CPU | 192 MB | ~180 MB |
| **TOTAL** | **~2.1 CPU** | **~1.5 GB** | — |

> On a 2 GB VPS all services fit with ~500 MB headroom. Use `bash docker/start.sh node`
> for the minimal profile (~700 MB).

---

## Start Commands

```bash
bash docker/start.sh all      # Full stack (auto detects resources)
bash docker/start.sh node     # Node + AI only (minimal)
bash docker/start.sh test     # Run test suite
bash docker/start.sh status   # Show resource usage + health
bash docker/start.sh logs     # Live logs
bash docker/start.sh stop     # Stop all
bash docker/start.sh clean    # Remove everything
```

## Mining

Mining is built into the node container (there is no separate miner service or
profile). Control it per node:

```bash
# miner (default in both compose files)
-e MINING_ENABLED=true -e MINER_ADDR=db1xmining_pool_devilchain_000000000

# follower / read-only node
-e MINING_ENABLED=false -e BOOTSTRAP_PEERS=node1:8545
```

Steps (block height, miner balance, fee split) are visible in
`docker compose logs -f devilchain-node`.

---

## Auto-Scaling: Resource Detection

`start.sh` auto-detects RAM and adjusts:

| RAM | Mode | Services Started |
|---|---|---|
| < 800 MB | Minimal | node + AI + redis |
| 800MB – 1.5GB | Lite | + storage + bridge + explorer |
| > 1.5 GB | Full | All 8 services |

---

## Production VPS Recommended

```
Provider: Hetzner CX21 / DigitalOcean Basic / Vultr Regular
OS:       Ubuntu 22.04 LTS
CPU:      2 vCPU
RAM:      4 GB
Disk:     40 GB SSD
Cost:     ~$6–12/month
```

---

<p align="center">
  DevilChain Deploy Guide &nbsp;|&nbsp;
  <a href="https://nexuzy.in">Nexuzy Lab</a> &nbsp;|&nbsp;
  <a href="https://devilone.in">Devil One</a>
</p>
