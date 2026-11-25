"""Wallet trust scores (1-100), scam reports and investor-safety checks.

Scores are computed from on-chain facts plus community reports:

    1-20   critical risk        (blacklisted, many reports, honeypot pattern)
    21-40  high risk
    41-60  unproven / new wallet
    61-80  normal
    81-100 trusted (funded, active, staked or top holder)

Everything is deterministic and explainable: every delta is returned in
`factors`, so a score can always be audited.
"""

import json
import os
import time
from typing import Any, Dict, List, Optional

import aiohttp

NODE_API = (os.getenv("NODE_API") or "http://127.0.0.1:8545").rstrip("/")
DATA_DIR = os.getenv("AI_DATA_DIR", "/data")
REPORTS_FILE = os.path.join(DATA_DIR, "reports.json")

SCAM_PREFIXES = ("db1xscam", "db1xrug", "db1xfake", "db1xhoneypot")
BLACKLISTED_ADDRESSES = {"db1xburn", "db1x0000000000000000000000000000"}

_reports: Optional[Dict[str, List[dict]]] = None


# ── report storage ───────────────────────────────────────────────────────────

def _load_reports() -> Dict[str, List[dict]]:
    global _reports
    if _reports is not None:
        return _reports
    try:
        os.makedirs(DATA_DIR, exist_ok=True)
        with open(REPORTS_FILE, "r", encoding="utf-8") as f:
            data = json.load(f)
        _reports = {str(k): list(v) for k, v in data.items()}
    except (FileNotFoundError, ValueError, OSError):
        _reports = {}
    return _reports


def _save_reports() -> None:
    try:
        os.makedirs(DATA_DIR, exist_ok=True)
        tmp = REPORTS_FILE + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(_load_reports(), f)
        os.replace(tmp, REPORTS_FILE)
    except OSError:
        pass


def add_report(address: str, reason: str, reporter: str = "anonymous",
               evidence: str = "") -> dict:
    address = (address or "").strip()
    if not address:
        raise ValueError("address is required")
    reason = (reason or "").strip()[:500]
    if len(reason) < 4:
        raise ValueError("reason is too short")
    reports = _load_reports()
    entry = {
        "address": address,
        "reason": reason,
        "reporter": (reporter or "anonymous")[:80],
        "evidence": (evidence or "")[:300],
        "created_at": int(time.time()),
    }
    reports.setdefault(address, []).append(entry)
    _save_reports()
    return {"address": address, "reports": len(reports[address]), "entry": entry}


def reports_for(address: str) -> List[dict]:
    return _load_reports().get(address, [])


def all_reports(limit: int = 100) -> List[dict]:
    flat = [r for rs in _load_reports().values() for r in rs]
    flat.sort(key=lambda r: r.get("created_at", 0), reverse=True)
    return flat[:limit]


# ── node access ──────────────────────────────────────────────────────────────

async def node_get(path: str, timeout: int = 6) -> Optional[Any]:
    try:
        async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=timeout)) as s:
            async with s.get(f"{NODE_API}{path}") as r:
                if r.status != 200:
                    return None
                body = await r.json()
        return body.get("data") if isinstance(body, dict) and "data" in body else body
    except Exception:
        return None


# ── scoring ──────────────────────────────────────────────────────────────────

def _grade(score: int) -> str:
    if score <= 20:  return "CRITICAL"
    if score <= 40:  return "HIGH_RISK"
    if score <= 60:  return "UNPROVEN"
    if score <= 80:  return "NORMAL"
    return "TRUSTED"


async def address_trust(address: str) -> Dict[str, Any]:
    address = (address or "").strip()
    wallet = await node_get(f"/api/wallet/{address}")
    validators = await node_get("/api/validators") or {}
    holders = await node_get("/api/holders?limit=200") or {}
    treasury = await node_get("/api/treasury") or {}

    reports = reports_for(address)
    factors: List[Dict[str, Any]] = []
    score = 50

    def add(delta: int, reason: str) -> None:
        nonlocal score
        score += delta
        factors.append({"delta": delta, "reason": reason})

    balance = int(wallet.get("balance") or 0) if wallet else 0
    tx_count = int(wallet.get("tx_count") or 0) if wallet else 0
    staked = int(wallet.get("staked") or 0) if wallet else 0
    known = wallet is not None and (balance > 0 or tx_count > 0)

    if address.lower().startswith(SCAM_PREFIXES) or address in BLACKLISTED_ADDRESSES:
        add(-45, "Address matches a known scam / reserved pattern")
    if not known:
        add(-20, "No balance and no transactions on this chain yet")
    if balance > 0:
        add(+8, "Holds a positive DVC balance")
        if balance >= 1_000_000_000:      # 1,000 DVC
            add(+7, "Meaningful balance (>= 1,000 DVC)")
    if tx_count >= 3:
        add(+10, "Has on-chain transaction history")
    elif tx_count >= 1:
        add(+4, "One confirmed transaction")
    if staked > 0:
        add(+10, "Has staked DVC (skin in the game)")
    if validators:
        for v in validators.get("validators", []):
            if v.get("address") == address:
                add(+8 if v.get("active") else +3,
                    "Registered validator" + (" (active)" if v.get("active") else ""))
                break
    for h in (holders.get("holders") or [])[:20]:
        if h.get("address") == address:
            add(+5, f"Top-20 holder (rank {h.get('rank')})")
            break

    # The chain's own treasury and genesis/infrastructure allocations are
    # system-controlled and auditable (admin pubkey + TOTP), so they should not
    # be scored like an unknown wallet just because they rarely transact.
    is_system = False
    for fund_key in ("dev_wallet", "dao_wallet", "liquidity_vault", "marketing_wallet"):
        if treasury.get(fund_key) == address:
            is_system = True
            break
    if address.startswith((
        "db1xecosystem", "db1xmining_pool", "db1xdao_", "db1xdev_",
        "db1xmarketing_", "db1xliquidity_", "db1xtreasury",
    )):
        is_system = True
    if is_system:
        add(+30, "Chain infrastructure / owner-operated system wallet (single-system deployment)")

    if reports:
        penalty = min(45, 12 * len(reports))
        add(-penalty, f"{len(reports)} community scam report(s)")

    score = max(1, min(100, score))
    return {
        "address": address,
        "trust_score": score,
        "grade": _grade(score),
        "factors": factors,
        "reports": {"count": len(reports), "latest": reports[-3:]},
        "on_chain": {
            "known": known,
            "balance": balance,
            "balance_dvc": balance / 1_000_000,
            "tx_count": tx_count,
            "staked": staked,
            "staked_dvc": staked / 1_000_000,
        },
        "checked_at": int(time.time()),
    }


async def honeypot_check(address: str = "") -> Dict[str, Any]:
    """Investor-safety / anti-honeypot rules for the native coin and a wallet."""
    treasury = await node_get("/api/treasury") or {}
    holders = await node_get("/api/holders?limit=200") or {}
    params = await node_get("/api/chain/params") or {}

    warnings: List[str] = []
    checks: List[Dict[str, Any]] = []

    liquidity = int(treasury.get("liquidity") or 0)
    checks.append({"check": "liquidity_pool_funded", "ok": liquidity > 0,
                   "detail": f"liquidity vault balance = {liquidity / 1_000_000:.6f} DVC"})
    if liquidity <= 0:
        warnings.append("Liquidity vault is empty — swaps could fail or be one-sided")

    split = (params.get("fees") or {}).get("split") or {}
    lock_ok = int(split.get("liquidity", 0)) > 0
    checks.append({"check": "liquidity_fee_lock", "ok": lock_ok,
                   "detail": f"{split.get('liquidity', 0)}% of every gas fee is locked into liquidity"})
    if not lock_ok:
        warnings.append("No fee share is routed to liquidity")

    rows = holders.get("holders") or []
    total = sum(int(h.get("balance") or 0) for h in rows) or 1
    top1 = (int(rows[0]["balance"]) / total * 100) if rows else 0.0
    checks.append({"check": "top_holder_concentration", "ok": top1 < 40,
                   "detail": f"largest holder owns {top1:.2f}% of tracked balances"})
    if top1 >= 40:
        warnings.append("One address holds a very large share — centralisation risk")

    if address:
        trust = await address_trust(address)
        checks.append({"check": "target_wallet_trust", "ok": trust["trust_score"] > 40,
                       "detail": f"trust score {trust['trust_score']}/100 ({trust['grade']})"})
        if trust["trust_score"] <= 40:
            warnings.append("Target wallet has a low trust score")

    burn_ok = int(treasury.get("burn") or 0) >= 0
    checks.append({"check": "burn_accounting", "ok": burn_ok,
                   "detail": f"burn balance = {int(treasury.get('burn') or 0) / 1_000_000:.6f} DVC"})

    return {
        "address": address or None,
        "safe": len(warnings) == 0,
        "verdict": "SAFE" if not warnings else "CAUTION",
        "warnings": warnings,
        "checks": checks,
        "liquidity_locked_pct": split.get("liquidity", 0),
        "checked_at": int(time.time()),
    }
