#!/usr/bin/env node
/**
 * Runs test layers and appends what happened to the ledger.
 *
 *   node tests/layers/run.js                    layers 1 to 60: server, sync and logic (no browser needed)
 *   node tests/layers/run.js --browser          layers 61 to 100 (needs Chrome, puppeteer-core and `npm run build`)
 *   node tests/layers/run.js --only=22,24,31-35 these layers only
 *   node tests/layers/run.js --seed=7           another master seed: every layer draws different choices
 *   node tests/layers/run.js --only=22 --layer-seed=3911057230
 *                                               one layer with exactly this seed, to reproduce a ledger entry
 *   --label="after the fix for 24"              a word about what the run was for, kept with every entry
 *   --ledger=path                               where entries go (docs/test-ledger.jsonl); --no-ledger writes none
 *
 * The exit code is 1 when a layer failed. See README.md in this folder.
 */
import { appendFileSync, mkdirSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, runLayer, seedFor, treeHash } from './harness.js';

/** The master seed of the campaign. A layer's own seed is made from it and the layer's number. */
export const CAMPAIGN_SEED = 20261202;

const args = Object.fromEntries(
  process.argv.slice(2).map((arg) => {
    const [name, value] = arg.replace(/^--/, '').split(/=(.*)/s);
    return [name, value ?? true];
  }),
);

const folder = path.join(ROOT, 'tests', 'layers', 'layers');
const files = readdirSync(folder)
  .filter((name) => /^\d{2,3}-.+\.js$/.test(name))
  .sort((a, b) => Number(a.split('-')[0]) - Number(b.split('-')[0]));

function wanted(id, kind) {
  if (typeof args.only === 'string') {
    return args.only.split(',').some((part) => {
      const [from, to = from] = part.split('-').map(Number);
      return id >= from && id <= to;
    });
  }
  return args.browser ? kind === 'browser' : kind !== 'browser';
}

const master = args.seed === undefined ? CAMPAIGN_SEED : Number(args.seed);
const tree = treeHash();
const run = `${new Date().toISOString()}-${Math.random().toString(36).slice(2, 6)}`;
const ledger = args['no-ledger'] ? null : path.resolve(ROOT, typeof args.ledger === 'string' ? args.ledger : 'docs/test-ledger.jsonl');
if (ledger) mkdirSync(path.dirname(ledger), { recursive: true });

let failed = 0;
let ran = 0;
let checks = 0;
const started = Date.now();

for (const file of files) {
  const layer = (await import(pathToFileURL(path.join(folder, file)).href)).default;
  if (!layer || Number(file.split('-')[0]) !== layer.id) throw new Error(`${file}: the layer's id does not match its file name`);
  if (!wanted(layer.id, layer.kind)) continue;
  const seed = args['layer-seed'] === undefined ? seedFor(master, layer.id) : Number(args['layer-seed']);
  const entry = await runLayer(layer, seed);
  ran += 1;
  checks += entry.checks;
  if (entry.result === 'fail') failed += 1;
  const line = { run, at: new Date().toISOString(), tree, node: process.version, ...(typeof args.label === 'string' ? { label: args.label } : {}), ...entry };
  if (ledger) appendFileSync(ledger, `${JSON.stringify(line)}\n`);
  const mark = entry.result === 'pass' ? 'pass' : 'FAIL';
  console.log(`${mark}  ${String(layer.id).padStart(3)}  ${layer.kind.padEnd(7)} ${String(entry.checks).padStart(7)} checks ${String(entry.ms).padStart(7)} ms  seed ${seed}  ${layer.name}`);
  if (entry.notes) for (const text of entry.notes) console.log(`        · ${text}`);
  if (entry.error) console.log(entry.error.replace(/^/gm, '        '));
}

console.log(`\n${ran} layers, ${ran - failed} passed, ${failed} failed, ${checks} checks, ${Math.round((Date.now() - started) / 1000)} s, code ${tree}, master seed ${master}`);
if (ran) {
  const { closeBrowser } = await import('./browser-kit.js');
  await closeBrowser();
}
if (!ran) {
  console.log('No layer matched.');
  process.exit(1);
}
// Some layers leave timers or sockets behind on purpose (a client that keeps trying); the run is over when the last layer is.
process.exit(failed ? 1 : 0);
