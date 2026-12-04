#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { investigate, memoMarkdown, normalizeUniverse, patrolSnapshot } from '../public/agent.js';

const args = process.argv.slice(2);
const snapshot = JSON.parse(await readFile(new URL('../public/live-snapshot.json', import.meta.url), 'utf8'));
const universe = normalizeUniverse(snapshot);

if (args.includes('--patrol')) {
  console.log(JSON.stringify(patrolSnapshot({ snapshot, universe, limit: 8 }), null, 2));
} else {
  const addressIndex = args.indexOf('--address');
  const address = addressIndex >= 0 ? args[addressIndex + 1] : universe[0]?.baseToken.address;
  if (!address) throw new Error('No token address available');
  const result = investigate({ address, snapshot, universe });
  console.log(args.includes('--json') ? JSON.stringify(result, null, 2) : memoMarkdown(result));
}
