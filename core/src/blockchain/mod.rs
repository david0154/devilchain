//! DevilChain Blockchain Core — burn cap + auto liquidity timelock support

use sha2::{Sha256, Digest};
use serde::{Serialize, Deserialize};
use std::collections::HashMap;
use crate::tokenomics::{
    split_fee_with_state, DEV_WALLET, BURN_ADDRESS, LIQUIDITY_LOCK_VAULT, MARKETING_WALLET,
    SupplyTracker, block_reward_at, MIN_GAS_FEE, DECIMALS, TxType, compute_gas,
};

pub type Amount = u128;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Transaction {
    pub tx_hash: String,
    pub from: String,
    pub to: String,
    pub amount: Amount,
    pub gas_fee: Amount,
    pub nonce: u64,
    pub tx_type: TxType,
    pub data: Option<String>,
    pub signature: String,
    pub public_key: String,
    pub timestamp: u64,
}

impl Transaction {
    pub fn compute_hash(&self) -> String {
        let payload = format!(
            "{}:{}:{}:{}:{}:{}",
            self.from, self.to, self.amount, self.gas_fee,
            self.nonce, self.timestamp
        );
        hex::encode(Sha256::digest(payload.as_bytes()))
    }

    pub fn verify_signature(&self) -> bool {
        use ed25519_dalek::{VerifyingKey, Signature, Verifier};
        let pk = match hex::decode(&self.public_key) { Ok(b) if b.len() == 32 => b, _ => return false };
        let sig = match hex::decode(&self.signature) { Ok(b) if b.len() == 64 => b, _ => return false };
        let arr_pk: [u8; 32] = match pk.try_into() { Ok(a) => a, _ => return false };
        let arr_sig: [u8; 64] = match sig.try_into() { Ok(a) => a, _ => return false };
        let Ok(vk) = VerifyingKey::from_bytes(&arr_pk) else { return false };
        let sg = Signature::from_bytes(&arr_sig);
        vk.verify(self.compute_hash().as_bytes(), &sg).is_ok()
    }

    pub fn sender_address(&self) -> String {
        let pk = hex::decode(&self.public_key).unwrap_or_default();
        format!("db1x{}", &hex::encode(Sha256::digest(&pk))[..32])
    }

    pub fn gas_fee_sufficient(&self) -> bool {
        self.gas_fee >= compute_gas(self.amount, self.tx_type)
    }

    pub fn is_valid(&self) -> bool {
        self.amount > 0
            && self.gas_fee >= MIN_GAS_FEE
            && self.gas_fee_sufficient()
            && self.from != BURN_ADDRESS
            && self.verify_signature()
            && self.sender_address() == self.from
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Block {
    pub height: u64,
    pub timestamp: u64,
    pub previous_hash: String,
    pub block_hash: String,
    pub merkle_root: String,
    pub transactions: Vec<Transaction>,
    pub validator: String,
    pub nonce: u64,
    pub difficulty: u32,
    pub block_reward: Amount,
    pub total_fees: Amount,
    pub ai_score: u32,
    pub dao_signature: String,
}

impl Block {
    pub fn compute_hash(&self) -> String {
        let payload = format!(
            "{}:{}:{}:{}:{}:{}",
            self.height, self.timestamp, self.previous_hash,
            self.merkle_root, self.nonce, self.validator
        );
        hex::encode(Sha256::digest(payload.as_bytes()))
    }

    pub fn compute_merkle_root(txs: &[Transaction]) -> String {
        if txs.is_empty() { return hex::encode(Sha256::digest(b"empty")); }
        let mut layer: Vec<String> = txs.iter().map(|tx| tx.compute_hash()).collect();
        while layer.len() > 1 {
            if layer.len() % 2 != 0 { layer.push(layer.last().unwrap().clone()); }
            layer = layer.chunks(2).map(|p| {
                hex::encode(Sha256::digest(format!("{}{}", p[0], p[1]).as_bytes()))
            }).collect();
        }
        layer.into_iter().next().unwrap_or_default()
    }

    pub fn verify_hash(&self) -> bool { self.block_hash == self.compute_hash() }
    pub fn meets_difficulty(&self) -> bool {
        self.block_hash.starts_with(&"0".repeat((self.difficulty / 4) as usize))
    }
}

#[derive(Debug, Default, Serialize, Deserialize)]
pub struct Ledger {
    balances: HashMap<String, Amount>,
    nonces: HashMap<String, u64>,
}

impl Ledger {
    pub fn balance(&self, a: &str) -> Amount { *self.balances.get(a).unwrap_or(&0) }
    pub fn nonce(&self, a: &str) -> u64 { *self.nonces.get(a).unwrap_or(&0) }
    pub fn credit(&mut self, a: &str, v: Amount) {
        *self.balances.entry(a.to_string()).or_insert(0) += v;
    }
    pub fn debit(&mut self, a: &str, v: Amount) -> bool {
        let b = self.balances.entry(a.to_string()).or_insert(0);
        if *b < v { return false; }
        *b -= v;
        true
    }
    pub fn increment_nonce(&mut self, a: &str) {
        *self.nonces.entry(a.to_string()).or_insert(0) += 1;
    }
    /// Richest accounts, highest balance first (used by the explorer's holders table).
    pub fn top_balances(&self, n: usize) -> Vec<(String, Amount)> {
        let mut v: Vec<(String, Amount)> = self.balances.iter()
            .filter(|(_, b)| **b > 0)
            .map(|(a, b)| (a.clone(), *b))
            .collect();
        v.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
        v.truncate(n);
        v
    }
    /// Every funded account (address + balance) — supply accounting / audits.
    pub fn accounts(&self) -> &HashMap<String, Amount> { &self.balances }
}

/// An NFT minted on DevilChain (native DVC marketplace, no EVM contracts).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Nft {
    pub id:          String,
    pub name:        String,
    pub description: String,
    pub uri:         String,   // image / metadata URL or IPFS CID
    pub collection:  String,
    pub owner:       String,   // db1x… address
    pub creator:     String,
    pub minted_at:   u64,
    pub minted_height: u64,
    /// Asking price in µDVC; 0 = not for sale.
    pub price:       Amount,
    pub transfers:   u64,
}

/// A chat message permanently recorded in chain state.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChatMessage {
    pub id:        String,
    pub room:      String,   // "dm:<a>:<b>" or a public room name
    pub from:      String,
    pub to:        String,   // empty for public rooms
    pub text:      String,
    pub timestamp: u64,
    pub height:    u64,
    pub signature: String,
    pub public_key: String,
}

/// A stake withdrawal waiting out the unbonding period.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Unbonding {
    pub address:  String,
    pub amount:   Amount,
    pub ready_at: u64,   // block height at which the funds are released
}

#[derive(Serialize, Deserialize)]
pub struct Blockchain {
    pub chain: Vec<Block>,
    pub ledger: Ledger,
    pub supply: SupplyTracker,
    pub tx_index: HashMap<String, (u64, usize)>,
    /// serde(default) keeps older sled snapshots loadable
    #[serde(default)]
    pub unbonding: Vec<Unbonding>,
    /// Protocol-authorized transfers (treasury payouts) that are settled
    /// immediately rather than mined in a block, but still carry a real hash,
    /// gas fee and timestamp so the explorer can show them.
    #[serde(default)]
    pub internal_txs: Vec<Transaction>,
    /// NFTs minted on this chain (native, no EVM).
    #[serde(default)]
    pub nfts: Vec<Nft>,
    /// Wallet-signed chat messages indexed in chain state.
    #[serde(default)]
    pub chat: Vec<ChatMessage>,
}

impl Default for Blockchain {
    fn default() -> Self {
        let mut bc = Self {
            chain: Vec::new(),
            ledger: Ledger::default(),
            supply: SupplyTracker::default(),
            tx_index: HashMap::new(),
            unbonding: Vec::new(),
            internal_txs: Vec::new(),
            nfts: Vec::new(),
            chat: Vec::new(),
        };
        bc.genesis();
        bc
    }
}

impl Blockchain {
    /// Load the persisted chain snapshot, or start from genesis.
    /// A snapshot keeps balances, nonces and supply state across restarts
    /// (a faucet credit is not a block, so replaying blocks would not).
    pub fn load_or_default(store: &crate::storage::BlockStore) -> Self {
        match store.load_state() {
            Some(mut bc) => {
                // Snapshots are taken periodically; blocks written after the
                // last snapshot are replayed so a hard kill loses nothing but
                // the block that was being written.
                let snapshot_height = bc.height();
                let mut h = snapshot_height;
                while let Some(block) = store.load_block(h) {
                    if bc.add_block(block).is_err() { break; }
                    h += 1;
                }
                if h > snapshot_height {
                    log::info!("[Storage] Replayed {} block(s) after the last snapshot",
                              h - snapshot_height);
                }
                log::info!("[Storage] Restored chain at height {} ({} txs)",
                          bc.height(), bc.tx_index.len());
                bc
            }
            None => {
                log::info!("[Storage] No saved state — starting from genesis");
                Self::default()
            }
        }
    }

    /// Keep the growing history vectors bounded so a long-running node on a
    /// 1 GB VPS does not slowly fill memory. Oldest entries are dropped first;
    /// blocks, balances and NFTs are never trimmed.
    /// `MAX_CHAIN_CHAT` (default 5000) and `MAX_INTERNAL_TXS` (default 5000).
    pub fn trim_history(&mut self) {
        fn cap(key: &str, default: usize) -> usize {
            std::env::var(key).ok().and_then(|v| v.parse().ok()).unwrap_or(default).max(50)
        }
        let chat_cap = cap("MAX_CHAIN_CHAT", 5_000);
        if self.chat.len() > chat_cap {
            let drop_n = self.chat.len() - chat_cap;
            self.chat.drain(..drop_n);
        }
        let tx_cap = cap("MAX_INTERNAL_TXS", 5_000);
        if self.internal_txs.len() > tx_cap {
            let drop_n = self.internal_txs.len() - tx_cap;
            self.internal_txs.drain(..drop_n);
        }
    }

    fn genesis(&mut self) {
        let mut g = Block {
            height: 0,
            timestamp: 1_700_000_000,
            previous_hash: "0".repeat(64),
            block_hash: String::new(),
            merkle_root: Block::compute_merkle_root(&[]),
            transactions: vec![],
            validator: "genesis".into(),
            nonce: 0,
            difficulty: 4,
            block_reward: 0,
            total_fees: 0,
            ai_score: 100,
            dao_signature: "genesis_dao".into(),
        };
        g.block_hash = g.compute_hash();
        for (addr, dvc) in &[
            (DEV_WALLET, 100_000_000u128),
            ("db1xecosystem", 200_000_000),
            ("db1xdao_treasury", 150_000_000),
            (crate::tokenomics::MINING_POOL_WALLET, 100_000_000),
            ("db1xinvestors", 50_000_000),
            ("db1xcommunity", 50_000_000),
            (MARKETING_WALLET, 50_000_000),
        ] {
            self.ledger.credit(addr, dvc * DECIMALS as u128);
        }
        self.supply.total_minted = 700_000_000 * DECIMALS as u128;
        self.chain.push(g);
    }

    pub fn latest_block(&self) -> Option<&Block> { self.chain.last() }
    pub fn height(&self) -> u64 { self.chain.len() as u64 }

    pub fn get_transaction(&self, hash: &str) -> Option<&Transaction> {
        if let Some(tx) = self.internal_txs.iter().find(|t| t.tx_hash == hash) {
            return Some(tx);
        }
        let (bh, ti) = self.tx_index.get(hash)?;
        self.chain.get(*bh as usize)?.transactions.get(*ti)
    }

    /// Append a settled protocol transfer so it is explorable like any tx.
    pub fn record_internal_tx(&mut self, tx: Transaction) {
        self.internal_txs.push(tx);
        self.trim_history();
    }

    pub fn add_block(&mut self, mut block: Block) -> Result<(), &'static str> {
        if !block.verify_hash() { return Err("Invalid block hash"); }
        let prev_hash = self.chain.last().map(|b| b.block_hash.clone()).unwrap_or_else(|| "0".repeat(64));
        if block.previous_hash != prev_hash { return Err("Previous hash mismatch"); }
        if block.merkle_root != Block::compute_merkle_root(&block.transactions) { return Err("Merkle root mismatch"); }
        if block.ai_score < 50 { return Err("AI score too low"); }
        if block.dao_signature.is_empty() { return Err("Missing DAO signature"); }

        let mut total_fees: Amount = 0;
        for (ti, tx) in block.transactions.iter().enumerate() {
            if !tx.is_valid() { return Err("Invalid TX"); }
            if tx.nonce != self.ledger.nonce(&tx.from) { return Err("Invalid nonce"); }
            let cost = tx.amount.checked_add(tx.gas_fee).ok_or("Overflow")?;
            if !self.ledger.debit(&tx.from, cost) { return Err("Insufficient balance"); }
            self.ledger.credit(&tx.to, tx.amount);
            self.ledger.increment_nonce(&tx.from);
            total_fees = total_fees.checked_add(tx.gas_fee).ok_or("Fee overflow")?;
            self.tx_index.insert(tx.tx_hash.clone(), (block.height, ti));
        }
        block.total_fees = total_fees;

        let burn_stopped = self.supply.should_stop_burn();
        let split = split_fee_with_state(total_fees, burn_stopped);

        self.ledger.credit(&block.validator, split.miner);
        self.ledger.credit(DEV_WALLET, split.dev);

        let actual_burn = self.supply.burn(split.burn);
        if actual_burn > 0 {
            self.ledger.credit(BURN_ADDRESS, actual_burn);
        }
        let burn_leftover = split.burn.saturating_sub(actual_burn);
        if burn_leftover > 0 {
            self.ledger.credit(DEV_WALLET, burn_leftover / 2);
            self.ledger.credit(LIQUIDITY_LOCK_VAULT, burn_leftover - (burn_leftover / 2));
        }

        self.ledger.credit(LIQUIDITY_LOCK_VAULT, split.liquidity);
        self.ledger.credit(MARKETING_WALLET, split.marketing);

        let liquidity_balance = self.ledger.balance(LIQUIDITY_LOCK_VAULT);
        let now_secs = block.timestamp;
        let _ = self.supply.auto_lock_liquidity_if_needed(liquidity_balance, now_secs);
        let _ = self.supply.unlock_matured_timelocks(now_secs);

        let reward = block_reward_at(block.height);
        if self.supply.can_mint(reward) {
            let _ = self.supply.mint(reward);
            self.ledger.credit(&block.validator, reward);
            block.block_reward = reward;
        }

        // Matured stake withdrawals are paid out when the block is applied.
        let height = block.height;
        let mut still_locked: Vec<Unbonding> = Vec::with_capacity(self.unbonding.len());
        for u in self.unbonding.drain(..) {
            if u.ready_at <= height {
                self.ledger.credit(&u.address, u.amount);
            } else {
                still_locked.push(u);
            }
        }
        self.unbonding = still_locked;

        self.chain.push(block);
        Ok(())
    }
}
