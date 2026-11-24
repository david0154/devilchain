"""
DevilChain Python SDK
Connect to DevilChain Network from Python / AI backends.

Amounts on the wire are integers in µDVC (1 DVC = 1_000_000 µDVC).

Signed transfers need an Ed25519 key pair. ``sign_transfer`` / ``send_dvc``
build the exact payload the node verifies:

    message   = f"{from}:{to}:{amount}:{gas_fee}:{nonce}:{timestamp}"
    tx_hash   = hex(sha256(message))
    signature = ed25519_sign(private_key, tx_hash)

Signing the raw message instead of its hex hash is rejected by the node.
"""

import hashlib
import time
from typing import Any, Dict, Optional

import requests

DECIMALS = 1_000_000
MIN_GAS_FEE = 10_000


def address_from_public_key(public_key_hex: str) -> str:
    """DevilChain address = 'db1x' + hex(sha256(pubkey))[..32]."""
    raw = bytes.fromhex(public_key_hex)
    return "db1x" + hashlib.sha256(raw).hexdigest()[:32]


def transaction_hash(from_addr: str, to_addr: str, amount: int,
                     gas_fee: int, nonce: int, timestamp: int) -> str:
    """The value a client signs (also returned as tx_hash by /api/send)."""
    message = f"{from_addr}:{to_addr}:{amount}:{gas_fee}:{nonce}:{timestamp}"
    return hashlib.sha256(message.encode()).hexdigest()


def _public_key_of(private_key_hex: str) -> str:
    try:
        from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
        from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
    except ImportError as exc:  # pragma: no cover - optional dependency
        raise ImportError(
            "Ed25519 signing needs the 'cryptography' package: pip install cryptography"
        ) from exc

    key = Ed25519PrivateKey.from_private_bytes(bytes.fromhex(private_key_hex))
    return key.public_key().public_bytes(Encoding.Raw, PublicFormat.Raw).hex()


def _sign(private_key_hex: str, message: str) -> str:
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

    key = Ed25519PrivateKey.from_private_bytes(bytes.fromhex(private_key_hex))
    return key.sign(message.encode()).hex()


class DevilChainSDK:
    def __init__(self, api_base: str = "http://localhost:8545", timeout: float = 15.0):
        self.api_base = api_base.rstrip("/")
        self.timeout = timeout

    # ── transport ──────────────────────────────────────────────────────────
    def _get(self, path: str) -> Dict[str, Any]:
        r = requests.get(f"{self.api_base}{path}", timeout=self.timeout)
        r.raise_for_status()
        return r.json()

    def _post(self, path: str, data: dict) -> Dict[str, Any]:
        r = requests.post(f"{self.api_base}{path}", json=data, timeout=self.timeout)
        r.raise_for_status()
        return r.json()

    # ── reads ──────────────────────────────────────────────────────────────
    def get_status(self) -> Dict[str, Any]:
        return self._get("/api/status")

    def get_latest_block(self) -> Dict[str, Any]:
        return self._get("/api/block/latest")

    def get_block(self, height: int) -> Dict[str, Any]:
        return self._get(f"/api/block/{height}")

    def get_transaction(self, tx_hash: str) -> Dict[str, Any]:
        return self._get(f"/api/tx/{tx_hash}")

    def get_wallet(self, address: str) -> Dict[str, Any]:
        return self._get(f"/api/wallet/{address}")

    def get_validators(self) -> Dict[str, Any]:
        return self._get("/api/validators")

    def get_dao_proposals(self) -> Dict[str, Any]:
        return self._get("/api/dao/proposals")

    def get_coin(self) -> Dict[str, Any]:
        return self._get("/api/coin")

    def faucet(self, address: str) -> Dict[str, Any]:
        """Testnet faucet — 100 DVC, unsigned."""
        return self._post("/api/faucet", {"address": address})

    # ── signed writes ──────────────────────────────────────────────────────
    def sign_transfer(self, private_key_hex: str, to_addr: str, amount: int,
                      gas_fee: Optional[int] = None, nonce: Optional[int] = None,
                      timestamp: Optional[int] = None, tx_type: str = "Transfer",
                      data: Optional[str] = None) -> Dict[str, Any]:
        """Build a ready-to-post /api/send body. `amount` is in µDVC."""
        public_key = _public_key_of(private_key_hex)
        from_addr = address_from_public_key(public_key)
        if gas_fee is None:
            gas_fee = max(amount * 30 // 10_000, MIN_GAS_FEE)  # Transfer = 0.30%
        if nonce is None:
            nonce = int(self.get_wallet(from_addr)["data"]["nonce"])
        if timestamp is None:
            timestamp = int(time.time())

        tx_hash = transaction_hash(from_addr, to_addr, amount, gas_fee, nonce, timestamp)
        return {
            "from": from_addr,
            "to": to_addr,
            "amount": int(amount),
            "gas_fee": int(gas_fee),
            "nonce": int(nonce),
            "timestamp": int(timestamp),
            "tx_type": tx_type,
            "data": data,
            "public_key": public_key,
            "signature": _sign(private_key_hex, tx_hash),
        }

    def send_transaction(self, tx: Dict[str, Any]) -> Dict[str, Any]:
        """POST an already-signed transaction (see sign_transfer)."""
        return self._post("/api/send", tx)

    def send_dvc(self, private_key_hex: str, to_addr: str, amount_dvc: float,
                 gas_fee: Optional[int] = None, nonce: Optional[int] = None) -> Dict[str, Any]:
        """Convenience: send `amount_dvc` (DVC, float ok) and return the API reply."""
        tx = self.sign_transfer(
            private_key_hex, to_addr, int(round(amount_dvc * DECIMALS)),
            gas_fee=gas_fee, nonce=nonce,
        )
        return self.send_transaction(tx)

    def stake(self, private_key_hex: str, amount: int) -> Dict[str, Any]:
        """Stake µDVC. Minimum 100 DVC = 100_000_000 µDVC."""
        public_key = _public_key_of(private_key_hex)
        address = address_from_public_key(public_key)
        signature = _sign(private_key_hex, f"stake:{address}:{int(amount)}")
        return self._post("/api/stake", {
            "address": address, "amount": int(amount),
            "public_key": public_key, "signature": signature,
        })

    def unstake(self, private_key_hex: str, amount: int) -> Dict[str, Any]:
        public_key = _public_key_of(private_key_hex)
        address = address_from_public_key(public_key)
        signature = _sign(private_key_hex, f"unstake:{address}:{int(amount)}")
        return self._post("/api/unstake", {
            "address": address, "amount": int(amount),
            "public_key": public_key, "signature": signature,
        })

    def vote(self, private_key_hex: str, proposal_id: int, approve: bool) -> Dict[str, Any]:
        public_key = _public_key_of(private_key_hex)
        address = address_from_public_key(public_key)
        vote = "true" if approve else "false"
        signature = _sign(private_key_hex, f"vote:{proposal_id}:{vote}")
        return self._post("/api/vote", {
            "address": address, "proposal_id": int(proposal_id),
            "vote": approve, "public_key": public_key, "signature": signature,
        })


if __name__ == "__main__":
    sdk = DevilChainSDK()
    status = sdk.get_status()
    print(status["data"] if status.get("ok") else status)
