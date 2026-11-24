# DevilChain Protocol & Economics

This document describes the consensus, staking, fee and treasury rules implemented
in `core/` (Rust, `devilchain-node`). Everything here is enforced by the node —
the wallet and explorer only display it.

## 1. Networks: testnet vs mainnet

The chain runs in one of two modes, set with `NETWORK_MODE`:

| Rule | `testnet` (default) | `mainnet` |
|---|---|---|
| `POST /api/faucet` | 100 DVC, **6 h cooldown per address** | **disabled** (returns an error) |
| Mining without stake | allowed (open mining, warning logged) | not allowed — miner must be a registered validator |
| Token listings | admin key still required | admin key required |
| Chain id in `/api/status` | `devl-testnet-1` | `devl-mainnet-1` |

The faucet cooldown exists because an unlimited faucet makes the economics
meaningless: on testnet you can still experiment freely, but not farm balances.
On mainnet DVC must come from mining rewards, staking rewards, or a transfer.

```
NETWORK_MODE=mainnet        # production
NETWORK_MODE=testnet        # local / staging (default)
```

## 2. Proof of Stake

Validators bond DVC and are selected to produce blocks in proportion to
`stake × reputation` (integer arithmetic only, no floats).

### Rules

| Parameter | Value | Env var |
|---|---|---|
| Minimum stake | 100 DVC | compile-time (`ValidatorRegistry::MIN_STAKE`) |
| Unbonding period | 100 blocks | `UNBONDING_BLOCKS` |
| Reputation | 0–100, starts at 50 | — |
| Slash (double-sign / downtime) | up to 100 % of bond, −10 reputation | `ValidatorRegistry::slash` |

### Stake

`POST /api/stake` with `{address, amount, public_key, signature}` where the
signature covers `stake:{address}:{amount}`.

* The amount is **debited from the spendable balance** and bonded (it is not
  burned, and it is not spendable while bonded).
* Bonded stake adds to an existing bond; the validator becomes active once the
  total reaches 100 DVC.
* Rewards accrue to the validator's spendable balance on every block it
  produces (see §3).

### Unstake

`POST /api/unstake` with `{address, amount, public_key, signature}` over
`unstake:{address}:{amount}`.

* Stake is reduced immediately; falling below 100 DVC deactivates the validator.
* The withdrawn amount enters an **unbonding queue** and is paid back to the
  spendable balance only when the chain reaches
  `height + UNBONDING_BLOCKS` (100 blocks). The queue is persisted with the
  chain state and processed inside `add_block`, so it survives restarts.
* The response reports `remaining_stake` and `unbonding_until_block`.

## 3. Who earns what

Every block's gas fees are split, and the block subsidy is added on top:

| Recipient | Share of gas fees | Source |
|---|---|---|
| Validator (block producer) | **55 %** | `FEE_MINER_PCT` |
| Developer fund | 18 % | `FEE_DEV_PCT` |
| Burn | 10 % | `FEE_BURN_PCT` |
| Liquidity vault | 10 % | `FEE_LIQUIDITY_PCT` |
| Marketing fund | 7 % | `FEE_MARKETING_PCT` |

* The block subsidy (`block_reward_at(height)`) goes 100 % to the producing
  validator, subject to the supply cap.
* `/api/validators/{address}` returns `earned` / `earned_dvc` — lifetime
  `subsidy + 55 % of fees` for that validator.
* `/api/treasury` returns the live balances of every fund plus the split, so
  operators can audit where fees go.

Burn behaviour: the burn share is destroyed while the supply policy allows it;
once burning stops, the leftover is split between the developer fund and the
liquidity vault.

## 4. Developer / treasury control

Protocol funds live at fixed genesis addresses:

| Fund | Address |
|---|---|
| Developer fund | `db1xdev_nexuzy_lab_david0154_00000000` |
| Marketing fund | `db1xmarketing_fund_devilchain_000000` |
| Liquidity vault | `db1xliquidity_lock_vault_dao_00000000` |
| DAO treasury | `db1xdao_treasury` |
| Mining pool | `db1xmining_pool_devilchain_000000000` |

Spending them requires the **admin key**, configured on the node:

```
DEV_ADMIN_PUBKEY=<64 hex chars>   # Ed25519 public key
```

* With no key configured the admin API is **disabled** (it fails closed).
* `GET /api/treasury` shows the configured key (public), the balances, and the
  fee split.
* `POST /api/admin/withdraw` with
  `{fund, to, amount, timestamp, public_key, signature}` where the signature
  covers `admin:withdraw:{fund}:{to}:{amount}:{timestamp}`.
  `fund` is `dev`, `marketing`, `liquidity` or `dao`.
  This is how server/hosting costs are paid from the developer fund, and how
  marketing or liquidity budgets are moved to exchange/swap addresses.
* `POST /api/admin/token` with
  `{symbol, name, decimals, chain, contract, timestamp, public_key, signature}`
  over `admin:token:{SYMBOL}:{timestamp}` — registers a coin/token for listing.
* `GET /api/tokens` is public: exchanges, wallets and swap pages read it.

### Using it from the wallet

1. `DEV_ADMIN_PUBKEY` must equal your wallet's public key (shown in
   `http://localhost:3003` after unlocking).
2. Open `http://localhost:3003/admin`, unlock the vault, then move funds or list
   tokens. All signatures are produced locally in the browser.

> The admin API is a treasury control, not a mint: it can only move funds that
> already belong to a protocol fund. It cannot change balances arbitrarily.

## 5. Wallet-authenticated social & chat

DevilSocial and DevilChat no longer trust a typed-in address. Login is an
Ed25519 signature challenge:

1. The app sends you to `http://localhost:3003/login?app=social|chat`.
2. The wallet signs `login:{address}:{timestamp}` (5-minute validity).
3. The app verifies the signature, derives `db1x…` from the public key, and
   issues an HMAC-signed, HttpOnly session cookie (12 h).
4. Posts/messages take their author from the session — a client cannot post as
   another address. `POST` without a session returns `401`.

Set `SESSION_SECRET` (32+ random chars) on both apps for anything beyond local
testing.

## 6. Known limitations

* **Bridge**: `devilbridge` records and quotes cross-chain transfers but is not
  connected to real Ethereum/BSC/Polygon/Solana nodes, so it cannot custody or
  release real assets. Treat it as an API stub.
* **No on-chain order book / DEX**: the token registry publishes listings for
  exchanges and swap front-ends, but matching and settlement are out of scope.
* **Slashing** is implemented in the registry but no automated double-sign
  detector is wired yet — it is a manual/DAO action for now.
* Chat messages are stored in plaintext records; the session proves *who* sent
  them, not end-to-end secrecy.

## 7. Admin authentication — there is no admin password

DevilChain does not ship an admin username/password. Admin authority is a key:

* The node accepts an admin action only if the request is signed by the private
  key whose public key equals `DEV_ADMIN_PUBKEY`.
* The **wallet password** you type on `/admin` only decrypts your seed locally
  (PBKDF2 + AES-GCM). It is never sent to the node and cannot grant admin
  rights on its own.
* Every admin call is verified twice: the Ed25519 signature over the exact
  payload, and (optionally) a TOTP code.

### Turning 2FA on (one-time, no .env editing)

1. Open `http://localhost:3003/admin`, unlock the admin wallet.
2. **Two-factor authentication** → **Set up 2FA** → scan the QR with Google
   Authenticator / Authy / Microsoft Authenticator.
3. Enter one code and press **Enable 2FA on the node**.

The node verifies the code against the secret and writes it to
`/data/chain/admin_totp_secret` inside the `chain_data` volume (mode 0600). From
then on:

* the page asks only for the 6-digit code — the secret is never displayed again;
* the setting survives container restarts and recreations (it lives in the
  volume, not in the container or the repo);
* **Disable 2FA** requires a valid code, and rotates the secret by disabling and
  enrolling again;
* `GET /api/admin/2fa` reports `{enabled, source}` where `source` is `node`
  (volume), `env` (legacy `ADMIN_TOTP_SECRET`) or `none`.

`ADMIN_TOTP_SECRET` is still honoured as a fallback for automation, but it is
not needed and should stay unset for normal use.

### Changing the wallet password

DevilWallet → **Overview** → *Wallet profile* → **Change wallet password**
re-encrypts the seed with a new password. The address, key and funds are
unchanged; only the local vault is rewritten.
