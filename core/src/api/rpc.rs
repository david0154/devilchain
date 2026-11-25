//! Landing page, add-to-wallet config and a read-only JSON-RPC facade.
//!
//! DevilChain is not an EVM chain. This facade exists so MetaMask / Trust
//! Wallet can *add* the network, read the chain id, balances and transactions.
//! Transactions are still signed in DevilWallet (Ed25519), not by an EVM key.

use axum::{extract::State, http::{HeaderMap, StatusCode}, Json};
use serde_json::json;

use super::{ApiResponse, AppState};
use crate::tokenomics::MIN_GAS_FEE;

fn is_mainnet() -> bool {
    std::env::var("NETWORK_MODE")
        .map(|v| v.trim().eq_ignore_ascii_case("mainnet"))
        .unwrap_or(false)
}

fn mode_str() -> String {
    if is_mainnet() { "mainnet".to_string() } else { "testnet".to_string() }
}

fn chain_id_str() -> &'static str {
    if is_mainnet() { "devl-mainnet-1" } else { "devl-testnet-1" }
}

/// Numeric id EVM wallets need when adding a custom network.
/// Override with `CHAIN_NUMERIC_ID` (decimal or 0x-hex).
pub fn numeric_chain_id() -> u64 {
    if let Ok(v) = std::env::var("CHAIN_NUMERIC_ID") {
        let v = v.trim().to_string();
        if let Ok(id) = v.parse::<u64>() { return id; }
        if let Some(hex) = v.strip_prefix("0x") {
            if let Ok(id) = u64::from_str_radix(hex, 16) { return id; }
        }
    }
    if is_mainnet() { 18546 } else { 18545 }
}

pub fn node_port() -> u16 {
    std::env::var("NODE_PORT")
        .ok().and_then(|v| v.parse().ok()).unwrap_or(8545)
}

/// The host this node was reached on, derived from the request itself.
/// Empty when the request came in on loopback (a local node has no public IP).
pub fn request_host(headers: &HeaderMap) -> String {
    let host = headers.get("x-forwarded-host").or_else(|| headers.get("host"))
        .and_then(|v| v.to_str().ok()).unwrap_or("").trim();
    let name = host.split(':').next().unwrap_or("").trim();
    if name.is_empty() || name == "localhost" || name == "127.0.0.1" || name == "0.0.0.0" {
        return String::new();
    }
    host.to_string()
}

/// Resolve a public service URL: an explicit `PUBLIC_*_URL` wins, otherwise the
/// address is auto-detected from the request (server IP / domain + port), so a
/// VPS deployment never advertises localhost.
pub fn service_url(headers: &HeaderMap, env_key: &str, port: u16, path: &str) -> String {
    if let Ok(v) = std::env::var(env_key) {
        if !v.trim().is_empty() { return v; }
    }
    let host = request_host(headers);
    let (scheme, name) = if host.is_empty() {
        ("http".to_string(), "localhost".to_string())
    } else {
        let scheme = headers.get("x-forwarded-proto")
            .and_then(|v| v.to_str().ok())
            .map(|s| s.trim().to_string())
            .filter(|s| s == "http" || s == "https")
            .unwrap_or_else(|| "http".to_string());
        let name = host.split(':').next().unwrap_or("localhost").to_string();
        (scheme, name)
    };
    format!("{}://{}:{}{}", scheme, name, port, path)
}

/// Everything a wallet needs to add DevilChain as a custom network.
pub async fn network_info(headers: HeaderMap) -> (StatusCode, Json<ApiResponse<serde_json::Value>>) {
    let rest = service_url(&headers, "PUBLIC_REST_URL", node_port(), "");
    ApiResponse::ok(json!({
        "chain_id":             chain_id_str(),
        "numeric_chain_id":     numeric_chain_id(),
        "numeric_chain_id_hex": format!("0x{:x}", numeric_chain_id()),
        "network_mode":         mode_str(),
        "chain_name":           "DevilChain",
        "symbol":               "DVC",
        "decimals":             6,
        "rpc_urls":             [rest.clone()],
        "json_rpc":             format!("{}/", rest),
        "rest_api":             rest,
        "graphql":              service_url(&headers, "PUBLIC_GRAPHQL_URL", 8546, "/graphql"),
        "explorer":             service_url(&headers, "PUBLIC_EXPLORER_URL", 3000, ""),
        "faucet":               !is_mainnet(),
        "evm_compatible":       false,
        "rpc_methods": [
            "eth_chainId", "net_version", "eth_blockNumber", "eth_getBalance",
            "eth_getTransactionByHash", "eth_gasPrice", "eth_syncing",
            "web3_clientVersion", "net_listening"
        ],
        "note": "Read-only JSON-RPC facade: wallets can add the network and read it, but transactions are signed by DevilWallet (Ed25519), not by an EVM signer."
    }))
}

const LANDING: &str = r#"<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>DevilChain Node</title>
<style>
:root{--red:#CC0000;--bg:#0D0D0D;--card:#151515;--line:#2a0000}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:#fff;font-family:ui-sans-serif,system-ui,'Segoe UI',Arial,sans-serif}
.wrap{max-width:900px;margin:0 auto;padding:32px 20px}
h1{color:var(--red);margin:0 0 4px;font-size:26px}
.sub{color:#888;font-size:13px;margin-bottom:20px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin-bottom:22px}
.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:14px}
.k{color:#888;font-size:11px;text-transform:uppercase;letter-spacing:.08em}
.v{font-size:20px;font-weight:700;margin-top:4px}
.v.g{color:#34d399}.v.b{color:#60a5fa}.v.y{color:#f59e0b}
table{width:100%;border-collapse:collapse;font-size:13px}
td{padding:7px 4px;border-bottom:1px solid #1a0000;vertical-align:top}
td:first-child{color:#888;width:40%}
code{background:#000;padding:2px 6px;border-radius:6px;font-size:12px;color:#ffb3b3}
a{color:var(--red)}
.badge{display:inline-block;background:#2a0000;color:#ff8080;border-radius:999px;padding:3px 10px;font-size:11px;margin-left:8px}
footer{margin-top:26px;color:#666;font-size:11px;text-align:center;line-height:1.8}
</style></head><body><div class="wrap">
<h1>DevilChain Node</h1>
<div class="sub">__MODE__ network &middot; chain id <code>__CHAIN__</code><span class="badge">__MODE__</span></div>
<div class="grid">
  <div class="card"><div class="k">Block height</div><div class="v b">__HEIGHT__</div></div>
  <div class="card"><div class="k">Transactions</div><div class="v">__TXS__</div></div>
  <div class="card"><div class="k">Validators</div><div class="v g">__VALS__</div></div>
  <div class="card"><div class="k">Accounts</div><div class="v y">__ACCTS__</div></div>
  <div class="card"><div class="k">Numeric chain id</div><div class="v">__NUMID__</div></div>
</div>
<div class="card">
<table>
<tr><td>REST status</td><td><a href="/api/status">/api/status</a></td></tr>
<tr><td>Chain params (wallets / exchanges)</td><td><a href="/api/chain/params">/api/chain/params</a></td></tr>
<tr><td>Add-to-wallet config</td><td><a href="/api/network">/api/network</a></td></tr>
<tr><td>Top holders</td><td><a href="/api/holders">/api/holders</a></td></tr>
<tr><td>Validators</td><td><a href="/api/validators">/api/validators</a></td></tr>
<tr><td>Tokens / listings</td><td><a href="/api/tokens">/api/tokens</a></td></tr>
<tr><td>Transactions</td><td><a href="/api/transactions">/api/transactions</a></td></tr>
<tr><td>JSON-RPC (POST /)</td><td><code>eth_chainId</code> &middot; <code>eth_blockNumber</code> &middot; <code>eth_getBalance</code> &middot; <code>eth_getTransactionByHash</code></td></tr>
<tr><td>GraphQL</td><td>port 8546 &middot; <code>/graphql</code></td></tr>
</table>
</div>
<footer>DevilChain v1.1.0 &mdash; Powered by <b>Devil One Pvt Ltd</b> &middot; Built by <b>Nexuzy Lab</b> (nexuzy.in)<br>
Read-only JSON-RPC facade for MetaMask / Trust Wallet. Transfers are signed in DevilWallet.</footer>
</div></body></html>"#;

/// Small HTML landing page so http://host:8545/ is not a 404.
pub async fn root_page(State(s): State<AppState>) -> axum::response::Html<String> {
    let (height, txs, accounts) = {
        let bc = s.blockchain.read().unwrap();
        (bc.height(), bc.tx_index.len(), bc.ledger.accounts().len())
    };
    let validators = s.validators.read().unwrap().get_all().len();
    let html = LANDING
        .replace("__MODE__", &mode_str())
        .replace("__CHAIN__", chain_id_str())
        .replace("__HEIGHT__", &height.to_string())
        .replace("__TXS__", &txs.to_string())
        .replace("__VALS__", &validators.to_string())
        .replace("__ACCTS__", &accounts.to_string())
        .replace("__NUMID__", &numeric_chain_id().to_string());
    axum::response::Html(html)
}

/// Read-only JSON-RPC so EVM wallets can add and read the network.
pub async fn jsonrpc_root(
    State(s): State<AppState>, Json(body): Json<serde_json::Value>,
) -> Json<serde_json::Value> {
    if let Some(batch) = body.as_array() {
        let out: Vec<serde_json::Value> = batch.iter().map(|r| rpc_one(&s, r)).collect();
        return Json(serde_json::Value::Array(out));
    }
    Json(rpc_one(&s, &body))
}

fn rpc_one(s: &AppState, req: &serde_json::Value) -> serde_json::Value {
    let id = req.get("id").cloned().unwrap_or(serde_json::Value::Null);
    let method = req.get("method").and_then(|m| m.as_str()).unwrap_or("");
    let params = req.get("params").cloned().unwrap_or(serde_json::Value::Null);

    let ok = |result: serde_json::Value| json!({
        "jsonrpc": "2.0", "id": id.clone(), "result": result
    });

    match method {
        "eth_chainId"     => ok(json!(format!("0x{:x}", numeric_chain_id()))),
        "net_version"     => ok(json!(numeric_chain_id().to_string())),
        "eth_blockNumber" => {
            let h = s.blockchain.read().unwrap().height();
            ok(json!(format!("0x{:x}", h)))
        }
        "eth_getBalance" => {
            let addr = params.get(0).and_then(|v| v.as_str()).unwrap_or("");
            let balance = s.blockchain.read().unwrap().ledger.balance(addr);
            ok(json!(format!("0x{:x}", balance)))
        }
        "eth_getTransactionByHash" => {
            let hash = params.get(0).and_then(|v| v.as_str()).unwrap_or("");
            let bc = s.blockchain.read().unwrap();
            match bc.get_transaction(hash) {
                Some(tx) => ok(json!({
                    "hash": tx.tx_hash,
                    "from": tx.from,
                    "to": tx.to,
                    "value": format!("0x{:x}", tx.amount),
                    "gas": format!("0x{:x}", tx.gas_fee),
                    "nonce": format!("0x{:x}", tx.nonce),
                    "blockNumber": serde_json::Value::Null,
                })),
                None => ok(serde_json::Value::Null),
            }
        }
        "eth_gasPrice"       => ok(json!(format!("0x{:x}", MIN_GAS_FEE))),
        "eth_syncing"        => ok(json!(false)),
        "net_listening"      => ok(json!(true)),
        "web3_clientVersion" => ok(json!("DevilChain/v1.1.0")),
        "eth_accounts" | "eth_requestAccounts" => ok(json!([])),
        _ => json!({
            "jsonrpc": "2.0",
            "id": id,
            "error": {
                "code": -32601,
                "message": format!("{} is not supported — DevilChain is not EVM. See /api/chain/params; sign transfers in DevilWallet.", method)
            }
        }),
    }
}
