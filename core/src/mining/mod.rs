//! DevilChain Mining
//! ✅ spawn_blocking in consensus.mine_block — async runtime never blocked
//! ✅ Miner address checked against the shared ValidatorRegistry
//! ✅ Local DevilGuard scoring (no external service required to mine)
//! ✅ Every accepted block is snapshotted to sled (/data/chain)
//! Developed by Nexuzy Lab (nexuzy.in) | Powered by Devil One (devilone.in)

use std::sync::{Arc, RwLock};
use std::time::{SystemTime, UNIX_EPOCH};
use sha2::{Digest, Sha256};

use crate::blockchain::{Block, Blockchain};
use crate::consensus::DHPConsensus;
use crate::dao::DaoGovernance;
use crate::mempool::Mempool;
use crate::storage::BlockStore;
use crate::tokenomics::{block_reward_at, MINING_POOL_WALLET};

pub async fn start_mining(
    blockchain: Arc<RwLock<Blockchain>>,
    mempool:    Arc<RwLock<Mempool>>,
    consensus:  Arc<RwLock<DHPConsensus>>,
    dao:        Arc<RwLock<DaoGovernance>>,
    store:      Arc<BlockStore>,
) -> Result<(), String> {
    let miner_addr = std::env::var("MINER_ADDR")
        .unwrap_or_else(|_| MINING_POOL_WALLET.to_string());
    let interval_secs: u64 = std::env::var("BLOCK_TIME")
        .ok().and_then(|s| s.parse().ok()).unwrap_or(3);

    log::info!("[Mining] Miner address: {}", miner_addr);

    // ✅ Verify the miner is registered before mining (open-mining on testnet)
    {
        let cs  = consensus.read().map_err(|e| e.to_string())?;
        let reg = cs.validators.read().map_err(|e| e.to_string())?;
        if !reg.is_eligible(&miner_addr) {
            log::warn!(
                "[Mining] Miner {} has no registered stake — running in open-mining \
                 (testnet) mode.",
                miner_addr
            );
        }
    }

    loop {
        tokio::time::sleep(std::time::Duration::from_secs(interval_secs)).await;

        // ── Gather block ingredients ────────────────────────────────────────
        let (height, prev_hash, difficulty) = {
            let bc = blockchain.read().map_err(|e| e.to_string())?;
            let cs = consensus.read().map_err(|e| e.to_string())?;
            (
                bc.height(),
                bc.latest_block()
                    .map(|b| b.block_hash.clone())
                    .unwrap_or_else(|| "0".repeat(64)),
                cs.difficulty,
            )
        };

        let txs = {
            let mut mp = mempool.write().map_err(|e| e.to_string())?;
            mp.pop_transactions(100)
        };

        // ✅ Verify each TX signature before including it in a block
        let verified_txs: Vec<_> = txs.into_iter()
            .filter(|tx| {
                if tx.is_valid() { true }
                else {
                    log::warn!("[Mining] Dropping invalid TX {} from block", tx.tx_hash);
                    false
                }
            })
            .collect();

        let now = SystemTime::now().duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs()).unwrap_or(0);

        let merkle = Block::compute_merkle_root(&verified_txs);
        let reward = block_reward_at(height);
        let ai_score = crate::ai::score_transactions(&verified_txs);

        let dao_sig = {
            let dao = dao.read().map_err(|e| e.to_string())?;
            build_dao_signature(height, &prev_hash, dao.proposal_count())
        };

        let candidate = Block {
            height,
            timestamp:     now,
            previous_hash: prev_hash,
            block_hash:    String::new(),
            merkle_root:   merkle,
            transactions:  verified_txs,
            validator:     miner_addr.clone(),
            nonce:         0,
            difficulty,
            block_reward:  reward,
            total_fees:    0,
            ai_score,
            dao_signature: dao_sig,
        };

        // ✅ Clone the handle so no RwLock guard is held across the .await
        //    (mine_block itself runs the PoW loop in spawn_blocking).
        let cs = {
            let guard = consensus.read().map_err(|e| e.to_string())?;
            guard.clone()
        };
        let mined = cs.mine_block(candidate).await;

        let mut bc = blockchain.write().map_err(|e| e.to_string())?;
        match bc.add_block(mined) {
            Ok(()) => {
                let h = bc.height() - 1;

                // ✅ Append the block (cheap) and snapshot the full state every
                //    STATE_SNAPSHOT_EVERY blocks (default 20). Writing the whole
                //    chain on every block gets slower as the chain grows, so this
                //    keeps I/O and CPU flat on a low-RAM node.
                if let Some(block) = bc.chain.last() {
                    if let Err(e) = store.save_block(block) {
                        log::warn!("[Storage] Block #{} write failed: {}", h, e);
                    }
                }
                let snapshot_every: u64 = std::env::var("STATE_SNAPSHOT_EVERY")
                    .ok().and_then(|v| v.parse().ok()).unwrap_or(20).max(1);
                if h % snapshot_every == 0 || h == 1 {
                    if let Err(e) = store.save_state(&bc) {
                        log::warn!("[Storage] Snapshot at block #{} failed: {}", h, e);
                    }
                }

                let bal = bc.ledger.balance(&miner_addr);
                println!(
                    "\x1b[32m✅ Block #{} mined | validator: {} | balance: {} µDVC\x1b[0m",
                    h, miner_addr, bal
                );
                // Lifetime earnings = block subsidy + validator share of gas fees
                // (read from the stored block — add_block fills total_fees)
                let earned = bc.chain.last()
                    .map(|b| b.block_reward + b.total_fees * crate::tokenomics::FEE_MINER_PCT / 100)
                    .unwrap_or(0);
                drop(bc);

                dao.write().map_err(|e| e.to_string())?.tally_all(h);
                let cs = consensus.write().map_err(|e| e.to_string())?;
                {
                    let mut reg = cs.validators.write().map_err(|e| e.to_string())?;
                    reg.reward_validator(&miner_addr);
                    reg.record_earning(&miner_addr, earned);
                }
            }
            Err(e) => log::warn!("[Mining] Block #{} rejected: {}", height, e),
        }
    }
}

/// Deterministic DAO sig: SHA-256(dao:{height}:{prev}:{proposals})[0..16]
fn build_dao_signature(height: u64, prev_hash: &str, proposals: u64) -> String {
    let payload = format!("dao:{}:{}:{}", height, prev_hash, proposals);
    hex::encode(&Sha256::digest(payload.as_bytes())[..16])
}
