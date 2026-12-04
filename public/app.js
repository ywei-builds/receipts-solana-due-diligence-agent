import { compareBaseline, investigate, memoMarkdown, normalizeUniverse, patrolSnapshot } from './agent.js';

const statusEl = document.querySelector('#snapshot-status');
const presetsEl = document.querySelector('#presets');
const resultEl = document.querySelector('#result');
const form = document.querySelector('#agent-form');
const patrolButton = document.querySelector('#run-patrol');
const patrolResults = document.querySelector('#patrol-results');
const input = document.querySelector('#token-address');
let snapshot;
let universe = [];
let currentResult = null;

const escapeHtml = (value) => String(value ?? '').replace(/[&<>'"]/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;',
}[char]));
const money = (value) => value === null || value === undefined ? 'Unknown' : new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'USD', notation: Math.abs(value) >= 100000 ? 'compact' : 'standard', maximumFractionDigits: 1,
}).format(value);
const pct = (value) => value === null || value === undefined ? 'Unknown' : value >= .99 ? 'Top 1%' : `${Math.round(value * 100)}th percentile`;
const age = (hours) => hours === null || hours === undefined ? 'Unknown' : hours < 48 ? `${hours.toFixed(1)}h` : `${(hours / 24).toFixed(1)}d`;
const verdictClass = (verdict) => verdict.startsWith('Avoid') ? 'avoid' : verdict === 'Caution' ? 'caution' : verdict.startsWith('Insufficient') ? 'insufficient' : '';

function render(result) {
  currentResult = result;
  if (!result.found) {
    resultEl.innerHTML = `<div class="empty"><h2>Insufficient evidence</h2><p>${escapeHtml(result.unknowns[0])}</p><p class="address">${escapeHtml(result.address)}</p></div>`;
    return;
  }
  const formatReceipt = (item) => typeof item.value === 'number' ? new Intl.NumberFormat('en-US', { maximumFractionDigits: item.claim.includes('(USD)') ? 0 : 2 }).format(item.value) : item.value;
  const receipts = result.receipts.map((item) => `<tr><td>${escapeHtml(item.claim)}</td><td><strong>${escapeHtml(formatReceipt(item))}</strong></td><td>${escapeHtml(item.endpoint)}</td><td><code>${escapeHtml(item.field)}</code></td></tr>`).join('');
  resultEl.innerHTML = `
    <article class="memo">
      <div class="memo-head">
        <div>
          <p class="eyebrow">Agent memo · ${escapeHtml(new Date(result.generatedAt).toLocaleString())}</p>
          <h2>${escapeHtml(result.token.name)} <span>(${escapeHtml(result.token.symbol)})</span></h2>
          <div class="address">${escapeHtml(result.address)}</div>
        </div>
        <div class="verdict ${verdictClass(result.verdict)}">${escapeHtml(result.verdict)} · ${result.confidence}% coverage</div>
      </div>
      <div class="metrics">
        <div class="metric"><span>Observed reserve</span><strong>${money(result.totalReserve)}</strong><br><small>${pct(result.reservePercentile)} vs ${result.comparableCount} pools</small></div>
        <div class="metric"><span>24h volume</span><strong>${money(result.totalVolume)}</strong><br><small>${pct(result.volumePercentile)} vs observed pools</small></div>
        <div class="metric"><span>Deepest pool age</span><strong>${age(result.pool?.ageHours)}</strong><br><small>${escapeHtml(result.pool?.dexName ?? 'Unknown DEX')}</small></div>
        <div class="metric"><span>GT Score</span><strong>${result.gtScore === null || result.gtScore === undefined ? 'Unknown' : result.gtScore.toFixed(1)}</strong><br><small>Missing data lowers coverage</small></div>
      </div>
      <div class="grid">
        <section class="card"><h3>Agent trace</h3><ol class="trace">${result.trace.map((item) => `<li><strong>${escapeHtml(item.step)}:</strong> ${escapeHtml(item.detail)}</li>`).join('')}</ol></section>
        <section class="card"><h3>Contradictions & checks</h3><ul>${(result.contradictions.length ? result.contradictions : ['No contradiction rule triggered.']).map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul></section>
        <section class="card"><h3>Unknowns the agent will not guess</h3><ul>${(result.unknowns.length ? result.unknowns : ['No tracked field was missing.']).map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul></section>
        <section class="card"><h3>Next checks</h3><ul><li>Verify liquidity lock or LP ownership before trusting reserve depth.</li><li>Check whether top holders are team, exchange, or bundled wallets.</li><li>Re-run after the next snapshot and compare reserve, volume and authority fields.</li></ul></section>
      </div>
      <section class="card receipts"><h3>Claim receipts</h3><table><thead><tr><th>Claim</th><th>Value</th><th>CoinGecko source</th><th>Field</th></tr></thead><tbody>${receipts}</tbody></table></section>
      <div class="actions"><button id="copy-memo" type="button">Copy memo</button><button id="copy-link" class="secondary" type="button">Copy share link</button><button id="save-baseline" class="secondary" type="button">Save watch baseline</button><button id="check-baseline" class="secondary" type="button">Check changes</button></div>
    </article>`;
  document.querySelector('#copy-memo').addEventListener('click', async (event) => {
    await navigator.clipboard.writeText(memoMarkdown(currentResult));
    event.currentTarget.textContent = 'Memo copied';
  });
  document.querySelector('#copy-link').addEventListener('click', async (event) => {
    await navigator.clipboard.writeText(`${location.origin}${location.pathname}#${currentResult.address}`);
    event.currentTarget.textContent = 'Link copied';
  });
  document.querySelector('#save-baseline').addEventListener('click', (event) => {
    const baseline = {
      address: currentResult.address, generatedAt: currentResult.generatedAt,
      totalReserve: currentResult.totalReserve, totalVolume: currentResult.totalVolume,
      verdict: currentResult.verdict, mintAuthority: currentResult.mintAuthority,
      freezeAuthority: currentResult.freezeAuthority,
    };
    localStorage.setItem(`receipts-baseline:${currentResult.address}`, JSON.stringify(baseline));
    event.currentTarget.textContent = 'Baseline saved';
  });
  document.querySelector('#check-baseline').addEventListener('click', (event) => {
    const raw = localStorage.getItem(`receipts-baseline:${currentResult.address}`);
    if (!raw) { event.currentTarget.textContent = 'No baseline yet'; return; }
    const changes = compareBaseline(JSON.parse(raw), currentResult);
    event.currentTarget.textContent = changes.length ? `${changes.length} change(s) found` : 'No material change';
    if (changes.length) alert(changes.join('\n'));
  });
}

async function run(address) {
  const clean = address.trim();
  if (!clean) return;
  input.value = clean;
  history.replaceState(null, '', `#${clean}`);
  let result = investigate({ address: clean, snapshot, universe });
  if (!result.found) {
    try {
      const response = await fetch(`api/live-bundle?address=${encodeURIComponent(clean)}`);
      if (response.ok) {
        const liveSnapshot = await response.json();
        result = investigate({ address: clean, snapshot: liveSnapshot, universe: normalizeUniverse(liveSnapshot) });
      }
    } catch {
      // Public static hosting has no live API; keep the abstention result.
    }
  }
  render(result);
  resultEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function init() {
  try {
    const response = await fetch('live-snapshot.json', { cache: 'no-store' });
    if (!response.ok) throw new Error(`Snapshot HTTP ${response.status}`);
    snapshot = await response.json();
    universe = normalizeUniverse(snapshot);
    const generated = new Date(snapshot.generated_at);
    const minutes = Math.max(0, Math.round((Date.now() - generated.getTime()) / 60000));
    statusEl.textContent = `LIVE SNAPSHOT · ${minutes} min old · Data by CoinGecko`;
    const seen = new Map();
    for (const pool of [...universe].sort((a, b) => (b.reserveUsd ?? 0) - (a.reserveUsd ?? 0))) {
      if (!seen.has(pool.baseToken.address)) seen.set(pool.baseToken.address, pool);
      if (seen.size >= 8) break;
    }
    presetsEl.innerHTML = [...seen.values()].map((pool) => `<button class="preset" type="button" data-address="${escapeHtml(pool.baseToken.address)}">${escapeHtml(pool.baseToken.symbol || 'Token')} <small>${money(pool.reserveUsd)} reserve</small></button>`).join('');
    presetsEl.addEventListener('click', (event) => {
      const button = event.target.closest('[data-address]');
      if (button) run(button.dataset.address);
    });
    const fromHash = decodeURIComponent(location.hash.slice(1));
    const first = fromHash || [...seen.keys()][0];
    if (first) {
      input.value = first;
      render(investigate({ address: first, snapshot, universe }));
    }
  } catch (error) {
    statusEl.textContent = 'Snapshot unavailable';
    resultEl.innerHTML = `<div class="empty"><h2>Snapshot unavailable</h2><p>${escapeHtml(error.message)}. Run the snapshot builder or local live server.</p></div>`;
  }
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  run(input.value);
});

init();


patrolButton.addEventListener('click', () => {
  if (!snapshot) return;
  const queue = patrolSnapshot({ snapshot, universe, limit: 8 });
  patrolResults.innerHTML = queue.map((item) => `
    <button class="patrol-item" type="button" data-patrol-address="${escapeHtml(item.address)}">
      <span class="patrol-rank">#${item.rank}</span>
      <span><strong>${escapeHtml(item.token.name)} (${escapeHtml(item.token.symbol)})</strong><small>${escapeHtml(item.reason)}</small><small>${money(item.totalReserve)} observed reserve · ${item.confidence}% evidence coverage</small></span>
      <span class="verdict ${verdictClass(item.verdict)}">${escapeHtml(item.verdict)}</span>
    </button>`).join('');
});
patrolResults.addEventListener('click', (event) => {
  const button = event.target.closest('[data-patrol-address]');
  if (button) run(button.dataset.patrolAddress);
});
