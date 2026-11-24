//! DevilStorage HTTP node — content-addressed files + queryable records.
//!
//! Port:  PORT (default 8548)   Data: STORAGE_PATH (default /data/devil-storage)
//!
//! Files:    POST /store                        GET /retrieve/{cid}
//! Records:  POST /records                      GET /records/{collection}
//!           GET  /records/{collection}/{id}
//! Health:   GET  /stats                        GET /health
//!
//! "Records" are small JSON documents (social posts, chat messages, wallet
//! profiles, validator notes) persisted in one JSON file. It is deliberately
//! simple: an append-only list with per-collection filtering, no consensus.
//!
//! Developed by Nexuzy Lab (nexuzy.in) | Powered by Devil One (devilone.in)

use axum::{
    routing::{get, post},
    extract::{Path, Query, State},
    Json, Router,
};
use devil_storage::DevilStorageNode;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::PathBuf;
use std::sync::Arc;
use tokio::sync::RwLock;

/// Collections the API accepts — keeps unauthenticated spam bounded.
const COLLECTIONS: [&str; 4] = ["social", "chat", "profile", "validator"];
const MAX_RECORDS: usize = 5_000;
const MAX_DATA_BYTES: usize = 16 * 1024;

#[derive(Deserialize)]
struct StoreReq {
    data_b64: String,
    file_name: String,
    owner: String,
    #[serde(default)]
    is_public: bool,
}

#[derive(Deserialize)]
struct RecordReq {
    collection: String,
    owner: String,
    data: serde_json::Value,
}

#[derive(Serialize, Deserialize, Clone)]
struct Record {
    id: String,
    collection: String,
    owner: String,
    data: serde_json::Value,
    created_at: u64,
}

#[derive(Deserialize)]
struct ListQuery {
    #[serde(default)]
    limit: Option<usize>,
    /// chat: only messages between these two addresses
    #[serde(default)]
    a: Option<String>,
    #[serde(default)]
    b: Option<String>,
    #[serde(default)]
    owner: Option<String>,
}

struct Store {
    node: DevilStorageNode,
    records: Vec<Record>,
    records_path: PathBuf,
}

type AppState = Arc<RwLock<Store>>;

fn now_secs() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn load_records(path: &PathBuf) -> Vec<Record> {
    std::fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str::<Vec<Record>>(&s).ok())
        .unwrap_or_default()
}

fn save_records(path: &PathBuf, records: &[Record]) {
    if let Ok(json) = serde_json::to_string(records) {
        let tmp = path.with_extension("json.tmp");
        if std::fs::write(&tmp, json).is_ok() {
            let _ = std::fs::rename(&tmp, path);
        }
    }
}

// ── Files ────────────────────────────────────────────────────────────────────

async fn store_file(State(s): State<AppState>, Json(req): Json<StoreReq>) -> Json<serde_json::Value> {
    use base64::{engine::general_purpose, Engine as _};
    let data = match general_purpose::STANDARD.decode(&req.data_b64) {
        Ok(d) => d,
        Err(e) => return Json(serde_json::json!({ "success": false, "error": format!("bad base64: {e}") })),
    };
    let mut store = s.write().await;
    match store.node.store(&data, &req.file_name, &req.owner, req.is_public) {
        Ok(cid) => Json(serde_json::json!({ "success": true, "cid": cid, "size": data.len() })),
        Err(e) => Json(serde_json::json!({ "success": false, "error": e.to_string() })),
    }
}

async fn retrieve_file(State(s): State<AppState>, Path(cid): Path<String>) -> Json<serde_json::Value> {
    use base64::{engine::general_purpose, Engine as _};
    let store = s.read().await;
    match store.node.retrieve(&cid) {
        Ok(data) => Json(serde_json::json!({
            "cid": cid,
            "size": data.len(),
            "data_b64": general_purpose::STANDARD.encode(&data),
        })),
        Err(e) => Json(serde_json::json!({ "error": e.to_string() })),
    }
}

// ── Records ──────────────────────────────────────────────────────────────────

async fn create_record(State(s): State<AppState>, Json(req): Json<RecordReq>) -> Json<serde_json::Value> {
    if !COLLECTIONS.contains(&req.collection.as_str()) {
        return Json(serde_json::json!({
            "success": false,
            "error": format!("unknown collection '{}' (allowed: {:?})", req.collection, COLLECTIONS),
        }));
    }
    let encoded = match serde_json::to_vec(&req.data) {
        Ok(v) => v,
        Err(e) => return Json(serde_json::json!({ "success": false, "error": e.to_string() })),
    };
    if encoded.len() > MAX_DATA_BYTES {
        return Json(serde_json::json!({
            "success": false,
            "error": format!("record too large ({} > {} bytes)", encoded.len(), MAX_DATA_BYTES),
        }));
    }

    let created_at = now_secs();
    let id = {
        let mut h = Sha256::new();
        h.update(req.collection.as_bytes());
        h.update(req.owner.as_bytes());
        h.update(created_at.to_string().as_bytes());
        h.update(&encoded);
        hex::encode(&h.finalize()[..16])
    };
    let record = Record {
        id: id.clone(),
        collection: req.collection,
        owner: req.owner,
        data: req.data,
        created_at,
    };

    let mut store = s.write().await;
    store.records.push(record.clone());
    if store.records.len() > MAX_RECORDS {
        let drop_n = store.records.len() - MAX_RECORDS;
        store.records.drain(0..drop_n);
    }
    save_records(&store.records_path, &store.records);

    Json(serde_json::json!({ "success": true, "id": id, "record": record }))
}

async fn list_records(
    State(s): State<AppState>,
    Path(collection): Path<String>,
    Query(q): Query<ListQuery>,
) -> Json<serde_json::Value> {
    if !COLLECTIONS.contains(&collection.as_str()) {
        return Json(serde_json::json!({ "success": false, "error": "unknown collection", "records": [] }));
    }
    let limit = q.limit.unwrap_or(50).clamp(1, 200);
    let store = s.read().await;

    let mut list: Vec<&Record> = store
        .records
        .iter()
        .filter(|r| r.collection == collection)
        .filter(|r| q.owner.as_ref().map_or(true, |o| &r.owner == o))
        .filter(|r| match (&q.a, &q.b) {
            (Some(a), Some(b)) => {
                let (f, t) = (
                    r.data.get("from").and_then(|v| v.as_str()),
                    r.data.get("to").and_then(|v| v.as_str()),
                );
                matches!((f, t), (Some(x), Some(y))
                    if (x == a && y == b) || (x == b && y == a))
            }
            _ => true,
        })
        .collect();

    list.sort_by(|x, y| y.created_at.cmp(&x.created_at));
    let records: Vec<Record> = list.into_iter().take(limit).cloned().collect();
    Json(serde_json::json!({ "success": true, "count": records.len(), "records": records }))
}

async fn get_record(
    State(s): State<AppState>,
    Path((collection, id)): Path<(String, String)>,
) -> Json<serde_json::Value> {
    let store = s.read().await;
    match store.records.iter().find(|r| r.collection == collection && r.id == id) {
        Some(r) => Json(serde_json::json!({ "success": true, "record": r })),
        None => Json(serde_json::json!({ "success": false, "error": "record not found" })),
    }
}

// ── Meta ─────────────────────────────────────────────────────────────────────

async fn node_stats(State(s): State<AppState>) -> Json<serde_json::Value> {
    let store = s.read().await;
    let mut stats = store.node.stats();
    if let Some(obj) = stats.as_object_mut() {
        obj.insert("records".to_string(), serde_json::json!(store.records.len()));
    }
    Json(stats)
}

async fn health() -> Json<serde_json::Value> {
    Json(serde_json::json!({ "status": "ok", "service": "DevilStorage" }))
}

#[tokio::main]
async fn main() {
    env_logger::init();

    let port: u16 = std::env::var("PORT").ok().and_then(|p| p.parse().ok()).unwrap_or(8548);
    let path = std::env::var("STORAGE_PATH").unwrap_or_else(|_| "/data/devil-storage".into());
    let capacity_gb: u64 = std::env::var("CAPACITY_GB").ok().and_then(|p| p.parse().ok()).unwrap_or(100);
    let node_addr = std::env::var("NODE_ADDR").unwrap_or_else(|_| "db1xstorage001".into());

    if let Err(e) = std::fs::create_dir_all(&path) {
        eprintln!("cannot create storage directory {}: {}", path, e);
        std::process::exit(1);
    }

    let records_path = PathBuf::from(&path).join("records.json");
    let records = load_records(&records_path);
    log::info!("[Records] loaded {} record(s) from {:?}", records.len(), records_path);

    let state: AppState = Arc::new(RwLock::new(Store {
        node: DevilStorageNode::new(&node_addr, &path, capacity_gb),
        records,
        records_path,
    }));

    let app = Router::new()
        .route("/store", post(store_file))
        // axum 0.7 path params use the ':name' syntax
        .route("/retrieve/:cid", get(retrieve_file))
        .route("/records", post(create_record))
        .route("/records/:collection", get(list_records))
        .route("/records/:collection/:id", get(get_record))
        .route("/stats", get(node_stats))
        .route("/health", get(health))
        .with_state(state);

    let listener = match tokio::net::TcpListener::bind(format!("0.0.0.0:{}", port)).await {
        Ok(l) => l,
        Err(e) => {
            eprintln!("cannot bind 0.0.0.0:{}: {}", port, e);
            std::process::exit(1);
        }
    };
    log::info!("DevilStorage Node on :{} (data: {})", port, path);
    if let Err(e) = axum::serve(listener, app).await {
        eprintln!("server error: {}", e);
        std::process::exit(1);
    }
}
