'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { apiGet, dvc } from '../../lib/api';

function Section({ title, children, id }: { title: string; children: React.ReactNode; id?: string }) {
  return (
    <section id={id} className="scroll-mt-20 bg-[#151515] border border-[#2a0000] rounded-2xl p-5 space-y-3">
      <h2 className="font-bold text-sm text-white">{title}</h2>
      <div className="text-xs text-white/55 space-y-2 leading-relaxed">{children}</div>
    </section>
  );
}

function Code({ children }: { children: React.ReactNode }) {
  return <pre className="bg-black/50 border border-[#220000] rounded-lg p-3 overflow-x-auto text-[11px] text-white/70">{children}</pre>;
}

export default function DocsPage() {
  const [net, setNet] = useState<any>(null);
  const [params, setParams] = useState<any>(null);

  useEffect(() => {
    apiGet('/api/network').then(setNet).catch(() => {});
    apiGet('/api/chain/params').then(setParams).catch(() => {});
  }, []);

  const rest = net?.rest_api ?? 'http://localhost:8545';
  const ai = 'http://localhost:8547';
  const bridge = 'http://localhost:8549';

  return (
    <main className="min-h-screen bg-[#0D0D0D] text-white">
      <header className="bg-[#111] border-b border-[#CC0000]/40 sticky top-0 z-40">
        <div className="max-w-6xl mx-auto px-6 py-3 flex items-center justify-between gap-4">
          <Link href="/" className="text-[#CC0000] font-black text-lg">DevilScan</Link>
          <nav className="flex items-center gap-5 text-sm">
            <Link href="/" className="text-white/50 hover:text-[#CC0000]">Explorer</Link>
            <Link href="/validators" className="text-white/50 hover:text-[#CC0000]">Validators</Link>
            <Link href="/docs" className="text-[#CC0000]">Docs</Link>
            <a href="http://localhost:3003" className="text-white/50 hover:text-[#CC0000]">Wallet</a>
          </nav>
        </div>
      </header>

      <div className="max-w-6xl mx-auto px-6 py-8 space-y-4">
        <h1 className="text-2xl font-black">Developer documentation</h1>
        <p className="text-white/40 text-sm max-w-3xl">
          Everything an integrator needs: chain parameters, REST and GraphQL, the JSON-RPC facade
          for EVM wallets, AI trust scores and safety checks, the bridge, and the social/chat APIs.
        </p>

        <Section title="Networks">
          <p>
            Testnet chain id <code className="text-white/80">{net?.chain_id ?? 'devl-testnet-1'}</code> (numeric{' '}
            {net?.numeric_chain_id ?? 18545}, hex {net?.numeric_chain_id_hex ?? '0x4871'}) · Mainnet{' '}
            <code className="text-white/80">devl-mainnet-1</code> (18546).
          </p>
          <p>Symbol {net?.symbol ?? 'DVC'} · {net?.decimals ?? 6} decimals · faucet {net?.faucet ? 'on (testnet)' : 'off'}.</p>
          <p>
            MetaMask / Trust Wallet can add the network through the read-only JSON-RPC facade at{' '}
            <code className="text-white/80">{net?.json_rpc ?? 'http://localhost:8545/'}</code>.
            DevilChain is <b>not EVM</b>: transactions are Ed25519 and signed in DevilWallet.
          </p>
          <Code>{`POST ${net?.json_rpc ?? 'http://localhost:8545/'}
{"jsonrpc":"2.0","id":1,"method":"eth_chainId"}      -> {"result":"0x${(net?.numeric_chain_id ?? 18545).toString(16)}"}
{"jsonrpc":"2.0","id":2,"method":"eth_blockNumber"}
{"jsonrpc":"2.0","id":3,"method":"eth_getBalance","params":["db1x…"]}
{"jsonrpc":"2.0","id":4,"method":"eth_getTransactionByHash","params":["<hash>"]}`}</Code>
        </Section>

        <Section title="REST API">
          <p>Envelope: <code className="text-white/80">{'{ ok, data, error }'}</code></p>
          <Code>{`GET  ${rest}/                node landing page (HTML)
GET  ${rest}/api/status         height, circulating, validators, chain id
GET  ${rest}/api/network        add-to-wallet config
GET  ${rest}/api/chain/params   consensus, fees, features (exchange handshake)
GET  ${rest}/api/blocks?limit=10
GET  ${rest}/api/block/{height}
GET  ${rest}/api/transactions?limit=10      mined + treasury payouts
GET  ${rest}/api/tx/{hash}
GET  ${rest}/api/wallet/{address}           balance, staked, nonce, txs
GET  ${rest}/api/holders?limit=25            richest accounts
GET  ${rest}/api/validators                  validators + earned + voting power
GET  ${rest}/api/validators/{address}
GET  ${rest}/api/tokens                      listed coins/tokens
POST ${rest}/api/send  /api/stake  /api/unstake  /api/faucet
POST ${rest}/api/admin/withdraw  (Ed25519 + optional TOTP)`}</Code>
          <p>
            Minimum gas fee: <b>{dvc(params?.fees?.min_gas_fee ?? 10000)} DVC</b> · split{' '}
            validator {params?.fees?.split?.validator}% / dev {params?.fees?.split?.dev}% / burn{' '}
            {params?.fees?.split?.burn}% / liquidity {params?.fees?.split?.liquidity}% / marketing{' '}
            {params?.fees?.split?.marketing}%.
          </p>
        </Section>

        <Section title="GraphQL">
          <p>Endpoint <code className="text-white/80">{net?.graphql ?? 'http://localhost:8546/graphql'}</code> — GraphiQL is served at that URL in a browser.</p>
          <Code>{`{
  status { chainId networkMode height totalTxs circulatingDvc minStake minGasFee }
  blocks(limit: 3) { height blockHash txCount aiScore timestamp }
  transactions(limit: 5) { txHash from to amount gasFee timestamp }
  holders(limit: 10) { rank address balanceDvc }
  wallet(address: "db1x…") { balanceDvc nonce txCount }
  coin { symbol decimals minGasFee }
}`}</Code>
        </Section>

        <Section title="Coin, tokens and contracts" id="coin">
          <p>
            <b>DVC is a native coin.</b> DevilChain has no token contract for its own coin: supply,
            balances, staking, treasury splits, NFTs and chat are protocol state signed with Ed25519.
            There is no contract address to add to a wallet or to audit —{' '}
            <code className="text-white/80">GET /api/coin</code> returns{' '}
            <code className="text-white/80">&quot;contract&quot;: null</code>,{' '}
            <code className="text-white/80">&quot;type&quot;: &quot;native&quot;</code>.
          </p>
          <Code>{`GET /api/coin              native coin facts (type, supply, fees, contract: null)
GET /api/tokens            admin-listed token registry (metadata, not a contract)
GET /api/nft               native NFTs — ownership is chain state, no ERC-721
contracts/DevilCoin.sol    ERC-20 wrapper for EVM-side bridges only
contracts/DevilBridge.sol  EVM bridge contract (lock / mint on the EVM side)`}</Code>
          <p>
            DevilGuard AI has no token and no contract either: it is a scoring service that watches the
            chain, stores community reports and returns trust scores. To bridge to Ethereum, BSC or
            Polygon you deploy <code className="text-white/80">DevilCoin.sol</code> on that EVM chain and
            the relayer mints/burns the wrapped representation there; DVC on DevilChain stays native.
          </p>
          <p>
            Third-party tokens can be listed in the registry with an admin-signed{' '}
            <code className="text-white/80">admin:token:{'{SYMBOL}'}:{'{timestamp}'}</code> request to{' '}
            <code className="text-white/80">POST /api/admin/token</code>. Listings are metadata — they do
            not deploy a contract on DevilChain.
          </p>
        </Section>

        <Section title="AI trust scores & investor safety" id="safety">
          <p>DevilGuard scores every wallet 1-100 from on-chain facts plus community reports, and scans every new block and transaction in the background.</p>
          <p>
            The explorer&apos;s <b>AI chain safety score</b> is not an audit. It is the average trust score of
            the top 20 holders, minus 2 points per flagged transaction (max 30):{' '}
            <code className="text-white/80">score = avg(top 20 holder trust) − penalty</code>. Every wallet
            starts at a base of 50 and earns points for balance, transaction history, staking, validator
            status, top-20 rank and protocol-fund ownership. A score around 71 therefore means “no risky
            wallets or flagged transactions among the biggest holders” — the normal band, not a token audit.
            <code className="text-white/80"> GET /summary</code> returns the live breakdown{' '}
            (<code className="text-white/80">score_breakdown</code>).
          </p>
          <Code>{`GET  ${ai}/trust/{address}          score, grade, auditable factors
GET  ${ai}/trust/{address}?ai=1       + short LLM risk note
POST ${ai}/report                    {address, reason, reporter}
GET  ${ai}/reports?address=…         community reports
POST ${ai}/liquidity/check           liquidity lock, concentration, honeypot rules
GET  ${ai}/alerts                    transactions flagged by the watcher
GET  ${ai}/summary                   overall safety score + counts
POST ${ai}/scan/address | /scan/tx | /moderate | /scan/contract
GET  ${ai}/ai/info                   provider + model (never the key)`}</Code>
          <p>
            Grades: 1-20 critical, 21-40 high risk, 41-60 unproven, 61-80 normal, 81-100 trusted.
          </p>
        </Section>

        <Section title="Bridge">
          <Code>{`GET  ${bridge}/chains
GET  ${bridge}/quote?from_chain=devilchain&to_chain=bsc&amount=10
POST ${bridge}/bridge/initiate   {from_chain,to_chain,from_addr,to_addr,amount,token}
POST ${bridge}/bridge/lock       {chain,address,amount,tx_hash}
GET  ${bridge}/bridge/status/{id}
GET  ${bridge}/bridge/history/{address}`}</Code>
        </Section>

        <Section title="Social & chat APIs">
          <p>Both apps use a signed wallet session cookie (HMAC), set by the callback route.</p>
          <Code>{`Social (:3001)
GET  /api/auth/me                 session wallet
POST /api/auth/callback           wallet login redirect
POST /api/posts                   create post  (session required)
GET  /api/posts                   feed
POST /api/posts/like              like a post

Chat (:3002)
GET  /api/auth/me
POST /api/auth/callback
GET  /api/messages?room=general   message history
POST /api/messages                send message (session required)`}</Code>
          <p>
            <b>Chain-indexed chat.</b> DevilChat keeps its wallet-session login; every message you send
            is then written into DevilChain state through the node, so a room can be rebuilt from the
            chain itself. The browser never talks to the node directly for writes — DevilChat calls
            the relay with a shared server-side key and passes the session address as the author.
          </p>
          <Code>{`Node chat API (:8545)
POST /api/chat/messages   wallet-signed message
       payload: chat:{room}:{sha256(text)}:{timestamp}
POST /api/chat/relay      service relay (header x-chat-key), used by DevilChat
GET  /api/chat/messages?room=dm:<a>:<b>&limit=200
GET  /api/chat/rooms      rooms + message counts`}</Code>
          <p>
            DM rooms are deterministic: <code className="text-white/80">dm:&lt;lower-address&gt;:&lt;higher-address&gt;</code>.
            Messages live in the persisted chain snapshot, so they survive restarts and can be audited.
          </p>
        </Section>

        <Section title="NFT marketplace">
          <p>
            DevilChain has native NFTs — no EVM contracts, no external indexer. Ownership, listings and
            transfer counts are part of chain state, priced and paid in DVC. Mint and trade from{' '}
            <a className="underline" href="http://localhost:3003/nft">DevilWallet → NFT</a>.
          </p>
          <Code>{`GET  /api/nft?limit=50                 newest NFTs
GET  /api/nft/market?limit=50          listed NFTs, cheapest first
GET  /api/nft/{id}                     one NFT
GET  /api/nft/owner/{address}           owned + created

POST /api/nft/mint      signed nft:mint:{name}:{uri}:{ts}
POST /api/nft/list      signed nft:list:{id}:{price}:{ts}      (owner)
POST /api/nft/transfer  signed nft:transfer:{id}:{to}:{ts}     (owner)
POST /api/nft/buy       signed nft:buy:{id}:{ts}               (pays price + 0.01 DVC gas)`}</Code>
          <p>
            A sale moves DVC from buyer to seller and the gas fee to the dev fund in the same call,
            then writes the new owner. Listing price <code className="text-white/80">0</code> removes
            a listing.
          </p>
        </Section>

        <Section title="Running the stack">
          <Code>{`Full:     docker compose -f docker/docker-compose.yml up -d --build
Lite:     docker compose -f docker/docker-compose.lite.yml up -d --build
No Docker: bash scripts/run-native.sh          (Windows: scripts\\run-native.ps1)`}</Code>
          <p>
            The node keeps the chain in embedded sled storage (<code className="text-white/80">./data/chain</code>),
            needs no database server and runs comfortably in ~400 MB.
          </p>
        </Section>

        <footer className="border-t border-[#1a0000] pt-6 text-center text-white/25 text-xs leading-relaxed">
          DevilChain — Powered by <b className="text-white/50">Devil One Pvt Ltd</b> ·
          Built by <a className="underline" href="https://nexuzy.in" target="_blank" rel="noreferrer">Nexuzy Lab</a>
          <br />
          <a className="underline" href="http://localhost:3003/support">Support</a> ·
          <a className="underline" href="http://localhost:3003/network"> Network settings</a> ·
          <a className="underline" href="http://localhost:3003"> DevilWallet</a>
        </footer>
      </div>
    </main>
  );
}
