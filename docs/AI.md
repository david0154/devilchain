# DevilGuard AI — trust scores, safety scans, LLM

The AI service (`ai/`, port 8547) is rule-based by default and gets an extra
short risk note from any OpenAI-compatible LLM when a key is configured. It
never needs the chain to be reachable to start, and it degrades gracefully.

## Configuration

Put these in `docker/.env` (or the process environment for native runs):

```ini
AI_BASE_URL=https://100milionseek.top/v1
AI_MODEL=deepseek-v4.1-flash-free
AI_API_KEY=...            # HMS_API_KEY also works
NODE_API=http://devilchain-node:8545
AI_DATA_DIR=/data         # reports.json lives here (ai_data volume)
AI_TIMEOUT=20
```

Only the base URL, model and key are provider-specific; any endpoint that
implements `POST /chat/completions` works. The service sends a normal
User-Agent (some providers reject `python-urllib` with 403).

`GET /ai/info` reports `{configured, base_url, model}` — never the key.

## Trust score (1-100)

`GET /trust/{address}` returns an auditable score:

| Band | Grade |
|---|---|
| 1-20 | `CRITICAL` |
| 21-40 | `HIGH_RISK` |
| 41-60 | `UNPROVEN` |
| 61-80 | `NORMAL` |
| 81-100 | `TRUSTED` |

Every change is returned in `factors` with its delta and reason, for example
`+8 Holds a positive DVC balance`, `-12 2 community scam report(s)`.
Signals: balance, transaction history, staked amount, validator registration,
top-20 holder rank, protocol fund wallets, known scam patterns, community
reports, and whether the address exists on-chain at all.

`?ai=1` adds a 3-sentence LLM note (never a promise, never financial advice).

## Reports

```bash
curl -X POST http://localhost:8547/report -H 'Content-Type: application/json' \
  -d '{"address":"db1x…","reason":"asked for seed phrase","reporter":"alice"}'
curl 'http://localhost:8547/reports?address=db1x…'
```

Reports are stored in `/data/reports.json` and each one costs the wallet 12
trust points (capped at 45). The wallet’s **Support** page and every explorer
wallet page have a report form.

## Investor safety / anti-honeypot

`POST /liquidity/check` (optional body `{"address":"db1x…"}`) checks:

- liquidity vault funded and growing from the 10 % fee lock;
- largest holder concentration (< 40 % of tracked balances);
- burn accounting;
- optional target-wallet trust score.

Returns `{safe, verdict, warnings[], checks[]}` — `SAFE` only when every check
passes.

## Continuous block & transaction scanning

On startup the service starts a watcher that polls the node every 8 seconds,
scans every new block’s transactions with the spam/velocity rules, and stores
flagged entries:

```bash
curl http://localhost:8547/alerts
curl http://localhost:8547/summary
```

`/summary` is the public overall score: average trust of the top 20 holders,
minus a penalty per flagged transaction. The explorer home page shows it and
refreshes every 15 s.

## Other endpoints

| Endpoint | Purpose |
|---|---|
| `POST /scan/tx` | per-transaction risk score + guard warnings |
| `POST /scan/address` | spam flags + trust score |
| `POST /scan/contract` | rug-pull patterns in contract source |
| `POST /moderate` | NLP moderation for social/chat |
| `POST /detect/fake-node` | validator anomaly check |
| `POST /blacklist` | add an address to the in-memory blacklist |

All endpoints send CORS headers so the wallet and explorer can call them
directly from the browser.
