//! DevilChain Node — fully supervised async tasks
//! ✅ No blocking calls in async context
//! ✅ All services independently restart on error
//! ✅ One shared ValidatorRegistry (API + consensus see the same set)
//! ✅ Chain state persisted to sled at DEVIL_DB_PATH (default /data/chain)
//! Developed by Nexuzy Lab (nexuzy.in) | Powered by Devil One (devilone.in)

use std::sync::{Arc, RwLock};
use tokio::signal;

mod ai;
mod api;
mod blockchain;
mod consensus;
mod dao;
mod graphql;
mod mempool;
mod mining;
mod network;
mod storage;
mod tokenomics;
mod wallet;

use blockchain::Blockchain;
use consensus::{DHPConsensus, Validator, ValidatorRegistry};
use dao::DaoGovernance;
use mempool::Mempool;
use storage::BlockStore;
use tokenomics::MINING_POOL_WALLET;

fn env_u16(key: &str, default: u16) -> u16 {
    std::env::var(key).ok().and_then(|s| s.parse().ok()).unwrap_or(default)
}

fn env_bool(key: &str, default: bool) -> bool {
    match std::env::var(key) {
        Ok(v) => !matches!(v.trim().to_ascii_lowercase().as_str(), "0" | "false" | "no" | "off"),
        Err(_) => default,
    }
}

#[tokio::main]
async fn main() {
    env_logger::Builder::from_env(
        env_logger::Env::default().default_filter_or(std::env::var("RUST_LOG").unwrap_or_else(|_| "info".into()))
    ).init();

    println!("  ╔══════════════════════════════════════╗");
    println!("  ║   DevilChain Network — Testnet 2026  ║");
    println!("  ║   nexuzy.in  |  devilone.in        ║");
    println!("  ╚══════════════════════════════════════╝\n");

    // ── Configuration ───────────────────────────────────────────────────────
    let node_port    = env_u16("NODE_PORT", 8545);
    let graphql_port = env_u16("GRAPHQL_PORT", 8546);
    let p2p_port     = env_u16("P2P_PORT", 30303);
    let db_path      = std::env::var("DEVIL_DB_PATH")
        .unwrap_or_else(|_| "/data/chain".to_string());
    let miner_addr   = std::env::var("MINER_ADDR")
        .unwrap_or_else(|_| MINING_POOL_WALLET.to_string());
    let mining_on    = env_bool("MINING_ENABLED", true);
    let stake: u128  = std::env::var("MINER_STAKE")
        .ok().and_then(|s| s.parse::<u128>().ok())
        .unwrap_or(500 * 1_000_000)               // 500 DVC
        .max(ValidatorRegistry::MIN_STAKE);       // never below the 100 DVC minimum

    // ── Persistence ─────────────────────────────────────────────────────────
    let store = Arc::new(match BlockStore::open(&db_path) {
        Ok(s) => {
            log::info!("[Storage] sled database: {}", db_path);
            s
        }
        Err(e) => {
            log::warn!(
                "[Storage] cannot open {} ({}), falling back to ./devilchain-data",
                db_path, e
            );
            BlockStore::open("./devilchain-data").expect("cannot open fallback storage")
        }
    });

    // ── Shared state ────────────────────────────────────────────────────────
    let blockchain = Arc::new(RwLock::new(Blockchain::load_or_default(&store)));
    let mempool    = Arc::new(RwLock::new(Mempool::new(500)));
    let dao        = Arc::new(RwLock::new(DaoGovernance::default()));

    // ── Consensus + shared validator registry ───────────────────────────────
    let consensus_obj = DHPConsensus::default();
    {
        let mut reg = consensus_obj.validators.write().unwrap();
        if !reg.is_eligible(&miner_addr) {
            reg.register(Validator {
                address:         miner_addr.clone(),
                stake,
                reputation:      70,
                blocks_produced: 0,
                earned:          0,
                active:          true,
            }).expect("miner registration with MIN_STAKE must succeed");
            log::info!("Registered miner {} with stake {} µDVC", miner_addr, stake);
        }
    }
    let validators: Arc<RwLock<ValidatorRegistry>> =
        Arc::clone(&consensus_obj.validators);
    let consensus = Arc::new(RwLock::new(consensus_obj));

    println!("  Config: node :{} | graphql :{} | p2p :{} | db {}",
             node_port, graphql_port, p2p_port, db_path);

    // ── Supervised tasks (each restarts independently) ───────────────────────

    // Token registry (admin-managed listings) shared with the REST API
    let tokens: Arc<RwLock<Vec<serde_json::Value>>> =
        Arc::new(RwLock::new(Vec::new()));

    // REST API
    let api_task = {
        let (bc, mp, vr, dg, tk) = (
            Arc::clone(&blockchain), Arc::clone(&mempool),
            Arc::clone(&validators), Arc::clone(&dao), Arc::clone(&tokens),
        );
        tokio::spawn(async move {
            loop {
                match api::start_api_server(
                    Arc::clone(&bc), Arc::clone(&mp),
                    Arc::clone(&vr), Arc::clone(&dg), Arc::clone(&tk),
                ).await {
                    Ok(())  => {}
                    Err(e)  => log::error!("[API] Error: {} — restarting in 2s", e),
                }
                tokio::time::sleep(std::time::Duration::from_secs(2)).await;
            }
        })
    };

    // GraphQL
    let gql_task = {
        let bc = Arc::clone(&blockchain);
        tokio::spawn(async move {
            loop {
                match graphql::start_graphql_server(Arc::clone(&bc)).await {
                    Ok(())  => {}
                    Err(e)  => log::error!("[GQL] Error: {} — restarting in 2s", e),
                }
                tokio::time::sleep(std::time::Duration::from_secs(2)).await;
            }
        })
    };

    // P2P gossip / sync
    let net_task = {
        let bc = Arc::clone(&blockchain);
        let st = Arc::clone(&store);
        tokio::spawn(async move {
            loop {
                match network::start_p2p(Arc::clone(&bc), Arc::clone(&st)).await {
                    Ok(())  => {}
                    Err(e)  => log::error!("[P2P] Error: {} — restarting in 5s", e),
                }
                tokio::time::sleep(std::time::Duration::from_secs(5)).await;
            }
        })
    };

    // Mining (disable on follower nodes with MINING_ENABLED=false)
    let mine_task = if mining_on {
        let (bc, mp, cs, dg, st) = (
            Arc::clone(&blockchain), Arc::clone(&mempool),
            Arc::clone(&consensus),  Arc::clone(&dao),
            Arc::clone(&store),
        );
        Some(tokio::spawn(async move {
            loop {
                match mining::start_mining(
                    Arc::clone(&bc), Arc::clone(&mp),
                    Arc::clone(&cs), Arc::clone(&dg), Arc::clone(&st),
                ).await {
                    Ok(())  => {}
                    Err(e)  => log::error!("[Mining] Error: {} — restarting in 3s", e),
                }
                tokio::time::sleep(std::time::Duration::from_secs(3)).await;
            }
        }))
    } else {
        log::info!("[Mining] disabled (MINING_ENABLED=false)");
        None
    };

    println!("  ✅ All services started");
    println!("  REST    → http://0.0.0.0:{}", node_port);
    println!("  GraphQL → http://0.0.0.0:{}/graphql", graphql_port);
    println!("  Miner   → {} ({})", miner_addr, if mining_on { "mining" } else { "follower" });
    println!();

    // Graceful Ctrl+C shutdown
    signal::ctrl_c().await.expect("Failed to listen for Ctrl+C");
    println!("\n🛑 Shutting down DevilChain node...");
    api_task.abort();
    gql_task.abort();
    net_task.abort();
    if let Some(t) = mine_task { t.abort(); }
    println!("✅ Stopped.");
}
