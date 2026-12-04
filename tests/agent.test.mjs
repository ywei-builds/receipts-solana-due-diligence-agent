import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { compareBaseline, investigate, normalizeUniverse, patrolSnapshot } from '../public/agent.js';

const snapshot = JSON.parse(await readFile(new URL('../public/live-snapshot.json', import.meta.url), 'utf8'));
const universe = normalizeUniverse(snapshot);

test('snapshot contains Solana pools', () => {
  assert.ok(universe.length > 10);
  assert.ok(universe.every((pool) => pool.baseToken.address));
});

test('agent attaches receipts and discloses unknowns', () => {
  const address = universe[0].baseToken.address;
  const result = investigate({ address, snapshot, universe });
  assert.equal(result.found, true);
  assert.ok(result.receipts.length >= 5);
  assert.ok(result.trace.length >= 5);
  assert.ok(result.confidence >= 0 && result.confidence <= 100);
});

test('agent abstains for an unknown token', () => {
  const result = investigate({ address: '11111111111111111111111111111111', snapshot, universe });
  assert.equal(result.found, false);
  assert.equal(result.verdict, 'Insufficient evidence');
});

test('patrol ranks review queue', () => {
  const queue = patrolSnapshot({ snapshot, universe, limit: 5 });
  assert.equal(queue.length, 5);
  assert.equal(queue[0].rank, 1);
});

test('baseline comparison detects material reserve change', () => {
  const address = universe[0].baseToken.address;
  const current = investigate({ address, snapshot, universe });
  const changes = compareBaseline({ ...current, totalReserve: current.totalReserve / 2 }, current);
  assert.ok(changes.some((item) => item.includes('Reserve changed')));
});
