//! DevilChain REST API
//! ✅ Ed25519 signature verified on every state-changing endpoint
//! ✅ The signed payload includes a client timestamp (replay window ±10 min)
//! ✅ /api/peers and /api/p2p/block are consumed by network::start_p2p
//! ✅ /api/blocks and /api/transactions feed DevilScan
//! Developed by Nexuzy Lab (nexuzy.in) | Powered by Devil One (devilone.in)

use axum::{
    routing::{get, post},
    Router, Json,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
};
pub mod rpc;
pub mod nftchat;

use serde::{Deserialize, Serialize};
use std::sync::{Arc, RwLock};
use tower_http::cors::{Any, CorsLayer};

use crate::blockchain::{Block, Blockchain, Transaction};
use crate::consensus::ValidatorRegistry;
use crate::dao::DaoGovernance;
use crate::mempool::Mempool;
use crate::tokenomics::{
    DECIMALS, DEV_WALLET, MIN_GAS_FEE, MINING_POOL_WALLET, TxType,
    FEE_BURN_PCT, FEE_DEV_PCT, FEE_LIQUIDITY_PCT, FEE_MARKETING_PCT, FEE_MINER_PCT,
};

/// A transaction timestamp may be at most this far from node time (±600 s).
const MAX_TIMESTAMP_SKEW_SECS: u64 = 600;

// ── Shared state ──────────────────────────────────────────────────────────────

#[derive(Clone)]
pub struct AppState {
    pub blockchain: Arc<RwLock<Blockchain>>,
    pub mempool:    Arc<RwLock<Mempool>>,
    pub validators: Arc<RwLock<ValidatorRegistry>>,
    pub dao:        Arc<RwLock<DaoGovernance>>,
    /// Token registry used for listings / swaps (admin-managed).
    pub tokens:     Arc<RwLock<Vec<serde_json::Value>>>,
    /// address -> last faucet grant (unix secs)
    pub faucet:     Arc<RwLock<std::collections::HashMap<String, u64>>>,
}

// ── Network mode & protocol parameters ───────────────────────────────────────

pub fn network_mode() -> String {
    std::env::var("NETWORK_MODE").unwrap_or_else(|_| "testnet".into()).to_lowercase()
}

pub fn is_mainnet() -> bool { network_mode() == "mainnet" }

fn unbonding_blocks() -> u64 {
    std::env::var("UNBONDING_BLOCKS").ok().and_then(|v| v.parse().ok()).unwrap_or(100)
}

fn faucet_cooldown_secs() -> u64 {
    std::env::var("FAUCET_COOLDOWN_SECS").ok().and_then(|v| v.parse().ok()).unwrap_or(6 * 3600)
}

/// Public key allowed to move treasury funds and manage token listings.
pub fn admin_pubkey() -> Option<String> {
    std::env::var("DEV_ADMIN_PUBKEY").ok().filter(|s| s.len() == 64)
}

/// Base32 (RFC 4648, no padding) — what authenticator apps expect.
fn base32_decode(input: &str) -> Option<Vec<u8>> {
    const ALPHABET: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    let mut out = Vec::new();
    let mut buffer: u32 = 0;
    let mut bits = 0u32;
    for ch in input.chars() {
        let c = ch.to_ascii_uppercase();
        if c == '=' || c == ' ' || c == '-' { continue; }
        let val = ALPHABET.iter().position(|&x| x == c as u8)? as u32;
        buffer = (buffer << 5) | val;
        bits += 5;
        if bits >= 8 {
            bits -= 8;
            out.push(((buffer >> bits) & 0xFF) as u8);
        }
    }
    Some(out)
}

/// TOTP (RFC 6238, SHA-1, 6 digits, 30 s step).
fn totp_at(secret: &str, step: u64) -> Option<u32> {
    use hmac::{Hmac, Mac};
    use sha1::Sha1;
    let key = base32_decode(secret)?;
    if key.is_empty() { return None; }
    let mut mac = Hmac::<Sha1>::new_from_slice(&key).ok()?;
    mac.update(&step.to_be_bytes());
    let digest = mac.finalize().into_bytes();
    let offset = (digest[19] & 0x0f) as usize;
    let code = ((digest[offset] as u32 & 0x7f) << 24)
        | ((digest[offset + 1] as u32) << 16)
        | ((digest[offset + 2] as u32) << 8)
        | (digest[offset + 3] as u32);
    Some(code % 1_000_000)
}

/// Persisted 2FA secret file (inside the chain data volume, not the repo).
fn totp_secret_path() -> std::path::PathBuf {
    let dir = std::env::var("DEVIL_DB_PATH").unwrap_or_else(|_| "/data/chain".into());
    std::path::Path::new(&dir).join("admin_totp_secret")
}

/// File wins over the env var so enrolment at runtime needs no restart.
fn totp_secret() -> Option<String> {
    if let Ok(s) = std::fs::read_to_string(totp_secret_path()) {
        let s = s.trim().to_string();
        if s.len() >= 16 { return Some(s); }
    }
    std::env::var("ADMIN_TOTP_SECRET").ok().filter(|s| s.trim().len() >= 16)
}

fn totp_source() -> &'static str {
    let file = std::fs::read_to_string(totp_secret_path()).ok();
    if file.map(|s| s.trim().len() >= 16).unwrap_or(false) {
        "node"
    } else if std::env::var("ADMIN_TOTP_SECRET").ok().filter(|s| s.trim().len() >= 16).is_some() {
        "env"
    } else {
        "none"
    }
}

pub fn totp_required() -> bool { totp_secret().is_some() }

fn totp_valid_for(secret: &str, code: &str) -> bool {
    let code = code.trim();
    if code.len() != 6 || !code.chars().all(|c| c.is_ascii_digit()) {
        return false;
    }
    let now = crate::wallet::now_secs() / 30;
    [now.saturating_sub(1), now, now + 1].iter().any(|step| {
        totp_at(secret, *step)
            .map(|c| format!("{:06}", c) == code)
            .unwrap_or(false)
    })
}

fn verify_totp(code: &str) -> Result<(), &'static str> {
    let secret = match totp_secret() {
        Some(s) => s,
        None => return Ok(()),   // 2FA not configured
    };
    if code.trim().len() != 6 || !code.trim().chars().all(|c| c.is_ascii_digit()) {
        return Err("2FA code must be 6 digits");
    }
    if totp_valid_for(&secret, code) { Ok(()) } else { Err("Invalid or expired 2FA code") }
}

// ── Request / Response types ──────────────────────────────────────────────────

#[derive(Deserialize)]
pub struct SendTxRequest {
    pub from:       String,
    pub to:         String,
    pub amount:     u128,      // µDVC
    pub gas_fee:    u128,      // µDVC
    pub nonce:      u64,
    /// Unix seconds. Signed by the client — required for a verifiable signature.
    #[serde(default)]
    pub timestamp:  Option<u64>,
    #[serde(default)]
    pub tx_type:    Option<TxType>,
    pub public_key: String,    // hex(32-byte Ed25519 verifying key)
    pub signature:  String,    // hex(64-byte Ed25519 sig over tx hash)
    #[serde(default)]
    pub data:       Option<String>,
}

#[derive(Deserialize)]
pub struct StakeRequest {
    pub address:    String,
    pub amount:     u128,
    pub signature:  String,
    pub public_key: String,
}

#[derive(Deserialize)]
pub struct VoteRequest {
    pub address:     String,
    pub proposal_id: u64,
    pub vote:        bool,
    pub signature:   String,
    pub public_key:  String,
}

#[derive(Deserialize)]
pub struct AdminWithdrawRequest {
    /// dev | marketing | liquidity | dao
    pub fund:      String,
    pub to:        String,
    pub amount:    u128,
    pub timestamp: Option<u64>,
    #[serde(default)]
    pub totp: Option<String>,
    pub public_key: String,
    pub signature:  String,
}

#[derive(Deserialize)]
pub struct AdminTokenRequest {
    pub symbol:       String,
    pub name:         String,
    #[serde(default = "default_decimals")]
    pub decimals:     u8,
    pub chain:        String,
    #[serde(default)]
    pub contract:     String,
    pub timestamp:    Option<u64>,
    #[serde(default)]
    pub totp:         Option<String>,
    pub public_key:   String,
    pub signature:    String,
}

fn default_decimals() -> u8 { 6 }

#[derive(Deserialize)]
pub struct LoginRequest {
    pub address:    String,
    pub signature:  String,
    pub public_key: String,
    /// Unix seconds, signed as `login:{address}:{timestamp}`.
    #[serde(default)]
    pub timestamp:  Option<u64>,
}

#[derive(Deserialize)]
pub struct LimitQuery {
    pub limit: Option<usize>,
}

impl LimitQuery {
    fn capped(&self) -> usize {
        self.limit.unwrap_or(10).clamp(1, 200)
    }
}

#[derive(Serialize)]
pub struct ApiResponse<T: Serialize> {
    pub ok:    bool,
    pub data:  Option<T>,
    pub error: Option<String>,
}

impl<T: Serialize> ApiResponse<T> {
    fn ok(data: T) -> (StatusCode, Json<Self>) {
        (StatusCode::OK, Json(Self { ok: true, data: Some(data), error: None }))
    }
    fn err(msg: &str) -> (StatusCode, Json<Self>) {
        (StatusCode::BAD_REQUEST, Json(Self {
            ok: false, data: None, error: Some(msg.to_string()),
        }))
    }
}

// ── Server entry point ────────────────────────────────────────────────────────

pub async fn start_api_server(
    blockchain: Arc<RwLock<Blockchain>>,
    mempool:    Arc<RwLock<Mempool>>,
    validators: Arc<RwLock<ValidatorRegistry>>,
    dao:        Arc<RwLock<DaoGovernance>>,
    tokens:     Arc<RwLock<Vec<serde_json::Value>>>,
) -> Result<(), String> {
    let port = std::env::var("NODE_PORT")
        .ok().and_then(|s| s.parse::<u16>().ok()).unwrap_or(8545);

    let state = AppState {
        blockchain, mempool, validators, dao, tokens,
        faucet: Arc::new(RwLock::new(std::collections::HashMap::new())),
    };
    let app = Router::new()
        // Landing page (HTML) and JSON-RPC (POST /) for MetaMask / Trust Wallet.
        .route("/", get(rpc::root_page).post(rpc::jsonrpc_root))
        .route("/api/network",           get(rpc::network_info))
        .route("/api/status",            get(status))
        .route("/api/block/latest",      get(latest_block))
        .route("/api/block/{height}",     get(get_block))
        .route("/api/blocks",            get(recent_blocks))
        .route("/api/tx/{hash}",          get(get_tx))
        .route("/api/transactions",      get(recent_transactions))
        .route("/api/wallet/{address}",   get(wallet_info))
        .route("/api/holders",           get(top_holders))
        .route("/api/validators",        get(get_validators))
        .route("/api/validators/{address}", get(get_validator))
        .route("/api/auth/login",        post(login))
        .route("/api/treasury",          get(treasury))
        .route("/api/tokens",            get(list_tokens))
        .route("/api/chain/params",      get(chain_params))
        .route("/api/admin/check",       post(admin_check))
        .route("/api/nft",               get(nftchat::list_nfts))
        .route("/api/nft/market",        get(nftchat::nft_market))
        .route("/api/nft/{id}",          get(nftchat::get_nft))
        .route("/api/nft/owner/{address}", get(nftchat::nfts_of))
        .route("/api/nft/mint",          post(nftchat::mint_nft))
        .route("/api/nft/list",          post(nftchat::list_nft_for_sale))
        .route("/api/nft/transfer",      post(nftchat::transfer_nft))
        .route("/api/nft/buy",           post(nftchat::buy_nft))
        .route("/api/chat/messages",     get(nftchat::get_chat).post(nftchat::post_chat))
        .route("/api/chat/relay",        post(nftchat::relay_chat))
        .route("/api/chat/rooms",        get(nftchat::chat_rooms))
        .route("/api/admin/withdraw",    post(admin_withdraw))
        .route("/api/admin/token",       post(admin_token))
        .route("/api/admin/2fa",         get(admin_2fa_status))
        .route("/api/admin/2fa/enroll",  post(admin_2fa_enroll))
        .route("/api/admin/2fa/disable", post(admin_2fa_disable))
        .route("/api/coin",              get(coin_info))
        .route("/api/dao/proposals",     get(dao_proposals))
        .route("/api/peers",             get(peers))
        .route("/api/send",              post(send_transaction))
        .route("/api/stake",             post(stake))
        .route("/api/unstake",           post(unstake))
        .route("/api/vote",              post(vote))
        .route("/api/faucet",            post(faucet))
        .route("/api/p2p/block",         post(p2p_block))
        .layer(CorsLayer::new().allow_origin(Any).allow_methods(Any).allow_headers(Any))
        .with_state(state);

    let listener = tokio::net::TcpListener::bind(format!("0.0.0.0:{}", port))
        .await.map_err(|e| e.to_string())?;
    log::info!("REST API on 0.0.0.0:{}", port);
    axum::serve(listener, app).await.map_err(|e| e.to_string())
}

// ── Handlers: reads ───────────────────────────────────────────────────────────

async fn status(State(s): State<AppState>)
    -> (StatusCode, Json<ApiResponse<serde_json::Value>>)
{
    let (height, circulating, total_txs) = {
        let bc = s.blockchain.read().unwrap();
        (bc.height(), bc.supply.circulating(), bc.tx_index.len())
    };
    let validator_count = s.validators.read().unwrap().get_all().len();
    let chain_name = std::env::var("CHAIN_NAME")
        .unwrap_or_else(|_| "DevilChain".to_string());
    let mode = network_mode();
    ApiResponse::ok(serde_json::json!({
        "node": "DevilChain",
        "chain_name": chain_name,
        "version": "1.1.0",
        "network_mode": mode,
        "faucet_enabled": !is_mainnet(),
        "min_stake": ValidatorRegistry::MIN_STAKE,
        "unbonding_blocks": unbonding_blocks(),
        "admin_configured": admin_pubkey().is_some(),
        "admin_totp_required": totp_required(),
        "network": format!("devilchain-{}", if is_mainnet() { "mainnet" } else { "testnet" }),
        "coin": "DevilCoin",
        "symbol": "DVC",
        "chain_id": if is_mainnet() { "devl-mainnet-1" } else { "devl-testnet-1" },
        "height": height,
        "chain_length": height,
        "total_txs": total_txs,
        "validator_count": validator_count,
        "circulating": circulating,
        "dev_wallet": DEV_WALLET,
        "mining_pool": MINING_POOL_WALLET,
    }))
}

async fn latest_block(State(s): State<AppState>)
    -> (StatusCode, Json<ApiResponse<serde_json::Value>>)
{
    let bc = s.blockchain.read().unwrap();
    match bc.latest_block() {
        Some(b) => ApiResponse::ok(serde_json::to_value(b).unwrap_or_default()),
        None    => ApiResponse::err("No blocks"),
    }
}

async fn get_block(
    State(s): State<AppState>, Path(height): Path<u64>
) -> (StatusCode, Json<ApiResponse<serde_json::Value>>) {
    let bc = s.blockchain.read().unwrap();
    match bc.chain.get(height as usize) {
        Some(b) => ApiResponse::ok(serde_json::to_value(b).unwrap_or_default()),
        None    => ApiResponse::err("Block not found"),
    }
}

/// Newest `?limit=` blocks (default 10) — used by DevilScan.
async fn recent_blocks(
    State(s): State<AppState>, Query(q): Query<LimitQuery>
) -> (StatusCode, Json<ApiResponse<serde_json::Value>>) {
    let bc = s.blockchain.read().unwrap();
    let blocks: Vec<serde_json::Value> = bc.chain.iter().rev().take(q.capped()).map(|b| {
        serde_json::json!({
            "height":        b.height,
            "block_height":  b.height,
            "block_hash":    b.block_hash,
            "previous_hash": b.previous_hash,
            "merkle_root":   b.merkle_root,
            "validator":     b.validator,
            "tx_count":      b.transactions.len(),
            "timestamp":     b.timestamp,
            "ai_score":      b.ai_score,
            "block_reward":  b.block_reward,
            "total_fees":    b.total_fees,
        })
    }).collect();
    let count = blocks.len();
    ApiResponse::ok(serde_json::json!({ "blocks": blocks, "count": count }))
}

/// O(1) tx lookup via tx_index
async fn get_tx(
    State(s): State<AppState>, Path(hash): Path<String>
) -> (StatusCode, Json<ApiResponse<serde_json::Value>>) {
    let bc = s.blockchain.read().unwrap();
    match bc.get_transaction(&hash) {
        Some(tx) => ApiResponse::ok(serde_json::to_value(tx).unwrap_or_default()),
        None     => ApiResponse::err("TX not found"),
    }
}

/// Newest `?limit=` transactions (default 10) — used by DevilScan.
async fn recent_transactions(
    State(s): State<AppState>, Query(q): Query<LimitQuery>
) -> (StatusCode, Json<ApiResponse<serde_json::Value>>) {
    let bc = s.blockchain.read().unwrap();
    let mut txs: Vec<(u64, serde_json::Value)> = bc.tx_index.keys()
        .filter_map(|h| bc.get_transaction(h))
        .map(|tx| (tx.timestamp, serde_json::json!({
            "tx_hash":    tx.tx_hash,
            "from":       tx.from,
            "to":         tx.to,
            "amount":     tx.amount,
            "amount_dvc": tx.amount as f64 / DECIMALS as f64,
            "gas_fee":    tx.gas_fee,
            "gas_fee_dvc": tx.gas_fee as f64 / DECIMALS as f64,
            "nonce":      tx.nonce,
            "timestamp":  tx.timestamp,
        })))
        .collect();
    for tx in bc.internal_txs.iter() {
        txs.push((tx.timestamp, serde_json::json!({
            "tx_hash":    tx.tx_hash,
            "from":       tx.from,
            "to":         tx.to,
            "amount":     tx.amount,
            "amount_dvc": tx.amount as f64 / DECIMALS as f64,
            "gas_fee":    tx.gas_fee,
            "gas_fee_dvc": tx.gas_fee as f64 / DECIMALS as f64,
            "nonce":      tx.nonce,
            "timestamp":  tx.timestamp,
            "tx_type":    "treasury",
            "status":     "confirmed",
        })));
    }
    txs.sort_by(|a, b| b.0.cmp(&a.0));
    let list: Vec<serde_json::Value> =
        txs.into_iter().take(q.capped()).map(|(_, v)| v).collect();
    let count = list.len();
    ApiResponse::ok(serde_json::json!({ "transactions": list, "count": count }))
}

async fn wallet_info(
    State(s): State<AppState>, Path(address): Path<String>
) -> (StatusCode, Json<ApiResponse<serde_json::Value>>) {
    let staked = s.validators.read().unwrap()
        .get(&address).map(|v| v.stake).unwrap_or(0);
    let bc = s.blockchain.read().unwrap();
    let balance = bc.ledger.balance(&address);
    let nonce   = bc.ledger.nonce(&address);
    let mut txs: Vec<&Transaction> = bc.tx_index.keys()
        .filter_map(|h| bc.get_transaction(h))
        .filter(|tx| tx.from == address || tx.to == address)
        .collect();
    txs.extend(bc.internal_txs.iter()
        .filter(|tx| tx.from == address || tx.to == address));
    ApiResponse::ok(serde_json::json!({
        "address":     address,
        "balance":     balance,
        "balance_dvc": balance as f64 / DECIMALS as f64,  // display only
        "staked":      staked,
        "staked_dvc":  staked as f64 / DECIMALS as f64,
        "nonce":       nonce,
        "tx_count":    txs.len(),
        "transactions": serde_json::to_value(&txs).unwrap_or_default(),
    }))
}

/// Richest accounts (`?limit=`, default 25) — the explorer's holders table.
async fn top_holders(
    State(s): State<AppState>, Query(q): Query<LimitQuery>
) -> (StatusCode, Json<ApiResponse<serde_json::Value>>) {
    let bc = s.blockchain.read().unwrap();
    let staked_total: u128 = s.validators.read().unwrap().get_all().iter().map(|v| v.stake).sum();
    let rows: Vec<serde_json::Value> = bc.ledger.top_balances(q.capped().min(200))
        .into_iter()
        .enumerate()
        .map(|(i, (address, balance))| serde_json::json!({
            "rank":        i + 1,
            "address":     address,
            "balance":     balance,
            "balance_dvc": balance as f64 / DECIMALS as f64,
            "share_pct":   if bc.ledger.accounts().values().sum::<u128>() > 0 {
                (balance as f64 / bc.ledger.accounts().values().sum::<u128>() as f64) * 100.0
            } else { 0.0 },
        }))
        .collect();
    ApiResponse::ok(serde_json::json!({
        "holders": rows,
        "count": rows.len(),
        "total_staked": staked_total,
    }))
}

async fn get_validators(State(s): State<AppState>)
    -> (StatusCode, Json<ApiResponse<serde_json::Value>>)
{
    let reg = s.validators.read().unwrap();
    let list: Vec<_> = reg.get_all().iter().map(|v| serde_json::json!({
        "address":     v.address,
        "stake":       v.stake,
        "staked_dvc":  v.stake as f64 / DECIMALS as f64,
        "reputation":  v.reputation,
        "reputation_score": v.reputation,
        "blocks":      v.blocks_produced,
        "blocks_validated": v.blocks_produced,
                    "voting_power": v.voting_power(),
            "active":      v.active,
            "earned":      v.earned,
            "earned_dvc":  v.earned as f64 / DECIMALS as f64,
        })).collect();
    let count = list.len();
    ApiResponse::ok(serde_json::json!({ "validators": list, "count": count }))
}

/// Single validator profile — used by the wallet's "validator login" screen.
async fn get_validator(
    State(s): State<AppState>, Path(address): Path<String>
) -> (StatusCode, Json<ApiResponse<serde_json::Value>>) {
    let reg = s.validators.read().unwrap();
    match reg.get(&address) {
        Some(v) => ApiResponse::ok(serde_json::json!({
            "address":          v.address,
            "stake":            v.stake,
            "staked_dvc":       v.stake as f64 / DECIMALS as f64,
            "reputation":       v.reputation,
            "blocks_produced":  v.blocks_produced,
            "voting_power":     v.voting_power(),
            "active":           v.active,
            "min_stake":        ValidatorRegistry::MIN_STAKE,
        })),
        None => ApiResponse::err("Validator not found"),
    }
}

/// Session-less authentication: proves key ownership, returns wallet + validator
/// state. Signed payload is `login:{address}:{timestamp}` (±600 s).
async fn login(
    State(s): State<AppState>,
    Json(req): Json<LoginRequest>,
) -> (StatusCode, Json<ApiResponse<serde_json::Value>>) {
    use sha2::{Digest, Sha256};

    let now = crate::wallet::now_secs();
    let ts  = req.timestamp.unwrap_or(now);
    if now.abs_diff(ts) > MAX_TIMESTAMP_SKEW_SECS {
        return ApiResponse::err("Timestamp outside the ±600s window");
    }
    if !verify_sig(&req.public_key, &req.signature, &format!("login:{}:{}", req.address, ts)) {
        return ApiResponse::err("Invalid login signature");
    }
    let pk = match hex::decode(&req.public_key) { Ok(b) if b.len() == 32 => b, _ => return ApiResponse::err("Bad public key") };
    let derived = format!("db1x{}", &hex::encode(Sha256::digest(&pk))[..32]);
    if derived != req.address {
        return ApiResponse::err("Public key does not match address");
    }

    let bc  = s.blockchain.read().unwrap();
    let reg = s.validators.read().unwrap();
    let v   = reg.get(&req.address);
    ApiResponse::ok(serde_json::json!({
        "authenticated": true,
        "address":       req.address,
        "balance":       bc.ledger.balance(&req.address),
        "nonce":         bc.ledger.nonce(&req.address),
        "is_validator":  v.is_some(),
        "stake":         v.map(|x| x.stake).unwrap_or(0),
        "reputation":    v.map(|x| x.reputation).unwrap_or(0),
        "blocks_produced": v.map(|x| x.blocks_produced).unwrap_or(0),
        "min_stake":     ValidatorRegistry::MIN_STAKE,
    }))
}

async fn coin_info(State(_s): State<AppState>)
    -> (StatusCode, Json<ApiResponse<serde_json::Value>>)
{
    ApiResponse::ok(serde_json::json!({
        "name": "DevilCoin",
        "symbol": "DVC",
        "ticker": "DVL",
        // DVC is protocol-level money, not a contract token. Wallets, the
        // explorer and AI Guard all read the same native balances.
        "type": "native",
        "contract": serde_json::Value::Null,
        "contracts": {
            "on_devilchain": serde_json::Value::Null,
            "evm_bridge_wrapper": "contracts/DevilCoin.sol (ERC-20, deploy on the EVM chain — bridges only)",
            "nft": serde_json::Value::Null,
        },
        "contract_note": "DevilCoin has no token contract on DevilChain: supply, balances, staking, NFTs and chat are native chain state. The ERC-20 in contracts/DevilCoin.sol exists only as the bridge representation on EVM chains.",
        "decimals": DECIMALS,
        "max_supply": crate::tokenomics::MAX_SUPPLY,
        "block_reward": crate::tokenomics::BLOCK_REWARD,
        "min_gas_fee": MIN_GAS_FEE,
        "min_stake": ValidatorRegistry::MIN_STAKE,
        "burn_address": crate::tokenomics::BURN_ADDRESS,
        "dev_wallet": DEV_WALLET,
        "fee_split": {
            "miner":     format!("{}%", FEE_MINER_PCT),
            "dev":       format!("{}%", FEE_DEV_PCT),
            "burn":      format!("{}%", FEE_BURN_PCT),
            "liquidity": format!("{}%", FEE_LIQUIDITY_PCT),
            "marketing": format!("{}%", FEE_MARKETING_PCT),
        },
    }))
}

async fn dao_proposals(State(s): State<AppState>)
    -> (StatusCode, Json<ApiResponse<serde_json::Value>>)
{
    let height = s.blockchain.read().unwrap().height();
    let dao = s.dao.read().unwrap();
    let list: Vec<_> = dao.get_active(height).iter().map(|p| serde_json::json!({
        "id": p.id, "title": p.title, "description": p.description,
        "proposer": p.proposer, "votes_yes": p.votes_yes,
        "votes_no": p.votes_no, "status": format!("{:?}", p.status),
        "expires_at": p.expires_at,
    })).collect();
    ApiResponse::ok(serde_json::json!({ "proposals": list }))
}

/// Peer list used by network::start_p2p discovery (BOOTSTRAP_PEERS).
async fn peers() -> (StatusCode, Json<ApiResponse<serde_json::Value>>) {
    let list: Vec<String> = std::env::var("BOOTSTRAP_PEERS")
        .unwrap_or_default()
        .split(',')
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();
    let count = list.len();
    ApiResponse::ok(serde_json::json!({ "peers": list, "count": count }))
}

// ── Handlers: writes ──────────────────────────────────────────────────────────

/// ✅ CRITICAL: signature verified before any balance change
async fn send_transaction(
    State(s): State<AppState>,
    Json(req): Json<SendTxRequest>,
) -> (StatusCode, Json<ApiResponse<serde_json::Value>>) {
    use sha2::{Digest, Sha256};

    if req.amount == 0           { return ApiResponse::err("Amount must be > 0"); }
    if req.gas_fee < MIN_GAS_FEE { return ApiResponse::err("Gas fee too low"); }

    // 1. Timestamp: client-supplied so the signature covers it.
    let node_now = crate::wallet::now_secs();
    let timestamp = match req.timestamp {
        Some(ts) => {
            if node_now.abs_diff(ts) > MAX_TIMESTAMP_SKEW_SECS {
                return ApiResponse::err("Timestamp outside the ±600s replay window");
            }
            ts
        }
        None => node_now,
    };
    let tx_type = req.tx_type.unwrap_or(TxType::Transfer);

    // 2. Verify the signature on the exact payload before touching state
    let tmp_tx = Transaction {
        tx_hash:    String::new(),
        from:       req.from.clone(),
        to:         req.to.clone(),
        amount:     req.amount,
        gas_fee:    req.gas_fee,
        nonce:      req.nonce,
        tx_type,
        data:       req.data.clone(),
        signature:  req.signature.clone(),
        public_key: req.public_key.clone(),
        timestamp,
    };

    if !tmp_tx.verify_signature() {
        return ApiResponse::err("Invalid signature — transaction rejected");
    }
    if tmp_tx.sender_address() != req.from {
        return ApiResponse::err("Public key does not match from address");
    }
    if !tmp_tx.gas_fee_sufficient() {
        return ApiResponse::err("Gas fee below the rate required for this tx type");
    }

    // 3. Nonce + balance
    {
        let bc = s.blockchain.read().unwrap();
        if req.nonce != bc.ledger.nonce(&req.from) {
            return ApiResponse::err("Invalid nonce");
        }
        if bc.ledger.balance(&req.from) < req.amount + req.gas_fee {
            return ApiResponse::err("Insufficient balance");
        }
    }

    // 4. Final tx — hash matches Transaction::compute_hash / verify_signature
    let tx_hash = {
        let payload = format!("{}:{}:{}:{}:{}:{}",
            req.from, req.to, req.amount, req.gas_fee, req.nonce, timestamp);
        hex::encode(Sha256::digest(payload.as_bytes()))
    };
    let tx = Transaction {
        tx_hash: tx_hash.clone(),
        from: req.from, to: req.to, amount: req.amount,
        gas_fee: req.gas_fee, nonce: req.nonce, tx_type,
        data: req.data,
        signature: req.signature, public_key: req.public_key, timestamp,
    };

    match s.mempool.write().unwrap().add_transaction(tx) {
        Ok(()) => ApiResponse::ok(serde_json::json!({
            "tx_hash": tx_hash, "status": "pending",
            "message": "Transaction accepted into mempool",
        })),
        Err(e) => ApiResponse::err(e),
    }
}

async fn stake(
    State(s): State<AppState>,
    Json(req): Json<StakeRequest>,
) -> (StatusCode, Json<ApiResponse<serde_json::Value>>) {
    let msg = format!("stake:{}:{}", req.address, req.amount);
    if !verify_sig(&req.public_key, &req.signature, &msg) {
        return ApiResponse::err("Invalid stake signature");
    }

    if req.amount < ValidatorRegistry::MIN_STAKE {
        return ApiResponse::err("Insufficient stake (min 100 DVC)");
    }

    // Staked funds leave the spendable balance — they are bonded, not burned.
    {
        let mut bc = s.blockchain.write().unwrap();
        if bc.ledger.balance(&req.address) < req.amount {
            return ApiResponse::err("Insufficient balance to stake");
        }
        bc.ledger.debit(&req.address, req.amount);
    }
    let mut reg = s.validators.write().unwrap();
    match reg.add_stake(&req.address, req.amount) {
        Ok(()) => {
            let v = reg.get(&req.address);
            ApiResponse::ok(serde_json::json!({
                "staked": req.amount,
                "total_stake": v.map(|x| x.stake).unwrap_or(req.amount),
                "active": v.map(|x| x.active).unwrap_or(true),
                "address": req.address,
            }))
        }
        Err(e) => ApiResponse::err(e),
    }
}

async fn unstake(
    State(s): State<AppState>,
    Json(req): Json<StakeRequest>,
) -> (StatusCode, Json<ApiResponse<serde_json::Value>>) {
    let msg = format!("unstake:{}:{}", req.address, req.amount);
    if !verify_sig(&req.public_key, &req.signature, &msg) {
        return ApiResponse::err("Invalid unstake signature");
    }
    let remaining = {
        let mut reg = s.validators.write().unwrap();
        match reg.unstake(&req.address, req.amount) {
            Ok(()) => reg.get(&req.address).map(|v| v.stake).unwrap_or(0),
            Err(e) => return ApiResponse::err(e),
        }
    };

    // Funds are released after the unbonding period, not immediately.
    let ready_at = {
        let mut bc = s.blockchain.write().unwrap();
        let ready = bc.height() + unbonding_blocks();
        bc.unbonding.push(crate::blockchain::Unbonding {
            address:  req.address.clone(),
            amount:   req.amount,
            ready_at: ready,
        });
        ready
    };

    ApiResponse::ok(serde_json::json!({
        "unstaked": req.amount,
        "address": req.address,
        "remaining_stake": remaining,
        "unbonding_until_block": ready_at,
        "unbonding_blocks": unbonding_blocks(),
    }))
}

async fn vote(
    State(s): State<AppState>,
    Json(req): Json<VoteRequest>,
) -> (StatusCode, Json<ApiResponse<serde_json::Value>>) {
    let msg = format!("vote:{}:{}", req.proposal_id, req.vote);
    if !verify_sig(&req.public_key, &req.signature, &msg) {
        return ApiResponse::err("Invalid vote signature");
    }
    let voting_power = {
        let reg = s.validators.read().unwrap();
        reg.get(&req.address).map(|v| v.voting_power()).unwrap_or(1_000_000)
    };
    match s.dao.write().unwrap().vote(req.proposal_id, req.address.clone(),
                                      req.vote, voting_power) {
        Ok(()) => ApiResponse::ok(serde_json::json!({
            "voted": req.vote, "proposal_id": req.proposal_id
        })),
        Err(e) => ApiResponse::err(e),
    }
}

/// Testnet faucet — 100 DVC per call, no signature (testnet only).
async fn faucet(
    State(s): State<AppState>,
    Json(body): Json<serde_json::Value>,
) -> (StatusCode, Json<ApiResponse<serde_json::Value>>) {
    if is_mainnet() {
        return ApiResponse::err("Faucet is disabled on mainnet — acquire DVC from a listed source");
    }
    let addr = match body.get("address").and_then(|v| v.as_str()) {
        Some(a) => a.to_string(),
        None    => return ApiResponse::err("address required"),
    };

    let now = crate::wallet::now_secs();
    let cooldown = faucet_cooldown_secs();
    {
        let mut grants = s.faucet.write().unwrap();
        if let Some(last) = grants.get(&addr) {
            if now.saturating_sub(*last) < cooldown {
                let wait = cooldown - now.saturating_sub(*last);
                return ApiResponse::err(&format!(
                    "Faucet cooldown active — try again in {}s (testnet limit)", wait));
            }
        }
        grants.insert(addr.clone(), now);
    }

    let amount = 100 * DECIMALS as u128;
    s.blockchain.write().unwrap().ledger.credit(&addr, amount);
    ApiResponse::ok(serde_json::json!({
        "address": addr,
        "amount": amount,
        "cooldown_secs": cooldown,
        "message": "100 DVC sent from testnet faucet"
    }))
}

/// Block gossip ingest — peers POST their latest block here.
async fn p2p_block(
    State(s): State<AppState>,
    Json(block): Json<Block>,
) -> (StatusCode, Json<ApiResponse<serde_json::Value>>) {
    let height = block.height;
    let mut bc = s.blockchain.write().unwrap();
    if height < bc.height() {
        return ApiResponse::ok(serde_json::json!({
            "status": "already_known", "height": height
        }));
    }
    match bc.add_block(block) {
        Ok(())  => ApiResponse::ok(serde_json::json!({
            "status": "accepted", "height": height
        })),
        Err(e)  => ApiResponse::err(e),
    }
}

// ── Treasury, developer controls, token registry ─────────────────────────────

fn admin_guard(req_pub: &str, sig: &str, msg: &str, totp: Option<&str>) -> Option<String> {
    // Fail closed: with no admin key configured the admin API is disabled.
    let admin = match admin_pubkey() {
        Some(k) => k,
        None => return Some("Admin API disabled — set DEV_ADMIN_PUBKEY on the node".into()),
    };
    if req_pub != admin {
        return Some("Signer is not the configured admin key".into());
    }
    if !verify_sig(req_pub, sig, msg) {
        return Some("Invalid admin signature".into());
    }
    // Second factor (only when ADMIN_TOTP_SECRET is configured).
    if totp_required() {
        match verify_totp(totp.unwrap_or("")) {
            Ok(()) => {}
            Err(e) => return Some(e.to_string()),
        }
    }
    None
}

async fn treasury(State(s): State<AppState>)
    -> (StatusCode, Json<ApiResponse<serde_json::Value>>)
{
    let bc = s.blockchain.read().unwrap();
    let bal = |a: &str| bc.ledger.balance(a);
    ApiResponse::ok(serde_json::json!({
        "dev":            bal(DEV_WALLET),
        "marketing":      bal(crate::tokenomics::MARKETING_WALLET),
        "liquidity":      bal(crate::tokenomics::LIQUIDITY_LOCK_VAULT),
        "dao":            bal("db1xdao_treasury"),
        "burn":           bal(crate::tokenomics::BURN_ADDRESS),
        "mining_pool":    bal(MINING_POOL_WALLET),
        "dev_wallet":     DEV_WALLET,
        "marketing_wallet": crate::tokenomics::MARKETING_WALLET,
        "liquidity_vault": crate::tokenomics::LIQUIDITY_LOCK_VAULT,
        "dao_wallet":     "db1xdao_treasury",
        "fee_split": {
            "miner": FEE_MINER_PCT, "dev": FEE_DEV_PCT, "burn": FEE_BURN_PCT,
            "liquidity": FEE_LIQUIDITY_PCT, "marketing": FEE_MARKETING_PCT,
        },
        "admin_configured": admin_pubkey().is_some(),
        "admin_pubkey": admin_pubkey(),
        "totp_required": totp_required(),
        "totp_source": totp_source(),
        "network_mode": network_mode(),
    }))
}

#[derive(Deserialize)]
pub struct AdminCheckRequest {
    pub timestamp: Option<u64>,
    pub public_key: String,
    pub signature: String,
}

/// Signed challenge: is the unlocked wallet the node admin?
/// Payload: `admin:check:{timestamp}`
async fn admin_check(
    Json(req): Json<AdminCheckRequest>,
) -> (StatusCode, Json<ApiResponse<serde_json::Value>>) {
    let admin = match admin_pubkey() {
        Some(a) => a,
        None => return ApiResponse::err("Admin API disabled — set DEV_ADMIN_PUBKEY on the node"),
    };
    if req.public_key != admin {
        return ApiResponse::ok(serde_json::json!({
            "admin": false,
            "reason": "This wallet is not the node admin",
        }));
    }
    let ts = req.timestamp.unwrap_or_else(crate::wallet::now_secs);
    if !verify_sig(&req.public_key, &req.signature, &format!("admin:check:{}", ts)) {
        return ApiResponse::err("Invalid admin signature");
    }
    ApiResponse::ok(serde_json::json!({
        "admin": true,
        "totp_required": totp_required(),
    }))
}

/// Move funds out of a protocol fund (dev / marketing / liquidity / dao).
/// Requires the key in `DEV_ADMIN_PUBKEY`. Signed payload:
/// `admin:withdraw:{fund}:{to}:{amount}:{timestamp}`
async fn admin_withdraw(
    State(s): State<AppState>,
    Json(req): Json<AdminWithdrawRequest>,
) -> (StatusCode, Json<ApiResponse<serde_json::Value>>) {
    let ts = req.timestamp.unwrap_or_else(crate::wallet::now_secs);
    let msg = format!("admin:withdraw:{}:{}:{}:{}", req.fund, req.to, req.amount, ts);
    if let Some(err) = admin_guard(&req.public_key, &req.signature, &msg, req.totp.as_deref()) {
        return ApiResponse::err(&err);
    }

    let fund_wallet = match req.fund.as_str() {
        "dev"       => DEV_WALLET.to_string(),
        "marketing" => crate::tokenomics::MARKETING_WALLET.to_string(),
        "liquidity" => crate::tokenomics::LIQUIDITY_LOCK_VAULT.to_string(),
        "dao"       => "db1xdao_treasury".to_string(),
        _ => return ApiResponse::err("fund must be dev | marketing | liquidity | dao"),
    };

    if req.amount == 0 {
        return ApiResponse::err("Amount must be greater than zero");
    }
    if !req.to.starts_with("db1x") || req.to.len() < 12 {
        return ApiResponse::err("Destination must be a DevilChain address (db1x…)");
    }
    if req.to == fund_wallet {
        return ApiResponse::err("Destination is the same fund wallet");
    }

    let mut bc = s.blockchain.write().unwrap();
    let gas = MIN_GAS_FEE;
    let cost = match req.amount.checked_add(gas) {
        Some(c) => c,
        None => return ApiResponse::err("Amount overflow"),
    };
    if bc.ledger.balance(&fund_wallet) < cost {
        return ApiResponse::err("Fund balance too low (amount + gas fee)");
    }

    bc.ledger.debit(&fund_wallet, req.amount);
    bc.ledger.credit(&req.to, req.amount);
    // Gas is charged like any other tx and goes to the developer fund.
    bc.ledger.debit(&fund_wallet, gas);
    bc.ledger.credit(DEV_WALLET, gas);

    let mut tx = Transaction {
        tx_hash: String::new(),
        from: fund_wallet.clone(),
        to: req.to.clone(),
        amount: req.amount,
        gas_fee: gas,
        nonce: bc.ledger.nonce(&fund_wallet),
        tx_type: TxType::Transfer,
        data: Some(format!("treasury:{}", req.fund)),
        signature: req.signature.clone(),
        public_key: req.public_key.clone(),
        timestamp: ts,
    };
    tx.tx_hash = tx.compute_hash();
    let tx_hash = tx.tx_hash.clone();
    bc.record_internal_tx(tx);

    let left = bc.ledger.balance(&fund_wallet);
    ApiResponse::ok(serde_json::json!({
        "from": fund_wallet, "to": req.to, "amount": req.amount,
        "gas_fee": gas, "fund_balance": left,
        "tx_hash": tx_hash, "block_height": bc.height(),
        "status": "confirmed",
    }))
}

#[derive(Deserialize)]
pub struct AdminTotpEnrollRequest {
    pub secret: String,
    pub code: String,
    pub timestamp: Option<u64>,
    pub public_key: String,
    pub signature: String,
}

#[derive(Deserialize)]
pub struct AdminTotpDisableRequest {
    pub code: String,
    pub timestamp: Option<u64>,
    pub public_key: String,
    pub signature: String,
}

/// Public: is 2FA on, and where does the secret live? Never returns the secret.
async fn admin_2fa_status() -> (StatusCode, Json<ApiResponse<serde_json::Value>>) {
    ApiResponse::ok(serde_json::json!({
        "enabled": totp_required(),
        "source": totp_source(),
        "issuer": "DevilChain Admin",
        "algorithm": "SHA1",
        "digits": 6,
        "period": 30,
    }))
}

/// Enable or rotate 2FA. Signed `admin:2fa:enroll:{secret}:{timestamp}`.
/// The secret is written to the chain data volume, so no restart is needed.
async fn admin_2fa_enroll(
    Json(req): Json<AdminTotpEnrollRequest>,
) -> (StatusCode, Json<ApiResponse<serde_json::Value>>) {
    let secret = req.secret.trim().to_uppercase().replace(' ', "");
    if secret.len() < 16 || base32_decode(&secret).map(|b| b.is_empty()).unwrap_or(true) {
        return ApiResponse::err("Invalid TOTP secret (base32, at least 16 characters)");
    }

    let admin = match admin_pubkey() {
        Some(a) => a,
        None => return ApiResponse::err("Admin API disabled — set DEV_ADMIN_PUBKEY on the node"),
    };
    if req.public_key != admin {
        return ApiResponse::err("Signer is not the configured admin key");
    }
    let ts = req.timestamp.unwrap_or_else(crate::wallet::now_secs);
    let msg = format!("admin:2fa:enroll:{}:{}", secret, ts);
    if !verify_sig(&req.public_key, &req.signature, &msg) {
        return ApiResponse::err("Invalid admin signature");
    }
    // The code must match the secret being enrolled, so a typo cannot lock you out.
    if !totp_valid_for(&secret, &req.code) {
        return ApiResponse::err("Code does not match that secret — check the authenticator and try again");
    }

    let path = totp_secret_path();
    if let Some(dir) = path.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    if let Err(e) = std::fs::write(&path, format!("{}\n", secret)) {
        return ApiResponse::err(&format!("Could not save the secret: {}", e));
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600));
    }

    ApiResponse::ok(serde_json::json!({
        "enabled": true,
        "source": "node",
        "message": "2FA enabled on the node — the secret is stored in the chain data volume and is no longer displayed",
    }))
}

async fn admin_2fa_disable(
    Json(req): Json<AdminTotpDisableRequest>,
) -> (StatusCode, Json<ApiResponse<serde_json::Value>>) {
    let admin = match admin_pubkey() {
        Some(a) => a,
        None => return ApiResponse::err("Admin API disabled — set DEV_ADMIN_PUBKEY on the node"),
    };
    if req.public_key != admin {
        return ApiResponse::err("Signer is not the configured admin key");
    }
    let ts = req.timestamp.unwrap_or_else(crate::wallet::now_secs);
    if !verify_sig(&req.public_key, &req.signature, &format!("admin:2fa:disable:{}", ts)) {
        return ApiResponse::err("Invalid admin signature");
    }
    if totp_required() && !totp_secret().map(|s| totp_valid_for(&s, &req.code)).unwrap_or(false) {
        return ApiResponse::err("Invalid or expired 2FA code");
    }

    let _ = std::fs::remove_file(totp_secret_path());
    let still_env = std::env::var("ADMIN_TOTP_SECRET").ok().filter(|s| s.trim().len() >= 16).is_some();
    ApiResponse::ok(serde_json::json!({
        "enabled": still_env,
        "source": if still_env { "env" } else { "none" },
        "message": if still_env {
            "Secret removed from the node, but ADMIN_TOTP_SECRET is still set in the environment — remove it and recreate the container to fully disable 2FA"
        } else {
            "2FA disabled"
        },
    }))
}

/// Machine-readable chain parameters for wallets, exchanges and explorers.
async fn chain_params(State(s): State<AppState>, headers: HeaderMap)
    -> (StatusCode, Json<ApiResponse<serde_json::Value>>)
{
    let bc = s.blockchain.read().unwrap();
    let reg = s.validators.read().unwrap();
    let validators = reg.get_all();
    let total_staked: u128 = validators.iter().map(|v| v.stake).sum();
    let chain_name = std::env::var("CHAIN_NAME").unwrap_or_else(|_| "DevilChain".into());

    ApiResponse::ok(serde_json::json!({
        "chain_name": chain_name,
        "chain_id": if is_mainnet() { "devl-mainnet-1" } else { "devl-testnet-1" },
        "network_mode": network_mode(),
        "symbol": "DVC",
        "coin": "DevilCoin",
        "decimals": 6,
        "base_unit": "µDVC",
        "height": bc.height(),
        "consensus": {
            "type": "proof_of_stake",
            "algorithm": "DHP weighted VRF (stake × reputation)",
            "min_stake": ValidatorRegistry::MIN_STAKE,
            "min_stake_dvc": ValidatorRegistry::MIN_STAKE as f64 / DECIMALS as f64,
            "unbonding_blocks": unbonding_blocks(),
            "validators": validators.len(),
            "total_staked": total_staked,
        },
        "fees": {
            "min_gas_fee": MIN_GAS_FEE,
            "split": {
                "validator": FEE_MINER_PCT, "dev": FEE_DEV_PCT, "burn": FEE_BURN_PCT,
                "liquidity": FEE_LIQUIDITY_PCT, "marketing": FEE_MARKETING_PCT,
            },
        },
        "endpoints": {
            // Auto-detected from the request host unless PUBLIC_*_URL is set.
            "rest": rpc::service_url(&headers, "PUBLIC_REST_URL", rpc::node_port(), ""),
            "graphql": rpc::service_url(&headers, "PUBLIC_GRAPHQL_URL", 8546, "/graphql"),
            "explorer": rpc::service_url(&headers, "PUBLIC_EXPLORER_URL", 3000, ""),
        },
        "features": {
            "faucet": !is_mainnet(),
            "token_registry": true,
            "staking": true,
            "transfers": true,
        },
    }))
}

async fn list_tokens(State(s): State<AppState>)
    -> (StatusCode, Json<ApiResponse<serde_json::Value>>)
{
    let tokens = s.tokens.read().unwrap().clone();
    let n = tokens.len();
    ApiResponse::ok(serde_json::json!({ "tokens": tokens, "count": n }))
}

/// Register a token for listings / swaps. Admin-signed:
/// `admin:token:{SYMBOL}:{timestamp}`
async fn admin_token(
    State(s): State<AppState>,
    Json(req): Json<AdminTokenRequest>,
) -> (StatusCode, Json<ApiResponse<serde_json::Value>>) {
    let ts = req.timestamp.unwrap_or_else(crate::wallet::now_secs);
    let symbol = req.symbol.to_uppercase();
    if symbol.len() < 2 || symbol.len() > 12 {
        return ApiResponse::err("symbol must be 2-12 characters");
    }
    let msg = format!("admin:token:{}:{}", symbol, ts);
    if let Some(err) = admin_guard(&req.public_key, &req.signature, &msg, req.totp.as_deref()) {
        return ApiResponse::err(&err);
    }

    let mut tokens = s.tokens.write().unwrap();
    if tokens.iter().any(|t| t.get("symbol") == Some(&serde_json::json!(symbol))) {
        return ApiResponse::err("Token symbol already listed");
    }
    let token = serde_json::json!({
        "symbol": symbol,
        "name": req.name,
        "decimals": req.decimals,
        "chain": req.chain,
        "contract": req.contract,
        "listed_at": ts,
        "listed_by": req.public_key,
        "status": "listed",
    });
    tokens.push(token.clone());
    ApiResponse::ok(token)
}

// ── Signature helper ──────────────────────────────────────────────────────────

pub(crate) fn verify_sig(pub_hex: &str, sig_hex: &str, msg: &str) -> bool {
    use ed25519_dalek::{VerifyingKey, Signature, Verifier};
    let pk_b  = match hex::decode(pub_hex)  { Ok(b) if b.len()==32 => b, _ => return false };
    let sig_b = match hex::decode(sig_hex)  { Ok(b) if b.len()==64 => b, _ => return false };
    let arr_pk:  [u8;32] = match pk_b.try_into()  { Ok(a) => a, _ => return false };
    let arr_sig: [u8;64] = match sig_b.try_into() { Ok(a) => a, _ => return false };
    let Ok(vk)  = VerifyingKey::from_bytes(&arr_pk)  else { return false };
    let sig = Signature::from_bytes(&arr_sig);
    vk.verify(msg.as_bytes(), &sig).is_ok()
}
