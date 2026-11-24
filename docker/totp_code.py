#!/usr/bin/env python3
"""
Print the current 6-digit admin 2FA code for the secret in docker/.env.

Handy when you cannot reach the phone, or to check that the node and your
authenticator agree. Uses RFC 6238 (SHA-1, 30 s, 6 digits) — the same as the
node and Google Authenticator.

    python docker/totp_code.py
    python docker/totp_code.py Q4QG6YSCC4GDXZ24S7NCITFUVKBYEP2M
"""
import base64
import hashlib
import hmac
import os
import struct
import sys
import time

def secret_from_env_file(path: str) -> str | None:
    if not os.path.exists(path):
        return None
    for line in open(path, encoding="utf-8"):
        line = line.strip()
        if line.startswith("ADMIN_TOTP_SECRET="):
            return line.split("=", 1)[1].strip()
    return None

def code_for(secret: str, at: float | None = None) -> str:
    key = base64.b32decode(secret.strip().replace(" ", "").upper())
    step = int((at or time.time()) // 30)
    digest = hmac.new(key, struct.pack(">Q", step), hashlib.sha1).digest()
    offset = digest[19] & 0x0F
    value = (
        (digest[offset] & 0x7F) << 24
        | digest[offset + 1] << 16
        | digest[offset + 2] << 8
        | digest[offset + 3]
    ) % 1_000_000
    return f"{value:06d}"

if __name__ == "__main__":
    here = os.path.dirname(os.path.abspath(__file__))
    secret = sys.argv[1] if len(sys.argv) > 1 else secret_from_env_file(os.path.join(here, ".env"))
    if not secret:
        sys.exit("No secret: pass one as an argument or set ADMIN_TOTP_SECRET in docker/.env")
    print(code_for(secret))
    print(f"valid for {30 - int(time.time()) % 30}s", file=sys.stderr)
