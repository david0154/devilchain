"""
DevilChain Wallet Generator + Transaction Test
Generates real Ed25519 keypairs, db1x... addresses, and tests full TX flow:
  generate wallets -> fund from genesis -> send -> stake -> check balance
"""

import os
import time
import hashlib
import base64
import json
import requests
import secrets
from colorama import Fore, Style, init

init(autoreset=True)

NODE = os.getenv("NODE_API", "http://localhost:8545")


# ============================================================
# WALLET GENERATOR  (Ed25519 + db1x address format)
# ============================================================

def generate_keypair():
    """
    Generate Ed25519 keypair.
    Returns: { private_key, public_key, address, mnemonic_hint }
    Uses: cryptography lib if available, else fallback stub
    """
    try:
        from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
        from cryptography.hazmat.primitives.serialization import (
            Encoding, PublicFormat, PrivateFormat, NoEncryption
        )
        private_key = Ed25519PrivateKey.generate()
        pub_bytes   = private_key.public_key().public_bytes(Encoding.Raw, PublicFormat.Raw)
        priv_bytes  = private_key.private_bytes(Encoding.Raw, PrivateFormat.Raw, NoEncryption())
    except ImportError:
        # Fallback: random 32-byte stub
        priv_bytes = secrets.token_bytes(32)
        import hmac
        pub_bytes = hmac.new(priv_bytes, b"devil", hashlib.sha256).digest()

    # Address = "db1x" + first 32 hex chars of SHA256(pubkey)
    addr_hash   = hashlib.sha256(pub_bytes).hexdigest()[:32]
    address     = f"db1x{addr_hash}"
    public_key  = pub_bytes.hex()
    private_key_hex = priv_bytes.hex()

    # Mnemonic hint (not real BIP39 - just for testnet display)
    words = [
        "devil", "chain", "network", "stake", "block", "hash",
        "token", "node", "crypto", "web3", "dao", "vault"
    ]
    mnemonic = " ".join(secrets.choice(words) for _ in range(12))

    return {
        "address":     address,
        "public_key":  public_key,
        "private_key": private_key_hex,
        "mnemonic":    mnemonic,
    }


def sign_payload(private_key_hex: str, message: str) -> str:
    """Ed25519 signature (hex) over `message`."""
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
    priv = Ed25519PrivateKey.from_private_bytes(bytes.fromhex(private_key_hex))
    return priv.sign(message.encode()).hex()


def tx_hash(from_addr: str, to_addr: str, amount: int, gas_fee: int,
            nonce: int, timestamp: int) -> str:
    """The node verifies the signature over this hex SHA-256 hash."""
    message = f"{from_addr}:{to_addr}:{amount}:{gas_fee}:{nonce}:{timestamp}"
    return hashlib.sha256(message.encode()).hexdigest()


def data_of(response):
    """Every REST reply is {ok, data, error} — unwrap `data`."""
    body = response.json()
    assert body.get("ok") is True, f"API error: {body.get('error')}"
    return body["data"]


def ok(msg):   print(f"{Fore.GREEN}  ✅  {msg}")
def info(msg): print(f"{Fore.CYAN}  ℹ️   {msg}")
def warn(msg): print(f"{Fore.YELLOW}  ⚠️   {msg}")
def fail(msg): print(f"{Fore.RED}  ❌  {msg}")
def section(name): print(f"\n{Fore.CYAN}{Style.BRIGHT}{'='*55}\n  {name}\n{'='*55}")


# ============================================================
# TEST CLASS
# ============================================================

class TestWalletAndTransactions:
    """
    Full wallet + transaction lifecycle test:
    1. Generate wallets (Alice, Bob, Miner)
    2. Fund Alice from genesis faucet
    3. Alice → Bob transfer (with gas fee)
    4. Alice stakes DVC
    5. Alice unstakes DVC
    6. DAO vote
    7. Check all balances
    """

    # Shared wallets across all tests in this class
    _alice  = None
    _bob    = None
    _miner  = None
    _tx_hash = None

    @classmethod
    def setup_class(cls):
        """Generate fresh wallets before tests run"""
        section("GENERATING TEST WALLETS")
        cls._alice = generate_keypair()
        cls._bob   = generate_keypair()
        cls._miner = generate_keypair()

        print()
        for name, w in [("Alice", cls._alice), ("Bob", cls._bob), ("Miner", cls._miner)]:
            print(f"  {Fore.YELLOW}[{name}]{Fore.RESET}")
            print(f"    Address    : {Fore.GREEN}{w['address']}{Fore.RESET}")
            print(f"    Public Key : {w['public_key'][:32]}...")
            print(f"    Mnemonic   : {Fore.CYAN}{w['mnemonic']}{Fore.RESET}")
            print()

    def test_01_wallet_address_format(self):
        """Generated addresses follow db1x... format"""
        for w in [self._alice, self._bob, self._miner]:
            assert w["address"].startswith("db1x"), f"Bad address format: {w['address']}"
            assert len(w["address"]) == 36, f"Bad address length: {len(w['address'])}"
        ok(f"Alice  : {self._alice['address']}")
        ok(f"Bob    : {self._bob['address']}")
        ok(f"Miner  : {self._miner['address']}")

    def test_02_wallet_uniqueness(self):
        """Each generated address is unique"""
        addresses = [self._alice["address"], self._bob["address"], self._miner["address"]]
        assert len(set(addresses)) == 3
        ok("All 3 wallet addresses are unique")

    def test_03_faucet_fund_alice(self):
        """Fund Alice from genesis faucet (testnet only)"""
        # The testnet faucet is unsigned and always credits 100 DVC
        r = requests.post(f"{NODE}/api/faucet", json={
            "address": self._alice["address"],
        }, timeout=10)
        data = data_of(r)
        assert data["amount"] == 100_000_000, data
        ok(f"Faucet funded Alice: {data['amount']} µDVC (100 DVC)")

        # Per-address cooldown: a second call for Alice must be refused.
        again = requests.post(f"{NODE}/api/faucet", json={
            "address": self._alice["address"],
        }, timeout=10).json()
        assert again.get("ok") is False, "faucet cooldown not enforced"
        ok("Faucet cooldown enforced")

        # Fund Bob too, so he can bond the 100 DVC minimum later.
        rb = requests.post(f"{NODE}/api/faucet", json={
            "address": self._bob["address"],
        }, timeout=10)
        db = data_of(rb)
        assert db["amount"] == 100_000_000, db
        ok(f"Faucet funded Bob: {db['amount']} µDVC (100 DVC)")

    def test_04_check_alice_balance(self):
        """Check Alice's wallet balance"""
        r = requests.get(f"{NODE}/api/wallet/{self._alice['address']}", timeout=10)
        assert r.status_code in [200, 404]
        if r.status_code == 200:
            data = data_of(r)
            assert data["balance"] >= 100_000_000
            ok(f"Alice balance: {data['balance']} µDVC ({data['balance_dvc']} DVC)")
        else:
            warn("Wallet not found yet (node may still be seeding)")

    def test_05_alice_sends_to_bob(self):
        """Alice sends 50 DVC to Bob with gas fee"""
        nonce  = data_of(requests.get(
            f"{NODE}/api/wallet/{self._alice['address']}", timeout=10))["nonce"]
        amount, fee = 50_000_000, 150_000        # 50 DVC + 0.15 DVC gas (0.3%)
        ts = int(time.time())
        digest = tx_hash(self._alice["address"], self._bob["address"],
                         amount, fee, nonce, ts)

        payload = {
            "from": self._alice["address"], "to": self._bob["address"],
            "amount": amount, "gas_fee": fee, "nonce": nonce, "timestamp": ts,
            "public_key": self._alice["public_key"],
            "signature": sign_payload(self._alice["private_key"], digest),
        }
        resp = requests.post(f"{NODE}/api/send", json=payload, timeout=10).json()
        assert resp.get("ok") is True, resp.get("error")
        self.__class__._tx_hash = resp["data"]["tx_hash"]
        assert self._tx_hash == digest
        ok(f"TX accepted: hash={self._tx_hash}")

    def test_06_verify_transaction(self):
        """Look up the sent transaction by hash"""
        if not self._tx_hash:
            warn("No tx_hash from previous test — skipping lookup")
            return
        # wait up to ~15 s for the miner to include it in a block
        for _ in range(15):
            r = requests.get(f"{NODE}/api/tx/{self._tx_hash}", timeout=10)
            if r.status_code == 200:
                break
            time.sleep(1)
        assert r.status_code == 200, "TX not mined within 15s"
        tx = data_of(r)
        assert tx["from"] == self._alice["address"]
        assert tx["to"]   == self._bob["address"]
        assert tx["amount"] == 50_000_000
        ok(f"TX mined: {tx['from']} → {tx['to']} | {tx['amount']} µDVC")

    def test_07_bob_balance_increased(self):
        """Bob's balance should reflect received DVC"""
        r = requests.get(f"{NODE}/api/wallet/{self._bob['address']}", timeout=10)
        assert r.status_code in [200, 404]
        if r.status_code == 200:
            bal = data_of(r)["balance"]
            assert bal >= 50_000_000, bal
            ok(f"Bob balance: {bal} µDVC (50 DVC received)")
        else:
            warn("Bob wallet not indexed yet")

    def test_08_alice_stakes_dvc(self):
        """Staking bonds spendable DVC: Bob can bond 100, Alice can no longer."""
        amount = 100_000_000                     # 100 DVC (minimum stake)

        # Alice spent 50 DVC + fee, so her balance cannot cover the bond.
        sig = sign_payload(self._alice["private_key"],
                           f"stake:{self._alice['address']}:{amount}")
        resp = requests.post(f"{NODE}/api/stake", timeout=10, json={
            "address": self._alice["address"], "amount": amount,
            "public_key": self._alice["public_key"], "signature": sig,
        }).json()
        assert resp.get("ok") is False, "stake without balance must be rejected"
        ok("Unfunded stake rejected")

        before = data_of(requests.get(f"{NODE}/api/wallet/{self._bob['address']}",
                                      timeout=10))["balance"]
        sig = sign_payload(self._bob["private_key"],
                           f"stake:{self._bob['address']}:{amount}")
        resp = requests.post(f"{NODE}/api/stake", timeout=10, json={
            "address": self._bob["address"], "amount": amount,
            "public_key": self._bob["public_key"], "signature": sig,
        }).json()
        assert resp.get("ok") is True, resp.get("error")
        assert resp["data"]["staked"] == amount
        assert resp["data"]["total_stake"] == amount

        after = data_of(requests.get(f"{NODE}/api/wallet/{self._bob['address']}",
                                     timeout=10))["balance"]
        assert after == before - amount, f"bond must debit balance ({before} -> {after})"
        ok(f"Bonded {amount} µDVC; balance {before} → {after}")

    def test_09_alice_unstakes_dvc(self):
        """Unstaking queues an unbonding payout instead of paying instantly."""
        amount = 50_000_000
        before = data_of(requests.get(f"{NODE}/api/wallet/{self._bob['address']}",
                                      timeout=10))["balance"]
        sig = sign_payload(self._bob["private_key"],
                           f"unstake:{self._bob['address']}:{amount}")
        resp = requests.post(f"{NODE}/api/unstake", timeout=10, json={
            "address": self._bob["address"], "amount": amount,
            "public_key": self._bob["public_key"], "signature": sig,
        }).json()
        assert resp.get("ok") is True, resp.get("error")
        assert resp["data"]["remaining_stake"] == 50_000_000
        assert resp["data"]["unbonding_blocks"] >= 1
        assert "unbonding_until_block" in resp["data"]

        after = data_of(requests.get(f"{NODE}/api/wallet/{self._bob['address']}",
                                     timeout=10))["balance"]
        assert after == before, "unbonding funds must not be spendable yet"
        ok(f"Unstake queued until block {resp['data']['unbonding_until_block']}")

    def test_10_dao_vote(self):
        """Alice votes on DAO proposal"""
        # The node signs/verifies "vote:{id}:{true|false}" (lowercase Rust bool)
        sig = sign_payload(self._alice["private_key"], "vote:1:true")
        payload = {
            "address": self._alice["address"], "proposal_id": 1, "vote": True,
            "public_key": self._alice["public_key"], "signature": sig,
        }
        r = requests.post(f"{NODE}/api/vote", json=payload, timeout=10)
        body = r.json()
        # no proposals exist on a fresh chain → 400 "Proposal not found" is fine
        assert r.status_code == 200 or "ot found" in str(body.get("error")), body
        ok(f"DAO vote handled: HTTP {r.status_code} {body.get('error') or ''}")

    def test_11_miner_wallet_rewards(self):
        """Miner wallet tracks mining rewards"""
        r = requests.get(f"{NODE}/api/wallet/{self._miner['address']}", timeout=10)
        assert r.status_code in [200, 404]
        ok(f"Miner wallet: {r.status_code}")

    def test_12_ai_scan_generated_tx(self):
        """AI scans a transaction from generated wallets"""
        AI = os.getenv("AI_API", "http://localhost:8547")
        r = requests.post(f"{AI}/scan/tx", json={
            "from_addr": self._alice["address"],
            "to_addr":   self._bob["address"],
            "amount":    50.0,
            "gas_fee":   0.01
        }, timeout=10)
        assert r.status_code == 200
        data = r.json()
        ok(f"AI scan of real wallet TX: score={data['ai_score']} verdict={data['verdict']}")
        assert data["verdict"] == "SAFE"  # Real wallets should be safe

    def test_13_print_wallet_summary(self):
        """Print final wallet summary"""
        section("WALLET TEST SUMMARY")
        for name, w in [("Alice", self._alice), ("Bob", self._bob), ("Miner", self._miner)]:
            r = requests.get(f"{NODE}/api/wallet/{w['address']}", timeout=5)
            bal = r.json()["data"]["balance"] if r.status_code == 200 else "N/A"
            print(f"  {Fore.YELLOW}{name:<8}{Fore.RESET} {w['address']}  balance={Fore.GREEN}{bal} DVC{Fore.RESET}")
        ok("Wallet lifecycle test complete")
