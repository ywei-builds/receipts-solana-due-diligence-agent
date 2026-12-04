# Receipts — Solana Due-Diligence Agent

**Every claim gets a receipt.**

Receipts is an autonomous due-diligence agent for Solana launchpad and community teams that need to vet a token before featuring it. Given a Solana token address, it plans an investigation, gathers CoinGecko pool, Token Info, holder, security and OHLCV data, cross-checks contradictions, and writes a short memo in which every figure names the CoinGecko source and field behind it.

It can also patrol the current CoinGecko snapshot on its own, investigate the deepest observed pools, and rank the tokens that need human review first. When evidence is missing, Receipts lowers its evidence-coverage score, lists the unknowns, and abstains instead of inventing an answer.

> Research triage only. Receipts does not trade, move funds, or provide financial advice.

**Live demo:** https://ywei-builds.github.io/receipts-solana-due-diligence-agent/

## Screenshots

![Receipts home](screenshots/home.png)

![Agent memo with claim receipts](screenshots/memo.png)

![Receipts on mobile](screenshots/mobile.png)

## What the agent does

1. **Plans** the investigation: resolve the token, find its deepest Solana pool, inspect security and holders, then verify market claims.
2. **Gathers** CoinGecko onchain pool data, Token Info and OHLCV data.
3. **Compares** reserve and volume against the other pools in the current snapshot.
4. **Cross-checks** signals that do not agree, such as:
   - FDV resting on thin observed reserve;
   - 24-hour volume that is unusually high relative to reserve depth;
   - a sharp price rise while buys are a minority of transactions;
   - a strong GT Score alongside missing security or holder fields;
   - apparently established reserve in a pool that is less than 24 hours old.
5. **Decides** with a research-triage label: `Investigate further`, `Caution`, `Avoid for now`, or `Insufficient evidence`.
6. **Shows its work** through an agent trace, contradiction list, unknowns list, next checks, and a claim-by-claim receipt table.
7. **Patrols autonomously** across the snapshot and ranks a review queue by risk signals and evidence coverage.
8. **Monitors change** by saving a local watch baseline and comparing later reserve, volume, verdict, mint-authority and freeze-authority values against it.

The decision policy is deterministic and inspectable in [`public/agent.js`](public/agent.js). That is deliberate: for due diligence, a repeatable policy with traceable inputs is safer than fluent but unverifiable prose.

## Run it

Requirements: Python 3 and Node.js 18 or newer. There are no npm dependencies to install.

```bash
python3 server.py
```

Open <http://127.0.0.1:4174>.

Without an API key, the app uses the committed near-live CoinGecko snapshot in `public/live-snapshot.json`. The snapshot time and age are shown in the header.

### Local live mode: any Solana token address

Copy `.env.example` to `.env` and add your own CoinGecko API key:

```bash
cp .env.example .env
# edit .env locally; never commit it
python3 server.py
```

In live mode, an address that is not in the public snapshot is investigated through the local server. The key stays server-side and is never sent to the browser.

### CLI agent

Investigate the first token in the snapshot:

```bash
node scripts/agent.mjs
```

Investigate a specific token:

```bash
node scripts/agent.mjs --address <SOLANA_TOKEN_ADDRESS>
node scripts/agent.mjs --address <SOLANA_TOKEN_ADDRESS> --json
```

Run the autonomous patrol:

```bash
node scripts/agent.mjs --patrol
```

### Refresh the public snapshot

With a CoinGecko API key in the environment:

```bash
COINGECKO_API_KEY=... python3 scripts/build_snapshot.py
```

The builder writes only market data to `public/live-snapshot.json`; it never writes the key. GitHub Actions can refresh the snapshot every 30 minutes when `COINGECKO_API_KEY` is configured as a repository secret. If the secret is absent, the workflow deploys the committed snapshot unchanged.

### Tests

```bash
npm test
```

The tests cover snapshot normalization, receipt generation, abstention for an unknown token, patrol ranking, and baseline-change detection.

## How CoinGecko API is used

CoinGecko data is the product, not decoration. Receipts uses the CoinGecko Onchain REST API for:

- `GET /onchain/pools/megafilter` — recent Solana pools with reserve, FDV, volume, transactions and pool age;
- `GET /onchain/networks/solana/new_pools` — newly created Solana pools;
- `GET /onchain/networks/solana/trending_pools` — trending Solana pools and comparison context;
- `GET /onchain/networks/solana/tokens/{address}/pools` — pools for a specific token in local live mode;
- `GET /onchain/networks/solana/tokens/{address}/info` — GT Score, holder count and distribution, mint/freeze authority and honeypot status;
- `GET /onchain/networks/solana/pools/{pool_address}/ohlcv/minute` — price-history evidence for the deepest observed pool.

Every memo figure is attached to its endpoint family and source field. Missing values remain unknown; they are not converted to zero. Data shown in the app is attributed as **Data by CoinGecko**.

## How Solana is used

Receipts is Solana-native. It investigates Solana token addresses, Solana DEX pools, pool reserve and age, transaction mix, holder concentration, and mint/freeze authority status. The patrol ranks Solana tokens for listing and community review, and the watch baseline monitors whether a token's Solana market and authority profile changes over time.

## Why this fits the AI Agents track

- **Usefulness:** launchpad and community teams repeatedly need a fast first-pass answer to “should we feature this token, and what still needs checking?”
- **CoinGecko data at work:** pool, security, holder and OHLCV data drive the investigation, patrol ranking, contradiction checks and receipts.
- **Execution:** the web demo, CLI agent, snapshot builder, local live server and tests run end to end from this README.
- **Solana integration:** the agent's subject, data and monitoring loop are Solana onchain markets.
- **Design and demo:** one address produces a trace, verdict, unknowns and receipts; one patrol produces a ranked review queue.
- **Reliable and grounded:** deterministic policy, explicit abstention, evidence coverage, and a receipt for every claim.

## Project structure

```text
public/
  index.html          Web demo
  styles.css          Responsive UI
  app.js              Browser interaction and rendering
  agent.js            Investigation, patrol and baseline policy
  live-snapshot.json  Near-live CoinGecko snapshot for the public demo
scripts/
  agent.mjs           CLI agent and patrol
  build_snapshot.py   Snapshot builder
server.py             Static server + local live CoinGecko proxy
tests/
  agent.test.mjs      Policy tests
screenshots/          README screenshots
```

## Limitations

- The public static demo can investigate tokens present in its near-live snapshot. Local live mode supports any Solana token address with the user's own CoinGecko key.
- Reserve and volume totals cover the pools returned by CoinGecko for the snapshot or live request; they are labelled “observed” rather than presented as a complete market total.
- Holder and security coverage varies by token. Receipts discloses missing fields and lowers evidence coverage instead of filling gaps.
- A triage label is not a safety guarantee. Liquidity locks, LP ownership, wallet clustering and offchain claims still need human verification.

## Built during the hackathon

Receipts was built as a new, separate project for the CoinGecko Long Tail AI Agents track in December 2026. It is not a reskin of a pool-ranking dashboard: the core product is the agent loop — plan, gather, compare, verify, decide, patrol and monitor — with claim-level receipts and abstention.

## License

MIT. See [`LICENSE`](LICENSE).
