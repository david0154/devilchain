//! DevilChain GraphQL API
//! ✅ O(1) transaction lookup via tx_index (no full chain scan)
//! ✅ Typed status / blocks / transactions / holders / wallet / coin queries
//! ✅ CORS enabled so browsers and the explorer can query it directly
//! Developed by Nexuzy Lab (nexuzy.in) | Powered by Devil One (devilone.in)

use async_graphql::{
    Schema, Object, SimpleObject, EmptyMutation, EmptySubscription, Context,
    http::GraphiQLSource,
};
use async_graphql_axum::{GraphQLRequest, GraphQLResponse};
use axum::{
    routing::get, Router, response::Html,
    extract::State,
};
use std::sync::{Arc, RwLock};
use tower_http::cors::{Any, CorsLayer};
use crate::blockchain::Blockchain;
use crate::tokenomics::{DECIMALS, MIN_GAS_FEE};
use crate::consensus::ValidatorRegistry;

fn network_mode() -> String {
    std::env::var("NETWORK_MODE")
        .map(|v| if v.trim().eq_ignore_ascii_case("mainnet") { "mainnet".into() } else { "testnet".into() })
        .unwrap_or_else(|_| "testnet".into())
}

#[derive(SimpleObject, Clone)]
struct GqlStatus {
    chain_id:     String,
    network_mode: String,
    chain_name:   String,
    height:       i64,
    total_txs:    i64,
    circulating:  String,
    circulating_dvc: f64,
    symbol:       String,
    decimals:     i32,
    min_stake:    String,
    min_gas_fee:  String,
}

#[derive(SimpleObject, Clone)]
struct GqlBlock {
    height:        i64,
    block_hash:    String,
    previous_hash: String,
    timestamp:     i64,
    validator:     String,
    tx_count:      i32,
    block_reward:  String,
    total_fees:    String,
    ai_score:      i32,
}

#[derive(SimpleObject, Clone)]
struct GqlTx {
    tx_hash:   String,
    from:      String,
    to:        String,
    amount:    String,   // µDVC as string (avoids i64 overflow)
    gas_fee:   String,
    nonce:     i64,
    timestamp: i64,
}

#[derive(SimpleObject, Clone)]
struct GqlHolder {
    rank:        i32,
    address:     String,
    balance:     String,
    balance_dvc: f64,
}

#[derive(SimpleObject, Clone)]
struct GqlWallet {
    address:     String,
    balance:     String,
    balance_dvc: f64,
    nonce:       i64,
    tx_count:    i64,
}

#[derive(SimpleObject, Clone)]
struct GqlCoin {
    name:        String,
    symbol:      String,
    decimals:    i32,
    min_gas_fee: String,
    min_stake:   String,
    total_supply: String,
}

fn block_to_gql(b: &crate::blockchain::Block) -> GqlBlock {
    GqlBlock {
        height:        b.height as i64,
        block_hash:    b.block_hash.clone(),
        previous_hash: b.previous_hash.clone(),
        timestamp:     b.timestamp as i64,
        validator:     b.validator.clone(),
        tx_count:      b.transactions.len() as i32,
        block_reward:  b.block_reward.to_string(),
        total_fees:    b.total_fees.to_string(),
        ai_score:      b.ai_score as i32,
    }
}

fn tx_to_gql(tx: &crate::blockchain::Transaction) -> GqlTx {
    GqlTx {
        tx_hash:   tx.tx_hash.clone(),
        from:      tx.from.clone(),
        to:        tx.to.clone(),
        amount:    tx.amount.to_string(),
        gas_fee:   tx.gas_fee.to_string(),
        nonce:     tx.nonce as i64,
        timestamp: tx.timestamp as i64,
    }
}

struct QueryRoot;

#[Object]
impl QueryRoot {
    /// Network + chain snapshot (was a string in 1.0 — now typed).
    async fn status(&self, ctx: &Context<'_>) -> GqlStatus {
        let bc = ctx.data::<Arc<RwLock<Blockchain>>>().unwrap().read().unwrap();
        GqlStatus {
            chain_id:        if network_mode() == "mainnet" { "devl-mainnet-1" } else { "devl-testnet-1" }.into(),
            network_mode:    network_mode(),
            chain_name:      std::env::var("CHAIN_NAME").unwrap_or_else(|_| "DevilChain".into()),
            height:          bc.height() as i64,
            total_txs:       bc.tx_index.len() as i64,
            circulating:     bc.supply.circulating().to_string(),
            circulating_dvc: bc.supply.circulating() as f64 / DECIMALS as f64,
            symbol:          "DVC".into(),
            decimals:        DECIMALS as i32,
            min_stake:       ValidatorRegistry::MIN_STAKE.to_string(),
            min_gas_fee:     MIN_GAS_FEE.to_string(),
        }
    }

    async fn chain_id(&self) -> String {
        if network_mode() == "mainnet" { "devl-mainnet-1".into() } else { "devl-testnet-1".into() }
    }

    async fn height(&self, ctx: &Context<'_>) -> i64 {
        ctx.data::<Arc<RwLock<Blockchain>>>().unwrap().read().unwrap().height() as i64
    }

    async fn block(&self, ctx: &Context<'_>, height: i64) -> Option<GqlBlock> {
        let bc = ctx.data::<Arc<RwLock<Blockchain>>>().unwrap().read().unwrap();
        bc.chain.get(height as usize).map(block_to_gql)
    }

    async fn latest_block(&self, ctx: &Context<'_>) -> Option<GqlBlock> {
        let bc = ctx.data::<Arc<RwLock<Blockchain>>>().unwrap().read().unwrap();
        bc.latest_block().map(block_to_gql)
    }

    /// Newest blocks, newest first.
    async fn blocks(&self, ctx: &Context<'_>, limit: Option<i32>) -> Vec<GqlBlock> {
        let n = limit.unwrap_or(10).clamp(1, 100) as usize;
        let bc = ctx.data::<Arc<RwLock<Blockchain>>>().unwrap().read().unwrap();
        bc.chain.iter().rev().take(n).map(block_to_gql).collect()
    }

    /// ✅ O(1) — uses tx_index HashMap, no chain scan
    async fn transaction(&self, ctx: &Context<'_>, hash: String) -> Option<GqlTx> {
        let bc = ctx.data::<Arc<RwLock<Blockchain>>>().unwrap().read().unwrap();
        bc.get_transaction(&hash).map(tx_to_gql)
    }

    /// Newest transactions (mined blocks + treasury payouts), newest first.
    async fn transactions(&self, ctx: &Context<'_>, limit: Option<i32>) -> Vec<GqlTx> {
        let n = limit.unwrap_or(10).clamp(1, 100) as usize;
        let bc = ctx.data::<Arc<RwLock<Blockchain>>>().unwrap().read().unwrap();
        let mut all: Vec<&crate::blockchain::Transaction> = bc.tx_index.keys()
            .filter_map(|h| bc.get_transaction(h))
            .collect();
        all.extend(bc.internal_txs.iter());
        all.sort_by(|a, b| b.timestamp.cmp(&a.timestamp));
        all.into_iter().take(n).map(tx_to_gql).collect()
    }

    async fn holders(&self, ctx: &Context<'_>, limit: Option<i32>) -> Vec<GqlHolder> {
        let n = limit.unwrap_or(25).clamp(1, 200) as usize;
        let bc = ctx.data::<Arc<RwLock<Blockchain>>>().unwrap().read().unwrap();
        bc.ledger.top_balances(n)
            .into_iter()
            .enumerate()
            .map(|(i, (address, balance))| GqlHolder {
                rank:        (i + 1) as i32,
                address,
                balance:     balance.to_string(),
                balance_dvc: balance as f64 / DECIMALS as f64,
            })
            .collect()
    }

    async fn wallet(&self, ctx: &Context<'_>, address: String) -> GqlWallet {
        let bc = ctx.data::<Arc<RwLock<Blockchain>>>().unwrap().read().unwrap();
        let balance = bc.ledger.balance(&address);
        let nonce   = bc.ledger.nonce(&address);
        let tx_count = bc.tx_index.keys()
            .filter_map(|h| bc.get_transaction(h))
            .filter(|tx| tx.from == address || tx.to == address)
            .count()
            + bc.internal_txs.iter()
                .filter(|tx| tx.from == address || tx.to == address)
                .count();
        GqlWallet {
            address,
            balance:     balance.to_string(),
            balance_dvc: balance as f64 / DECIMALS as f64,
            nonce:       nonce as i64,
            tx_count:    tx_count as i64,
        }
    }

    async fn coin(&self) -> GqlCoin {
        GqlCoin {
            name:         "DevilCoin".into(),
            symbol:       "DVC".into(),
            decimals:     DECIMALS as i32,
            min_gas_fee:  MIN_GAS_FEE.to_string(),
            min_stake:    ValidatorRegistry::MIN_STAKE.to_string(),
            total_supply: (1_000_000_000u128 * DECIMALS as u128).to_string(),
        }
    }
}

pub type DevilSchema = Schema<QueryRoot, EmptyMutation, EmptySubscription>;

pub async fn start_graphql_server(
    blockchain: Arc<RwLock<Blockchain>>
) -> Result<(), String> {
    let port = std::env::var("GRAPHQL_PORT")
        .ok().and_then(|s| s.parse::<u16>().ok()).unwrap_or(8546);

    let schema = Schema::build(QueryRoot, EmptyMutation, EmptySubscription)
        .data(blockchain)
        .finish();

    let app = Router::new()
        .route("/graphql",   get(graphiql).post(graphql_handler))
        .route("/health", get(|| async { "ok" }))
        .layer(CorsLayer::new().allow_origin(Any).allow_methods(Any).allow_headers(Any))
        .with_state(schema);

    let listener = tokio::net::TcpListener::bind(format!("0.0.0.0:{}", port))
        .await.map_err(|e| e.to_string())?;
    log::info!("GraphQL on 0.0.0.0:{}", port);
    axum::serve(listener, app).await.map_err(|e| e.to_string())
}

async fn graphiql() -> Html<String> {
    Html(GraphiQLSource::build().endpoint("/graphql").finish())
}

async fn graphql_handler(
    State(schema): State<DevilSchema>,
    req: GraphQLRequest,
) -> GraphQLResponse {
    schema.execute(req.into_inner()).await.into()
}
