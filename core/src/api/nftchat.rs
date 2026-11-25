//! NFTs and chat, recorded in chain state.
//!
//! NFT ownership and marketplace listings live in the persisted chain snapshot,
//! so they survive restarts without an external database. Chat messages are
//! appended to the same snapshot and are queried by room.

use axum::{
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
    Json,
};
use serde::Deserialize;
use serde_json::json;
use sha2::{Digest, Sha256};

use super::{verify_sig, ApiResponse, AppState};
use crate::blockchain::{ChatMessage, Nft};
use crate::tokenomics::{DEV_WALLET, MIN_GAS_FEE};

const MAX_SKEW: u64 = 600;

fn now() -> u64 { crate::wallet::now_secs() }

fn addr_from_pk(pk_hex: &str) -> Option<String> {
    let pk = hex::decode(pk_hex).ok()?;
    if pk.len() != 32 { return None; }
    Some(format!("db1x{}", &hex::encode(Sha256::digest(&pk))[..32]))
}

fn hex_sha256(text: &str) -> String {
    hex::encode(Sha256::digest(text.as_bytes()))
}

fn fresh(ts: u64) -> bool {
    now().abs_diff(ts) <= MAX_SKEW
}

// ── NFTs ─────────────────────────────────────────────────────────────────────

#[derive(Deserialize)]
pub struct NftMintRequest {
    pub name: String,
    #[serde(default)] pub description: String,
    pub uri: String,
    #[serde(default)] pub collection: String,
    pub timestamp: Option<u64>,
    pub public_key: String,
    pub signature: String,
}

#[derive(Deserialize)]
pub struct NftIdRequest {
    pub id: String,
    pub timestamp: Option<u64>,
    pub public_key: String,
    pub signature: String,
}

#[derive(Deserialize)]
pub struct NftListRequest {
    pub id: String,
    pub price: u128,           // µDVC, 0 removes the listing
    pub timestamp: Option<u64>,
    pub public_key: String,
    pub signature: String,
}

#[derive(Deserialize)]
pub struct NftTransferRequest {
    pub id: String,
    pub to: String,
    pub timestamp: Option<u64>,
    pub public_key: String,
    pub signature: String,
}

#[derive(Deserialize)]
pub struct LimitOnly {
    pub limit: Option<usize>,
}
impl LimitOnly {
    fn cap(&self) -> usize { self.limit.unwrap_or(50).clamp(1, 200) }
}

fn nft_json(n: &Nft) -> serde_json::Value {
    json!({
        "id": n.id, "name": n.name, "description": n.description, "uri": n.uri,
        "collection": n.collection, "owner": n.owner, "creator": n.creator,
        "minted_at": n.minted_at, "minted_height": n.minted_height,
        "price": n.price, "price_dvc": n.price as f64 / 1_000_000.0,
        "for_sale": n.price > 0, "transfers": n.transfers,
    })
}

/// `GET /api/nft?limit=` — newest NFTs.
pub async fn list_nfts(
    State(s): State<AppState>, Query(q): Query<LimitOnly>,
) -> (StatusCode, Json<ApiResponse<serde_json::Value>>) {
    let bc = s.blockchain.read().unwrap();
    let rows: Vec<_> = bc.nfts.iter().rev().take(q.cap()).map(nft_json).collect();
    ApiResponse::ok(json!({ "nfts": rows, "count": rows.len(), "total": bc.nfts.len() }))
}

/// `GET /api/nft/market` — NFTs with an asking price, cheapest first.
pub async fn nft_market(
    State(s): State<AppState>, Query(q): Query<LimitOnly>,
) -> (StatusCode, Json<ApiResponse<serde_json::Value>>) {
    let bc = s.blockchain.read().unwrap();
    let mut rows: Vec<&Nft> = bc.nfts.iter().filter(|n| n.price > 0).collect();
    rows.sort_by_key(|n| n.price);
    let out: Vec<_> = rows.into_iter().take(q.cap()).map(nft_json).collect();
    ApiResponse::ok(json!({ "listings": out, "count": out.len() }))
}

pub async fn get_nft(
    State(s): State<AppState>, Path(id): Path<String>,
) -> (StatusCode, Json<ApiResponse<serde_json::Value>>) {
    let bc = s.blockchain.read().unwrap();
    match bc.nfts.iter().find(|n| n.id == id) {
        Some(n) => ApiResponse::ok(nft_json(n)),
        None => ApiResponse::err("NFT not found"),
    }
}

pub async fn nfts_of(
    State(s): State<AppState>, Path(address): Path<String>,
) -> (StatusCode, Json<ApiResponse<serde_json::Value>>) {
    let bc = s.blockchain.read().unwrap();
    let rows: Vec<_> = bc.nfts.iter()
        .filter(|n| n.owner == address || n.creator == address)
        .map(nft_json)
        .collect();
    ApiResponse::ok(json!({ "address": address, "nfts": rows, "count": rows.len() }))
}

/// Signed `nft:mint:{name}:{uri}:{timestamp}`
pub async fn mint_nft(
    State(s): State<AppState>, Json(req): Json<NftMintRequest>,
) -> (StatusCode, Json<ApiResponse<serde_json::Value>>) {
    let name = req.name.trim().to_string();
    let uri = req.uri.trim().to_string();
    if name.is_empty() || name.len() > 80 { return ApiResponse::err("name must be 1-80 characters"); }
    if uri.is_empty() || uri.len() > 400 { return ApiResponse::err("uri must be 1-400 characters"); }

    let ts = req.timestamp.unwrap_or_else(now);
    if !fresh(ts) { return ApiResponse::err("Timestamp outside the ±600s window"); }
    let msg = format!("nft:mint:{}:{}:{}", name, uri, ts);
    if !verify_sig(&req.public_key, &req.signature, &msg) {
        return ApiResponse::err("Invalid signature");
    }
    let creator = match addr_from_pk(&req.public_key) {
        Some(a) => a,
        None => return ApiResponse::err("Bad public key"),
    };

    let mut bc = s.blockchain.write().unwrap();
    let height = bc.height();
    let id = format!("nft_{}", &hex_sha256(&format!("{}:{}:{}:{}", creator, name, uri, ts))[..24]);
    if bc.nfts.iter().any(|n| n.id == id) {
        return ApiResponse::err("NFT already exists");
    }
    let nft = Nft {
        id: id.clone(),
        name,
        description: req.description.trim().chars().take(500).collect(),
        uri,
        collection: if req.collection.trim().is_empty() { "DevilChain".into() } else { req.collection.trim().to_string() },
        owner: creator.clone(),
        creator,
        minted_at: ts,
        minted_height: height,
        price: 0,
        transfers: 0,
    };
    let out = nft_json(&nft);
    bc.nfts.push(nft);
    ApiResponse::ok(json!({ "nft": out, "id": id }))
}

/// Signed `nft:list:{id}:{price}:{timestamp}` (owner only)
pub async fn list_nft_for_sale(
    State(s): State<AppState>, Json(req): Json<NftListRequest>,
) -> (StatusCode, Json<ApiResponse<serde_json::Value>>) {
    let ts = req.timestamp.unwrap_or_else(now);
    if !fresh(ts) { return ApiResponse::err("Timestamp outside the ±600s window"); }
    let msg = format!("nft:list:{}:{}:{}", req.id, req.price, ts);
    if !verify_sig(&req.public_key, &req.signature, &msg) {
        return ApiResponse::err("Invalid signature");
    }
    let caller = match addr_from_pk(&req.public_key) { Some(a) => a, None => return ApiResponse::err("Bad public key") };

    let mut bc = s.blockchain.write().unwrap();
    let Some(nft) = bc.nfts.iter_mut().find(|n| n.id == req.id) else {
        return ApiResponse::err("NFT not found");
    };
    if nft.owner != caller { return ApiResponse::err("Only the owner can list this NFT"); }
    nft.price = req.price;
    let out = nft_json(nft);
    ApiResponse::ok(json!({ "nft": out, "listed": req.price > 0 }))
}

/// Signed `nft:transfer:{id}:{to}:{timestamp}` (owner only, free transfer)
pub async fn transfer_nft(
    State(s): State<AppState>, Json(req): Json<NftTransferRequest>,
) -> (StatusCode, Json<ApiResponse<serde_json::Value>>) {
    let to = req.to.trim().to_string();
    if !to.starts_with("db1x") || to.len() < 12 { return ApiResponse::err("Invalid destination address"); }
    let ts = req.timestamp.unwrap_or_else(now);
    if !fresh(ts) { return ApiResponse::err("Timestamp outside the ±600s window"); }
    let msg = format!("nft:transfer:{}:{}:{}", req.id, to, ts);
    if !verify_sig(&req.public_key, &req.signature, &msg) { return ApiResponse::err("Invalid signature"); }
    let caller = match addr_from_pk(&req.public_key) { Some(a) => a, None => return ApiResponse::err("Bad public key") };

    let mut bc = s.blockchain.write().unwrap();
    let Some(nft) = bc.nfts.iter_mut().find(|n| n.id == req.id) else {
        return ApiResponse::err("NFT not found");
    };
    if nft.owner != caller { return ApiResponse::err("Only the owner can transfer this NFT"); }
    nft.owner = to;
    nft.price = 0;
    nft.transfers += 1;
    let out = nft_json(nft);
    ApiResponse::ok(json!({ "nft": out }))
}

/// Signed `nft:buy:{id}:{timestamp}` — pays the asking price in DVC plus gas.
pub async fn buy_nft(
    State(s): State<AppState>, Json(req): Json<NftIdRequest>,
) -> (StatusCode, Json<ApiResponse<serde_json::Value>>) {
    let ts = req.timestamp.unwrap_or_else(now);
    if !fresh(ts) { return ApiResponse::err("Timestamp outside the ±600s window"); }
    let msg = format!("nft:buy:{}:{}", req.id, ts);
    if !verify_sig(&req.public_key, &req.signature, &msg) { return ApiResponse::err("Invalid signature"); }
    let buyer = match addr_from_pk(&req.public_key) { Some(a) => a, None => return ApiResponse::err("Bad public key") };

    let mut bc = s.blockchain.write().unwrap();
    let (price, seller) = match bc.nfts.iter().find(|n| n.id == req.id) {
        Some(n) if n.price > 0 => (n.price, n.owner.clone()),
        Some(_) => return ApiResponse::err("This NFT is not for sale"),
        None => return ApiResponse::err("NFT not found"),
    };
    if seller == buyer { return ApiResponse::err("You already own this NFT"); }
    let cost = match price.checked_add(MIN_GAS_FEE) { Some(c) => c, None => return ApiResponse::err("Price overflow") };
    if bc.ledger.balance(&buyer) < cost {
        return ApiResponse::err("Insufficient balance for price + gas");
    }
    bc.ledger.debit(&buyer, price);
    bc.ledger.credit(&seller, price);
    bc.ledger.debit(&buyer, MIN_GAS_FEE);
    bc.ledger.credit(DEV_WALLET, MIN_GAS_FEE);

    let nft = bc.nfts.iter_mut().find(|n| n.id == req.id).unwrap();
    nft.owner = buyer.clone();
    nft.price = 0;
    nft.transfers += 1;
    let out = nft_json(nft);
    ApiResponse::ok(json!({
        "nft": out, "buyer": buyer, "seller": seller,
        "paid": price, "gas_fee": MIN_GAS_FEE,
        "balance": bc.ledger.balance(&buyer),
    }))
}

// ── Chat ─────────────────────────────────────────────────────────────────────

#[derive(Deserialize)]
pub struct ChatPostRequest {
    pub room: String,
    pub text: String,
    #[serde(default)] pub to: String,
    pub timestamp: Option<u64>,
    pub public_key: String,
    pub signature: String,
}

#[derive(Deserialize)]
pub struct ChatRelayRequest {
    pub room: String,
    pub from: String,
    pub text: String,
    #[serde(default)] pub to: String,
}

#[derive(Deserialize)]
pub struct ChatQuery {
    pub room: String,
    pub limit: Option<usize>,
}

fn chat_json(m: &ChatMessage) -> serde_json::Value {
    json!({
        "id": m.id, "room": m.room, "from": m.from, "to": m.to,
        "text": m.text, "timestamp": m.timestamp, "height": m.height,
    })
}

fn valid_room(room: &str) -> bool {
    !room.is_empty()
        && room.len() <= 120
        && room.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, ':' | '_' | '-' | '.'))
}

fn push_message(bc: &mut crate::blockchain::Blockchain, room: String, from: String,
                to: String, text: String, signature: String, public_key: String) -> serde_json::Value {
    let ts = now();
    let height = bc.height();
    let id = format!("msg_{}", &hex_sha256(&format!("{}:{}:{}:{}", from, room, text, ts))[..24]);
    let msg = ChatMessage { id: id.clone(), room, from, to, text, timestamp: ts, height, signature, public_key };
    let out = chat_json(&msg);
    bc.chat.push(msg);
    bc.trim_history();
    out
}

/// `POST /api/chat/messages` — wallet-signed message.
/// Signature payload: `chat:{room}:{sha256(text)}:{timestamp}`
pub async fn post_chat(
    State(s): State<AppState>, Json(req): Json<ChatPostRequest>,
) -> (StatusCode, Json<ApiResponse<serde_json::Value>>) {
    let room = req.room.trim().to_string();
    let text = req.text.trim().to_string();
    if !valid_room(&room) { return ApiResponse::err("Invalid room (a-z, 0-9, : _ - .; max 120)"); }
    if text.is_empty() || text.len() > 2000 { return ApiResponse::err("text must be 1-2000 characters"); }
    let ts = req.timestamp.unwrap_or_else(now);
    if !fresh(ts) { return ApiResponse::err("Timestamp outside the ±600s window"); }

    let msg = format!("chat:{}:{}:{}", room, hex_sha256(&text), ts);
    if !verify_sig(&req.public_key, &req.signature, &msg) {
        return ApiResponse::err("Invalid signature");
    }
    let from = match addr_from_pk(&req.public_key) { Some(a) => a, None => return ApiResponse::err("Bad public key") };

    let mut bc = s.blockchain.write().unwrap();
    let out = push_message(&mut bc, room, from, req.to, text, req.signature, req.public_key);
    ApiResponse::ok(json!({ "message": out }))
}

/// `POST /api/chat/relay` — used by DevilChat/DevilSocial after they have
/// verified a wallet session. Protected by the shared `CHAT_RELAY_KEY`.
pub async fn relay_chat(
    State(s): State<AppState>, headers: HeaderMap, Json(req): Json<ChatRelayRequest>,
) -> (StatusCode, Json<ApiResponse<serde_json::Value>>) {
    let expected = std::env::var("CHAT_RELAY_KEY").unwrap_or_default();
    let got = headers.get("x-chat-key").and_then(|v| v.to_str().ok()).unwrap_or("");
    if expected.is_empty() || got != expected {
        return ApiResponse::err("Chat relay is not configured (set CHAT_RELAY_KEY)");
    }
    let room = req.room.trim().to_string();
    let text = req.text.trim().to_string();
    let from = req.from.trim().to_string();
    if !valid_room(&room) { return ApiResponse::err("Invalid room"); }
    if text.is_empty() || text.len() > 2000 { return ApiResponse::err("text must be 1-2000 characters"); }
    if !from.starts_with("db1x") { return ApiResponse::err("Invalid sender"); }

    let mut bc = s.blockchain.write().unwrap();
    let out = push_message(&mut bc, room, from, req.to, text, String::new(), String::new());
    ApiResponse::ok(json!({ "message": out }))
}

/// `GET /api/chat/messages?room=…&limit=200`
pub async fn get_chat(
    State(s): State<AppState>, Query(q): Query<ChatQuery>,
) -> (StatusCode, Json<ApiResponse<serde_json::Value>>) {
    let n = q.limit.unwrap_or(200).clamp(1, 500);
    let bc = s.blockchain.read().unwrap();
    let rows: Vec<_> = bc.chat.iter().filter(|m| m.room == q.room).map(chat_json).collect();
    let start = rows.len().saturating_sub(n);
    let slice = &rows[start..];
    ApiResponse::ok(json!({ "room": q.room, "messages": slice, "count": slice.len() }))
}

/// `GET /api/chat/rooms` — rooms with message counts.
pub async fn chat_rooms(
    State(s): State<AppState>,
) -> (StatusCode, Json<ApiResponse<serde_json::Value>>) {
    use std::collections::HashMap;
    let bc = s.blockchain.read().unwrap();
    let mut counts: HashMap<String, usize> = HashMap::new();
    for m in bc.chat.iter() { *counts.entry(m.room.clone()).or_insert(0) += 1; }
    let mut rooms: Vec<_> = counts.into_iter()
        .map(|(room, count)| json!({ "room": room, "messages": count }))
        .collect();
    rooms.sort_by(|a, b| b["messages"].as_u64().cmp(&a["messages"].as_u64()));
    ApiResponse::ok(json!({ "rooms": rooms, "count": rooms.len() }))
}
