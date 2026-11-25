"""
DevilAI FastAPI Service
Endpoints for AI risk scoring, contract analysis, NLP moderation
Port: 8547
"""

import asyncio
import os
import time
from collections import deque
from typing import Optional

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import Dict, Any, Optional, List
from guard import DevilGuardAI
from node import AIRiskScorer, NLPModerator, GraphAIFraudDetector
import llm
import trust
import uvicorn
import logging

logging.basicConfig(level=logging.INFO)
log = logging.getLogger("devil_ai_api")

app = FastAPI(
    title="DevilGuard AI API",
    description="AI Security Engine for DevilChain Network",
    version="1.0.0"
)

# The wallet / explorer call this service directly from the browser.
app.add_middleware(CORSMiddleware,
    allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


# Singletons
guard = DevilGuardAI()
scorer = AIRiskScorer()
nlp = NLPModerator()
graph_ai = GraphAIFraudDetector()


class TransactionIn(BaseModel):
    tx_hash: Optional[str] = None
    from_addr: str
    to_addr: str
    amount: float
    gas_fee: float
    timestamp: Optional[int] = None


class ContractIn(BaseModel):
    source_code: str
    name: Optional[str] = "Unknown"


class TextIn(BaseModel):
    text: str
    context: Optional[str] = "general"


class AddressIn(BaseModel):
    address: str


class NodeInfoIn(BaseModel):
    address: str
    staked: float
    is_validator: bool
    uptime_percent: float


@app.get("/")
def root():
    return {
        "service": "DevilGuard AI",
        "network": "DevilChain",
        "version": "1.0.0",
        "endpoints": ["/scan/tx", "/scan/contract", "/scan/address", "/moderate", "/detect/fake-node"]
    }


@app.get("/health")
def health():
    return {"status": "ok", "service": "DevilGuard AI"}


@app.post("/scan/tx")
def scan_transaction(tx: TransactionIn):
    """AI risk score a transaction"""
    tx_dict = {
        "from": tx.from_addr,
        "to": tx.to_addr,
        "amount": tx.amount,
        "gas_fee": tx.gas_fee
    }
    score = scorer.score_transaction(tx_dict)
    guard_result = guard.analyze_transaction(tx_dict)
    return {
        "ai_score": round(score, 4),
        "safe": scorer.is_safe(score),
        "guard_warnings": guard_result.get("warnings", []),
        "verdict": "SAFE" if scorer.is_safe(score) else "FLAGGED"
    }


@app.post("/scan/contract")
def scan_contract(contract: ContractIn):
    """Analyze smart contract for rug pulls, scams"""
    guard_result = guard.analyze_contract(contract.source_code)
    graph_result = graph_ai.analyze_contract(contract.source_code)
    combined_risk = (guard_result["risk_score"] + graph_result["risk_score"]) / 2
    return {
        "contract_name": contract.name,
        "safe": combined_risk < 0.5,
        "combined_risk_score": round(combined_risk, 4),
        "guard_warnings": guard_result["warnings"],
        "graph_warnings": graph_result["warnings"],
        "verdict": "SAFE" if combined_risk < 0.5 else "HIGH_RISK"
    }


@app.post("/scan/address")
async def scan_address(body: AddressIn):
    """Spam flags + public trust score (1-100) for an address."""
    is_spam = guard.detect_spam_address(body.address)
    blacklisted = body.address in guard.blacklist
    report = await trust.address_trust(body.address)
    return {
        "address": body.address,
        "is_spam": is_spam,
        "blacklisted": blacklisted,
        "safe": (not is_spam and not blacklisted) and report["trust_score"] > 40,
        "trust_score": report["trust_score"],
        "grade": report["grade"],
        "factors": report["factors"],
        "reports": report["reports"]["count"],
    }


@app.post("/moderate")
def moderate_content(body: TextIn):
    """NLP content moderation for DevilSocial/DevilChat"""
    result = nlp.moderate(body.text)
    return {
        "text_preview": body.text[:80],
        "safe": result["safe"],
        "risk_score": result["risk_score"],
        "flagged_patterns": result["flagged_patterns"],
        "action": "ALLOW" if result["safe"] else "BLOCK"
    }


@app.post("/detect/fake-node")
def detect_fake_node(node: NodeInfoIn):
    """Detect fake/malicious validator nodes"""
    node_dict = {
        "address": node.address,
        "staked": node.staked,
        "is_validator": node.is_validator,
        "uptime_percent": node.uptime_percent
    }
    is_fake = graph_ai.detect_fake_node(node_dict)
    return {
        "address": node.address,
        "is_fake": is_fake,
        "verdict": "FAKE_NODE" if is_fake else "LEGITIMATE",
        "recommendation": "Remove from validator set" if is_fake else "OK"
    }


@app.post("/blacklist")
def blacklist_address(body: AddressIn):
    """Add address to AI blacklist"""
    guard.blacklist_address(body.address)
    return {"address": body.address, "action": "BLACKLISTED"}


# ── Trust scores, reports, safety checks ─────────────────────────────────────

class ReportIn(BaseModel):
    address: str
    reason: str
    reporter: Optional[str] = ""
    tx_hash: Optional[str] = ""


class LiquidityIn(BaseModel):
    address: Optional[str] = ""


@app.get("/ai/info")
def ai_info():
    """Which LLM provider is configured (never returns the key)."""
    return {**llm.info(), "service": "DevilGuard AI", "version": "1.2.0"}


@app.get("/trust")
def trust_index():
    """Service index for the Trust API (per-wallet score is at /trust/{address})."""
    return {
        "service": "DevilGuard Trust API",
        "version": "1.2.0",
        "endpoints": {
            "score": "GET /trust/{address}  (1-100 trust score with auditable factors)",
            "score_with_ai": "GET /trust/{address}?ai=1  (+ short LLM risk note)",
            "report": "POST /report  {address, reason, reporter, tx_hash?}",
            "reports": "GET /reports?address=... (or omit address for all)",
            "liquidity": "POST /liquidity/check  {address?}",
            "alerts": "GET /alerts",
            "summary": "GET /summary  (overall chain safety score)",
        },
        "grade_bands": "1-20 critical, 21-40 high risk, 41-60 unproven, 61-80 normal, 81-100 trusted",
        "note": "DevilChain is a single owner-operated system: infrastructure and genesis wallets are scored as trusted.",
    }


@app.get("/trust/{address}")
async def get_trust(address: str, ai: bool = False):
    """Public trust score 1-100 with an auditable factor breakdown."""
    result = await trust.address_trust(address)
    if ai and llm.available():
        facts = ", ".join(f"{f['delta']:+d} {f['reason']}" for f in result["factors"]) or "no signals"
        result["ai_note"] = llm.risk_note(
            f"Wallet {address} scored {result['trust_score']}/100 ({result['grade']}).", facts)
    return result


@app.post("/report")
def report_wallet(body: ReportIn):
    """Community scam report for a wallet (stored and weighted in its score)."""
    try:
        return trust.add_report(body.address, body.reason, body.reporter or "anonymous",
                                body.tx_hash or "")
    except ValueError as e:
        raise HTTPException(400, str(e))


@app.get("/reports")
def list_reports(limit: int = 100, address: Optional[str] = None):
    if address:
        rows = trust.reports_for(address)
        return {"address": address, "reports": rows, "count": len(rows)}
    rows = trust.all_reports(limit)
    return {"reports": rows, "count": len(rows)}


@app.post("/liquidity/check")
async def liquidity_check(body: LiquidityIn):
    """Investor protection: liquidity lock, concentration, honeypot heuristics."""
    return await trust.honeypot_check(body.address or "")


# ── Every block / transaction is scanned in the background ───────────────────

ALERTS: deque = deque(maxlen=300)
_SEEN_BLOCK = {"height": 0}


async def _scan_block(height: int) -> None:
    block = await trust.node_get(f"/api/block/{height}")
    if not block:
        return
    for tx in block.get("transactions", []):
        tx_view = {
            "from": tx.get("from", ""),
            "to": tx.get("to", ""),
            "amount": int(tx.get("amount") or 0) / 1_000_000,
            "gas_fee": int(tx.get("gas_fee") or 0) / 1_000_000,
        }
        score = scorer.score_transaction(tx_view)
        guard_result = guard.analyze_transaction(tx_view)
        if score < scorer.threshold or guard_result["warnings"]:
            ALERTS.append({
                "type": "transaction",
                "block": height,
                "tx_hash": tx.get("tx_hash"),
                "from": tx_view["from"],
                "to": tx_view["to"],
                "score": round(score, 3),
                "verdict": "SAFE" if score >= scorer.threshold else "FLAGGED",
                "warnings": guard_result["warnings"],
                "at": int(time.time()),
            })


async def _watch_chain() -> None:
    while True:
        try:
            status = await trust.node_get("/api/status")
            height = int((status or {}).get("height") or 0)
            if height > _SEEN_BLOCK["height"]:
                start = max(_SEEN_BLOCK["height"], height - 5) + 1
                for h in range(start, height + 1):
                    await _scan_block(h)
                _SEEN_BLOCK["height"] = height
                scorer.reset_block_counters()
        except Exception as e:  # never let the watcher die
            log.warning(f"[AI watch] {e}")
        await asyncio.sleep(8)


@app.on_event("startup")
async def _startup() -> None:
    asyncio.create_task(_watch_chain())
    log.info("[AI] block watcher started; llm=%s", llm.info()["configured"])


@app.get("/alerts")
def alerts(limit: int = 50):
    rows = list(ALERTS)[-limit:][::-1]
    return {"alerts": rows, "count": len(rows)}


@app.get("/summary")
async def summary():
    """Overall chain safety score (0-100) plus the last alerts."""
    status = await trust.node_get("/api/status") or {}
    holders = await trust.node_get("/api/holders?limit=50") or {}
    top = holders.get("holders") or []
    scored = []   # (trust_score, balance) pairs
    for h in top[:20]:
        t = await trust.address_trust(h["address"])
        scored.append((t["trust_score"], int(h.get("balance") or 0)))
    total_balance = sum(b for _, b in scored)
    if total_balance > 0:
        # Weight by held supply so a 200M-DVC treasury wallet counts more than a
        # 1-DVC holder. This is a more honest picture of where the risk is.
        avg = sum(s * b for s, b in scored) / total_balance
    else:
        avg = (sum(s for s, _ in scored) / len(scored)) if scored else 50.0
    flagged = sum(1 for a in ALERTS if a.get("verdict") == "FLAGGED")
    penalty = min(30, flagged * 2)
    overall = max(0, min(100, round(avg - penalty)))
    return {
        "overall_safety_score": overall,
        "average_top_holder_trust": round(avg, 1),
        "weighting": "balance",
        "simple_average_top_holder_trust": round((sum(s for s, _ in scored) / len(scored)) if scored else 50.0, 1),
        "holders_sampled": len(scored),
        "alerts": len(ALERTS),
        "flagged_transactions": flagged,
        "height": status.get("height"),
        "chain_id": status.get("chain_id"),
        "score_breakdown": {
            # The number is not a token audit: it is the average wallet-trust
            # score of the largest holders, with a penalty for flagged txs.
            "formula": "average trust of the top 20 holders - 2 points per flagged transaction (max 30), clamped 0-100",
            "base_trust": 50,
            "average_top_holder_trust": round(avg, 1),
            "holder_bonus_over_base": round(avg - 50, 1),
            "alert_penalty": penalty,
            "holders_sampled": len(scored),
            "what_it_means": (
                "The top-20 score is supply-weighted, so a 200M-DVC treasury wallet counts more than a "
                "1-DVC holder: it reflects where most DVC actually sits. Every wallet starts at 50 and "
                "earns points for balance, transaction history, staking, validator status, top-20 rank "
                "and protocol-fund ownership. A score in the 80s therefore means the bulk of supply is in "
                "system/infrastructure wallets with no flagged transactions - the trusted band (90+), not a token audit."
            ),
        },
        "coin": {
            "symbol": "DVC",
            "type": "native",
            "contract": None,
            "note": "Native coin: no token contract on DevilChain. AI Guard holds no separate token.",
        },
        "llm": llm.info(),
        "at": int(time.time()),
    }


if __name__ == "__main__":
    uvicorn.run("api:app", host="0.0.0.0", port=8547, reload=False)
