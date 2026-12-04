# Superteam submission draft — Receipts

Track: Long Tail: AI Agents with CoinGecko Data

## Project name

Receipts — Solana Due-Diligence Agent

## One-line pitch

An autonomous Solana token due-diligence agent that attaches a CoinGecko receipt to every claim, flags contradictions, patrols for tokens that need review, and abstains when evidence is missing.

## Links to fill after publishing

- Live demo: https://ywei-builds.github.io/receipts-solana-due-diligence-agent/
- Public GitHub repo: https://github.com/ywei-builds/receipts-solana-due-diligence-agent
- Demo video (YouTube, Loom or X, up to 3 minutes): TBD after recording/upload
- X handle: @Ywem4tn
- Tweet link: TBD if a build-in-public post is published

## What it does

Receipts is built for Solana launchpad and community teams vetting tokens before featuring them. Given a token address, the agent plans an investigation, gathers CoinGecko pool, Token Info, holder, security and OHLCV data, compares reserve and volume with other observed pools, checks for contradictions, and produces a memo with an agent trace, evidence-coverage score, unknowns, next checks and claim-by-claim receipts.

The agent also patrols the current CoinGecko snapshot on its own and ranks a human review queue. A local watch baseline lets a team detect later changes in reserve, volume, verdict and mint/freeze authority status.

## How CoinGecko API is used

Receipts uses CoinGecko Onchain REST data as its core evidence layer: Megafilter, new pools and trending pools for Solana market context; token pools for a specific address in local live mode; Token Info for GT Score, holders, authority and honeypot fields; and pool OHLCV for price-history evidence. Every figure in the memo names its CoinGecko source and field. Missing data stays unknown and lowers evidence coverage.

## How Solana is used

The agent investigates Solana token addresses and Solana DEX pools, including reserve depth, pool age, transaction mix, holder concentration and mint/freeze authority status. Its patrol and monitoring loop are designed around Solana listing and community review.

## Why it is an agent, not just a dashboard

Receipts follows an explicit loop: plan, gather, compare, verify, decide, patrol and monitor. It chooses a review queue autonomously, explains why each token is ranked there, discloses what it does not know, and abstains when the evidence is too thin. The policy is deterministic and inspectable, so the same evidence produces the same memo.

## Demo story (under 3 minutes)

1. Open Receipts and point out the live-snapshot age and Data by CoinGecko attribution.
2. Run the agent on a snapshot token. Show the trace, verdict, evidence coverage, contradictions, unknowns and receipt table.
3. Copy the memo to show that the output is ready to share with a listing or community team.
4. Run patrol. Show the agent ranking tokens for human review and open the top item.
5. Save a watch baseline and explain change monitoring.
6. Close with the principle: every claim gets a receipt; unknown stays unknown.

## Safety and honesty notes

- Research triage only; no trading, fund movement or financial advice.
- No API key is committed or sent to the browser.
- Public demo data is a labelled near-live snapshot; local live mode uses the user's own key server-side.
- Observed reserve and volume are labelled as observed, not presented as complete market totals.
