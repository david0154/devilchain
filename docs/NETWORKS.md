# Networks, wallets and RPC

DevilChain runs a testnet and a mainnet from the same code. Both are **not EVM**
chains: keys are Ed25519 and transfers are signed in DevilWallet. A read-only
JSON-RPC facade lets MetaMask and Trust Wallet *add* the network and read it.

| | Testnet | Mainnet |
|---|---|---|
| Chain id (text) | `devl-testnet-1` | `devl-mainnet-1` |
| Chain id (numeric) | `18545` (`0x4871`) | `18546` (`0x4872`) |
| REST | `http://localhost:8545` | `http://localhost:9545` |
| JSON-RPC | `POST http://localhost:8545/` | `POST http://localhost:9545/` |
| GraphQL | `http://localhost:8546/graphql` | `http://localhost:9546/graphql` |
| Symbol / decimals | DVC / 6 | DVC / 6 |
| Explorer | `http://localhost:3000` | point it at `:9545` |
| Faucet | on, 6 h per address | **off** |
| Data volume | `chain_data` | `devilchain_mainnet_data` |

`CHAIN_NUMERIC_ID` overrides the numeric id (decimal or `0x` hex). Set
`PUBLIC_REST_URL`, `PUBLIC_GRAPHQL_URL` and `PUBLIC_EXPLORER_URL` before serving
publicly so `/api/network` advertises real hosts.

## Add to MetaMask

Networks → **Add network** → **Add a network manually**:

| Field | Value (testnet) |
|---|---|
| Network name | DevilChain Testnet |
| New RPC URL | `http://localhost:8545/` |
| Chain ID | `18545` |
| Currency symbol | DVC |
| Block explorer URL | `http://localhost:3000` (optional) |

MetaMask will show the chain id, block height and balances. Sending DVC from
MetaMask is not supported — it will report that the method is unavailable.
Receive address format is `db1x…`; send with DevilWallet.

## Add to Trust Wallet

Settings → **Manage networks** → **Add custom network**, then use the same
name, RPC URL, chain id, symbol (DVC) and 6 decimals.

## JSON-RPC facade (read-only)

`POST /` accepts JSON-RPC 2.0 (single or batch):

| Method | Result |
|---|---|
| `eth_chainId` | `"0x4871"` (testnet), `"0x4872"` (mainnet) |
| `net_version` | `"18545"` / `"18546"` |
| `eth_blockNumber` | latest height, hex |
| `eth_getBalance` | balance of a `db1x…` address, hex µDVC |
| `eth_getTransactionByHash` | amount, fee, nonce, from/to |
| `eth_gasPrice` | minimum gas fee (µDVC), hex |
| `eth_syncing`, `net_listening`, `web3_clientVersion` | node state |

Anything else returns `-32601` with a message pointing at `/api/chain/params`.
Wallets that insist on `eth_sendRawTransaction` cannot use DevilChain — this is
by design, not a bug.

## Machine-readable config

```bash
curl -s http://localhost:8545/api/network   | jq
curl -s http://localhost:8545/api/chain/params | jq
curl -s -X POST http://localhost:8545/ -H 'Content-Type: application/json' \
     -d '{"jsonrpc":"2.0","id":1,"method":"eth_chainId"}'
```

`/api/network` is the single source for "add this chain" UIs and is also
rendered in DevilWallet under **Network**.

## Validators, listings and holders

| Endpoint | Purpose |
|---|---|
| `GET /api/validators` | all validators: stake, reputation, blocks, earned, voting power |
| `GET /api/validators/{address}` | one validator |
| `GET /api/holders?limit=25` | richest accounts + total staked |
| `GET /api/tokens` | listed coins/tokens (exchange registry) |
| `POST /api/stake` / `POST /api/unstake` | bond / unbond (100-block unbonding) |
| `POST /api/admin/token` | list a coin (admin key, optional TOTP) |

Minimum stake is 100 DVC. Every gas fee splits 55 % validator, 18 % dev,
10 % burn, 10 % liquidity, 7 % marketing.

## GraphQL

`http://localhost:8546/graphql` (GraphiQL in a browser):

```graphql
{
  status { chainId networkMode height totalTxs circulatingDvc minStake minGasFee }
  blocks(limit: 3) { height blockHash txCount aiScore timestamp }
  transactions(limit: 5) { txHash from to amount gasFee timestamp }
  holders(limit: 10) { rank address balanceDvc }
  wallet(address: "db1x…") { balanceDvc nonce txCount }
  coin { symbol decimals minGasFee }
}
```
