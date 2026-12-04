const num = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

export function includedIndex(included = []) {
  const index = new Map();
  for (const item of included) {
    if (!item?.id) continue;
    index.set(item.id, item);
    if (item.type) index.set(`${item.type}:${item.id}`, item);
  }
  return index;
}

export function normalizePool(item, included, now = Date.now()) {
  const attrs = item.attributes ?? {};
  const rel = item.relationships ?? {};
  const lookup = (key) => {
    const ref = rel[key]?.data;
    if (!ref?.id) return {};
    return included.get(`${ref.type}:${ref.id}`)?.attributes ?? included.get(ref.id)?.attributes ?? {};
  };
  const base = lookup('base_token');
  const quote = lookup('quote_token');
  const dex = lookup('dex');
  const created = attrs.pool_created_at ? new Date(attrs.pool_created_at) : null;
  const tx = attrs.transactions?.h24 ?? {};
  return {
    id: item.id,
    address: attrs.address,
    name: attrs.name || `${base.symbol || 'Unknown'} / ${quote.symbol || 'Unknown'}`,
    dexName: dex.name || rel.dex?.data?.id || 'Unknown DEX',
    baseToken: { name: base.name, symbol: base.symbol, address: base.address },
    quoteToken: { name: quote.name, symbol: quote.symbol, address: quote.address },
    poolCreatedAt: attrs.pool_created_at ?? null,
    ageHours: created && !Number.isNaN(created) ? Math.max(0, (now - created.getTime()) / 3600000) : null,
    reserveUsd: num(attrs.reserve_in_usd),
    fdvUsd: num(attrs.fdv_usd),
    marketCapUsd: num(attrs.market_cap_usd),
    priceUsd: num(attrs.base_token_price_usd),
    priceChange24h: num(attrs.price_change_percentage?.h24),
    volume24hUsd: num(attrs.volume_usd?.h24),
    buys24h: num(tx.buys),
    sells24h: num(tx.sells),
    buyers24h: num(tx.buyers),
    sellers24h: num(tx.sellers),
  };
}

export function normalizeUniverse(snapshot) {
  const now = snapshot.generated_at ? new Date(snapshot.generated_at).getTime() : Date.now();
  const byPool = new Map();
  for (const payload of Object.values(snapshot.sources ?? {})) {
    const included = includedIndex(payload.included ?? []);
    for (const item of payload.data ?? []) {
      const pool = normalizePool(item, included, now);
      if (pool.address && pool.baseToken.address) byPool.set(pool.address, pool);
    }
  }
  return [...byPool.values()];
}

function percentile(values, value) {
  const clean = values.filter((item) => item !== null && item !== undefined).sort((a, b) => a - b);
  if (!clean.length || value === null) return null;
  return clean.filter((item) => item <= value).length / clean.length;
}

function median(values) {
  const clean = values.filter((item) => item !== null && item !== undefined).sort((a, b) => a - b);
  if (!clean.length) return null;
  const mid = Math.floor(clean.length / 2);
  return clean.length % 2 ? clean[mid] : (clean[mid - 1] + clean[mid]) / 2;
}

function holderTop10(info) {
  const distribution = info?.holders?.distribution_percentage;
  if (!distribution || typeof distribution !== 'object') return null;
  return num(distribution.top_10);
}

function securityValue(value) {
  if (value === null || value === undefined || value === '') return null;
  return String(value).toLowerCase();
}

export function investigate({ address, snapshot, universe = normalizeUniverse(snapshot) }) {
  const generatedAt = snapshot.generated_at ?? new Date().toISOString();
  const pools = universe
    .filter((pool) => pool.baseToken.address === address)
    .sort((a, b) => (b.reserveUsd ?? -1) - (a.reserveUsd ?? -1));
  const info = snapshot.token_info?.[address] ?? null;
  if (!pools.length && !info) {
    return {
      found: false,
      address,
      generatedAt,
      verdict: 'Insufficient evidence',
      confidence: 0,
      trace: [
        { step: 'Plan', detail: 'Resolve the token, inspect its deepest Solana pool, then verify security and market claims.' },
        { step: 'Gather', detail: 'No matching token or pool was present in the current CoinGecko snapshot.' },
        { step: 'Abstain', detail: 'The agent does not invent a memo without source data.' },
      ],
      receipts: [],
      contradictions: [],
      unknowns: ['Token was not present in the current snapshot. Run local live mode or wait for the next refresh.'],
    };
  }

  const pool = pools[0] ?? null;
  const totalReserve = pools.reduce((sum, item) => sum + (item.reserveUsd ?? 0), 0);
  const totalVolume = pools.reduce((sum, item) => sum + (item.volume24hUsd ?? 0), 0);
  const ohlcv = pool ? snapshot.ohlcv?.[pool.address] ?? [] : [];
  const gtScore = num(info?.gt_score);
  const holders = num(info?.holders?.count);
  const top10 = holderTop10(info);
  const mintAuthority = securityValue(info?.mint_authority);
  const freezeAuthority = securityValue(info?.freeze_authority);
  const honeypot = securityValue(info?.is_honeypot);
  const fdvReserve = pool?.fdvUsd && totalReserve ? pool.fdvUsd / totalReserve : null;
  const volumeReserve = totalReserve ? totalVolume / totalReserve : null;
  const buyShare = pool?.buys24h !== null && pool?.sells24h !== null && pool.buys24h + pool.sells24h > 0
    ? pool.buys24h / (pool.buys24h + pool.sells24h)
    : null;

  const comparablePools = universe.filter((item) => item.baseToken.address !== address && item.reserveUsd !== null);
  const reservePercentile = percentile(comparablePools.map((item) => item.reserveUsd), totalReserve || null);
  const volumePercentile = percentile(comparablePools.map((item) => item.volume24hUsd), totalVolume || null);
  const medianReserve = median(comparablePools.map((item) => item.reserveUsd));

  const receipts = [];
  const addReceipt = (claim, value, endpoint, field) => {
    if (value !== null && value !== undefined && value !== '') receipts.push({ claim, value, endpoint, field, observedAt: generatedAt });
  };
  addReceipt('Token', info?.name || pool?.baseToken.name || pool?.baseToken.symbol, 'Token Info / pool relationships', 'name');
  addReceipt('Symbol', info?.symbol || pool?.baseToken.symbol, 'Token Info / pool relationships', 'symbol');
  addReceipt('Deepest pool', pool?.name, 'Megafilter / New / Trending pools', 'attributes.name');
  addReceipt('DEX', pool?.dexName, 'Pool relationships', 'dex');
  addReceipt('Total observed reserve (USD)', totalReserve || null, 'Megafilter / New / Trending pools', 'attributes.reserve_in_usd');
  addReceipt('24h volume across observed pools (USD)', totalVolume || null, 'Megafilter / New / Trending pools', 'attributes.volume_usd.h24');
  addReceipt('Pool age (hours)', pool?.ageHours, 'Pool data', 'attributes.pool_created_at');
  addReceipt('FDV (USD)', pool?.fdvUsd, 'Pool data', 'attributes.fdv_usd');
  addReceipt('24h price change (%)', pool?.priceChange24h, 'Pool data', 'attributes.price_change_percentage.h24');
  addReceipt('GT Score', gtScore, 'Token Info', 'gt_score');
  addReceipt('Holder count', holders, 'Token Info', 'holders.count');
  addReceipt('Top 10 holders (%)', top10, 'Token Info', 'holders.distribution_percentage');
  addReceipt('Mint authority', mintAuthority, 'Token Info', 'mint_authority');
  addReceipt('Freeze authority', freezeAuthority, 'Token Info', 'freeze_authority');
  addReceipt('Honeypot status', honeypot, 'Token Info', 'is_honeypot');
  addReceipt('OHLCV candles returned', ohlcv.length || null, 'Pool OHLCV', 'ohlcv_list');

  const unknowns = [];
  if (!info) unknowns.push('Token Info was unavailable, so security and holder claims are withheld.');
  if (holders === null) unknowns.push('Holder count is missing from CoinGecko Token Info.');
  if (top10 === null) unknowns.push('Holder concentration is missing; the agent does not treat it as zero.');
  if (mintAuthority === null) unknowns.push('Mint authority status is unknown.');
  if (freezeAuthority === null) unknowns.push('Freeze authority status is unknown.');
  if (!honeypot || honeypot === 'unknown') unknowns.push('Honeypot status is unknown.');
  if (!ohlcv.length) unknowns.push('No OHLCV candles were returned for the deepest observed pool.');

  const contradictions = [];
  if (pool?.priceChange24h > 25 && buyShare !== null && buyShare < 0.45) {
    contradictions.push('Price is up sharply over 24h while buys are a minority of transactions; verify whether a few large buys drove the move.');
  }
  if (fdvReserve !== null && fdvReserve > 20 && totalReserve < 250000) {
    contradictions.push(`FDV is ${fdvReserve.toFixed(1)}× observed reserve, so the headline valuation rests on thin liquidity.`);
  }
  if (volumeReserve !== null && volumeReserve > 5 && (totalReserve < 250000 || (pool?.ageHours !== null && pool.ageHours < 168))) {
    contradictions.push(`24h volume is ${volumeReserve.toFixed(1)}× observed reserve; churn is unusually high relative to depth.`);
  }
  if (gtScore !== null && gtScore >= 70 && unknowns.length >= 3) {
    contradictions.push('GT Score looks strong, but several security or holder fields are still missing.');
  }
  if (pool?.ageHours !== null && pool.ageHours < 24 && totalReserve >= 25000) {
    contradictions.push('Reserve looks established for a pool under 24 hours old; check whether liquidity is locked or can leave quickly.');
  }

  let riskPoints = 0;
  if (totalReserve < 5000) riskPoints += 3;
  else if (totalReserve < 25000) riskPoints += 2;
  else if (totalReserve < 100000) riskPoints += 1;
  if (pool?.ageHours !== null && pool.ageHours < 6) riskPoints += 2;
  else if (pool?.ageHours !== null && pool.ageHours < 24) riskPoints += 1;
  if (fdvReserve !== null && fdvReserve > 50 && totalReserve < 250000) riskPoints += 2;
  else if (fdvReserve !== null && fdvReserve > 20 && totalReserve < 250000) riskPoints += 1;
  if (mintAuthority && mintAuthority !== 'no') riskPoints += 2;
  if (freezeAuthority && freezeAuthority !== 'no') riskPoints += 2;
  if (honeypot === 'yes' || honeypot === 'true') riskPoints += 4;
  if (top10 !== null && top10 > 50) riskPoints += 2;
  else if (top10 !== null && top10 > 30) riskPoints += 1;
  riskPoints += Math.min(2, contradictions.length);

  const coverageFields = [pool, info, gtScore, holders, top10, mintAuthority, freezeAuthority, honeypot && honeypot !== 'unknown' ? honeypot : null, ohlcv.length ? ohlcv : null];
  const confidence = Math.round((coverageFields.filter((value) => value !== null && value !== undefined).length / coverageFields.length) * 100);
  let verdict = 'Investigate further';
  if (confidence < 35) verdict = 'Insufficient evidence';
  else if (riskPoints >= 7) verdict = 'Avoid for now';
  else if (riskPoints >= 4) verdict = 'Caution';

  const trace = [
    { step: 'Plan', detail: 'Resolve token identity, find the deepest Solana pool, inspect security, then cross-check market claims.' },
    { step: 'Gather pools', detail: `${pools.length} observed pool(s); deepest reserve selected for OHLCV and market checks.` },
    { step: 'Gather Token Info', detail: info ? 'GT Score, holder and authority fields loaded; missing fields preserved as unknown.' : 'Token Info unavailable; security claims withheld.' },
    { step: 'Compare', detail: `${comparablePools.length} other observed pools used for reserve and volume percentiles.` },
    { step: 'Verify', detail: `${receipts.length} claim receipts attached; ${contradictions.length} contradiction check(s) triggered; ${unknowns.length} unknown(s) disclosed.` },
    { step: 'Decide', detail: `${verdict} with ${confidence}% evidence coverage. This is a research triage label, not a trade recommendation.` },
  ];

  return {
    found: true,
    address,
    generatedAt,
    token: {
      name: info?.name || pool?.baseToken.name || 'Unknown token',
      symbol: info?.symbol || pool?.baseToken.symbol || 'UNKNOWN',
    },
    pool,
    pools,
    totalReserve,
    totalVolume,
    fdvReserve,
    volumeReserve,
    buyShare,
    reservePercentile,
    volumePercentile,
    medianReserve,
    comparableCount: comparablePools.length,
    gtScore,
    holders,
    top10,
    mintAuthority,
    freezeAuthority,
    honeypot,
    ohlcv,
    riskPoints,
    verdict,
    confidence,
    trace,
    receipts,
    contradictions,
    unknowns,
  };
}

export function memoMarkdown(result) {
  const lines = [
    `# ${result.token?.name ?? 'Token'} (${result.token?.symbol ?? 'UNKNOWN'}) — due-diligence memo`,
    '',
    `Verdict: ${result.verdict}`,
    `Evidence coverage: ${result.confidence}%`,
    `Observed at: ${result.generatedAt}`,
    `Token: ${result.address}`,
    '',
    '## Contradictions and checks',
    ...(result.contradictions.length ? result.contradictions.map((item) => `- ${item}`) : ['- No contradiction rule triggered.']),
    '',
    '## Unknowns',
    ...(result.unknowns.length ? result.unknowns.map((item) => `- ${item}`) : ['- No tracked field was missing.']),
    '',
    '## Receipts',
    ...result.receipts.map((item) => `- ${item.claim}: ${typeof item.value === 'number' ? item.value.toLocaleString('en-US', { maximumFractionDigits: 2 }) : item.value} (${item.endpoint}; ${item.field})`),
    '',
    'Data by CoinGecko. Research triage only, not financial advice or a trading signal.',
  ];
  return lines.join('\n');
}

export function patrolSnapshot({ snapshot, universe = normalizeUniverse(snapshot), limit = 8 }) {
  const deepestByToken = new Map();
  for (const pool of universe) {
    const current = deepestByToken.get(pool.baseToken.address);
    if (!current || (pool.reserveUsd ?? 0) > (current.reserveUsd ?? 0)) deepestByToken.set(pool.baseToken.address, pool);
  }
  return [...deepestByToken.values()]
    .sort((a, b) => (b.reserveUsd ?? 0) - (a.reserveUsd ?? 0))
    .slice(0, 24)
    .map((pool) => investigate({ address: pool.baseToken.address, snapshot, universe }))
    .filter((result) => result.found)
    .sort((a, b) => (b.riskPoints - a.riskPoints) || (b.confidence - a.confidence) || (b.totalReserve - a.totalReserve))
    .slice(0, limit)
    .map((result, index) => ({
      rank: index + 1,
      address: result.address,
      token: result.token,
      verdict: result.verdict,
      confidence: result.confidence,
      riskPoints: result.riskPoints,
      totalReserve: result.totalReserve,
      reason: result.contradictions[0] ?? result.unknowns[0] ?? 'No contradiction rule triggered; keep on routine watch.',
    }));
}

export function compareBaseline(baseline, current) {
  if (!baseline || !current?.found) return [];
  const changes = [];
  const pctChange = (before, after) => before && after !== null && after !== undefined ? (after - before) / before : null;
  const reserveChange = pctChange(baseline.totalReserve, current.totalReserve);
  const volumeChange = pctChange(baseline.totalVolume, current.totalVolume);
  if (reserveChange !== null && Math.abs(reserveChange) >= 0.2) changes.push(`Reserve changed ${(reserveChange * 100).toFixed(1)}% since baseline.`);
  if (volumeChange !== null && Math.abs(volumeChange) >= 0.5) changes.push(`24h volume changed ${(volumeChange * 100).toFixed(1)}% since baseline.`);
  if (baseline.verdict !== current.verdict) changes.push(`Verdict changed from ${baseline.verdict} to ${current.verdict}.`);
  if (baseline.mintAuthority !== current.mintAuthority) changes.push(`Mint authority changed from ${baseline.mintAuthority ?? 'unknown'} to ${current.mintAuthority ?? 'unknown'}.`);
  if (baseline.freezeAuthority !== current.freezeAuthority) changes.push(`Freeze authority changed from ${baseline.freezeAuthority ?? 'unknown'} to ${current.freezeAuthority ?? 'unknown'}.`);
  return changes;
}
