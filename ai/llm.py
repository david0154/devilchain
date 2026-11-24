"""OpenAI-compatible LLM client.

Any provider that speaks the OpenAI chat-completions API works; configure it
with environment variables (nothing is hard-coded):

    AI_API_KEY   / HMS_API_KEY   API key
    AI_BASE_URL                  default: https://100milionseek.top/v1
    AI_MODEL                     default: deepseek-v4.1-flash-free
    AI_TIMEOUT                   seconds, default 20

The service stays fully functional without a key — the LLM only adds a short
human-readable note to reports; all scores are computed from on-chain rules.
"""

import json
import os
import urllib.error
import urllib.request

def _key() -> str:
    return (os.getenv("AI_API_KEY") or os.getenv("HMS_API_KEY") or "").strip()

def base_url() -> str:
    return (os.getenv("AI_BASE_URL") or "https://100milionseek.top/v1").rstrip("/")

def model() -> str:
    return os.getenv("AI_MODEL") or "deepseek-v4.1-flash-free"

def available() -> bool:
    return bool(_key())

def chat(messages, max_tokens: int = 220, temperature: float = 0.2) -> str:
    """Return the assistant reply, or "" when no provider is configured."""
    if not available():
        return ""
    payload = json.dumps({
        "model": model(),
        "messages": messages,
        "max_tokens": max_tokens,
        "temperature": temperature,
        "stream": False,
    }).encode()
    req = urllib.request.Request(
        f"{base_url()}/chat/completions",
        data=payload,
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {_key()}",
            # Some providers sit behind a WAF that rejects the default
            # python-urllib user agent with 403.
            "User-Agent": "DevilGuard-AI/1.2 (+https://nexuzy.in)",
            "Accept": "application/json",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=float(os.getenv("AI_TIMEOUT", "20"))) as r:
            body = json.loads(r.read().decode())
        return (body.get("choices") or [{}])[0].get("message", {}).get("content", "") or ""
    except (urllib.error.URLError, urllib.error.HTTPError, TimeoutError, ValueError, KeyError):
        return ""

def risk_note(subject: str, facts: str) -> str:
    """One short, plain-language risk note for a wallet / transaction."""
    return chat([
        {"role": "system", "content": (
            "You are DevilGuard, a blockchain safety analyst for DevilChain (DVC). "
            "Answer in at most 3 short sentences, no markdown, no promises of profit. "
            "If the data is not enough, say so plainly."
        )},
        {"role": "user", "content": f"{subject}\n\nOn-chain facts:\n{facts}\n\nGive a risk note and one concrete precaution."},
    ])

def info() -> dict:
    return {
        "configured": available(),
        "base_url": base_url(),
        "model": model(),
    }
