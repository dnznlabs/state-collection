#!/usr/bin/env node
/* Build the single-file dapp: app/src/index.html → app/dist/index.html, index.html.gz, build.json.

   node app/build.mjs [--chain 31337] [--dev] [--set NAME=value]... [--max-chunk 24000] [--budget N]

   Every __NAME__ token resolves from --set, then from the chain's broadcast logs: a deployed
   contract's name, uppercased, gives its checksummed address, and App's version argument gives
   VERSION. <NAME>_BLOCK is the block that contract was created in. There are no defaults here.
   --dev keeps the DEV-fenced blocks. --budget is the largest gzip, in bytes, this build may write.
   The steps themselves are in bundle.mjs, the shape of every value in values.mjs, the version
   string in version.mjs and the reading of a log in ../tools/broadcast.mjs, because this file does
   its work at import and nothing in it can be read by a test. */
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { creations } from '../tools/broadcast.mjs';
import Eth from './src/eth.js';
import { assertInlineScripts } from './inline-scripts.mjs';
import { assertScriptsParse } from './parse-scripts.mjs';
import { inline, stripDev, substitute, minify, size } from './bundle.mjs';
import { check, DEV_CHAINS } from './values.mjs';
import { marked } from './version.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const argv = process.argv.slice(2);
const flag = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const stop = msg => { console.error(msg); process.exit(1); };
const dev = argv.includes('--dev');
const chain = flag('chain', '31337');
/** A flag's value as a positive integer, or `d` where the flag is absent.

    `Number` is not the check it looks like: `Number('abc')` is `NaN`, `gz.length > NaN` is false,
    and a budget of `abc` therefore used to be no budget at all — a size gate that silently stops
    gating is worse than none. An empty make variable is the same hole by another route
    (`--budget` with nothing after it reads as the flag being absent), and `--max-chunk 0` divides
    by zero into `Infinity chunks of 0`. All of them are refused here, by name, before a byte is
    read. */
function count(k, d) {
  const i = argv.indexOf('--' + k);
  if (i < 0) return d;
  const raw = argv[i + 1];
  if (raw == null || raw === '') stop(`build: --${k} is given with no value; it takes a positive integer. Nothing was written`);
  if (!/^[0-9]+$/.test(String(raw)) || !Number.isSafeInteger(Number(raw)) || Number(raw) < 1) {
    stop(`build: --${k} ${JSON.stringify(String(raw))} is not a positive integer. Nothing was written`);
  }
  return Number(raw);
}
const maxChunk = count('max-chunk', 24000);
const budget = count('budget', null);

/* The chain's broadcast logs. `creations` decides what a log created and whether it can be
   trusted; this turns its answer into tokens. `logs` counts the files read, so "no log" and "a log
   that names nothing" are told apart.

   `set` is what `--set` carries. A name in it is the caller's to decide, so two scripts creating it
   is no longer this build's problem to refuse — which is what the refusal's own last clause
   recommends, and recommending a flag that changes nothing is worse than refusing without advice.

   A block belongs to one creation, so a name gets no <NAME>_BLOCK from the logs where two creations
   carry it, or where `--set` moves it to an address its log does not name: a page that reads events
   from another contract's block starts in the wrong place. `--set NAME_BLOCK=0x…` supplies it. */
function deployed(set) {
  const out = {}, from = {}, dir = join(root, 'broadcast');
  let logs = 0;
  if (!existsSync(dir)) return { out, from, logs };
  for (const script of readdirSync(dir).sort()) {
    const file = join(dir, script, chain, 'run-latest.json');
    if (!existsSync(file)) continue;
    logs++;
    const rel = ['broadcast', script, chain, 'run-latest.json'].join('/');
    /* One line, led by the file, whatever was thrown: node's parse error and a missing `cast` name
       no log of their own, and a parse error can quote the file's newlines back. */
    const unusable = why => stop(`build: ${rel}: ${why.replace(/\s*[\r\n]\s*/g, ' ')}`);
    let log, made;
    try { log = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { unusable(`cannot be read: ${e.message}`); }
    if (log === null) unusable('holds null, not a broadcast log');
    try { made = creations(log, rel); } catch (e) { unusable(e.message); }
    for (const c of made) {
      const name = c.name.toUpperCase(), block = `${name}_BLOCK`;
      /* Directory order used to decide which of two won, silently. */
      if (name in out) {
        if (!set.has(name)) stop(`build: ${c.name} is created by ${from[name]} and ${rel}, so which address __${name}__\n       takes is not this build's to pick. Deploy it in one script, or pass --set ${name}=0x…`);
        console.error(`build: ${c.name} is created by ${from[name]} and ${rel}; --set ${name} decides which address __${name}__ takes`);
        delete out[block]; delete from[block];
        continue;
      }
      /* Checksummed: the log is lowercase, and the same address two ways gzips to two sizes. */
      out[name] = Eth.checksum(c.address); from[name] = rel;
      /* The block as the log spells it. values.mjs judges the spelling; nothing converts it. */
      const moved = set.has(name) && set.get(name).toLowerCase() !== c.address.toLowerCase();
      if (c.block != null && !moved) { out[block] = c.block; from[block] = `${rel} (the block ${c.name} was created in)`; }
      if (name === 'APP' && c.args && c.args.length > 1) {
        let v;
        try { v = marked(c.args[1]); } catch (e) { stop(e.message.replace(/^build: /, `build: ${rel}: `)); }
        if (v != null) { out.VERSION = v; from.VERSION = `${rel} (App's version argument ${c.args[1]})`; }
      }
    }
  }
  return { out, from, logs };
}

/* Read before the logs, because the logs' own refusals defer to it: a malformed flag is refused
   before anything is read, and a name it carries is a name no log decides. */
const SET_KEY = /^[A-Z][A-Z0-9_]*$/;
const set = new Map();
argv.forEach((a, i) => {
  if (a !== '--set') return;
  const arg = argv[i + 1] || '', [k, ...v] = arg.split('='), value = v.join('=');
  if (!SET_KEY.test(k) || value === '') stop(`build: --set ${arg} is not NAME=value with NAME matching ${SET_KEY} and a non-empty value`);
  set.set(k, value);
});

let onchain, from, logs;
try { ({ out: onchain, from, logs } = deployed(set)); } catch (e) { stop(e.message); }
const values = { ...onchain, CHAIN_ID: chain };
const sources = { ...from, CHAIN_ID: '--chain' };
for (const [k, value] of set) {
  if (k in onchain) console.error(`build: --set ${k} overrides the log's ${onchain[k]} with ${value}`);
  values[k] = value; sources[k] = '--set';
}
try { check(values, sources); } catch (e) { stop(e.message); }

/* Off a dev chain the addresses have a record, and the build agrees with it or stops. The record's
   shape is the deployment record's; its writer is another task's and this build only reads it. */
if (!DEV_CHAINS.includes(chain)) {
  const rec = `deployments/${chain}.json`;
  if (!logs) stop(`build: no broadcast/*/${chain}/run-latest.json: the tracked deploy log for chain ${chain} is absent`);
  if (!existsSync(join(root, rec))) stop(`build: ${rec} is absent: a build for chain ${chain} is checked against its deployment record`);
  const contracts = JSON.parse(readFileSync(join(root, rec), 'utf8')).contracts || {};
  for (const [name, c] of Object.entries(contracts)) {
    const k = name.toUpperCase();
    if (k in values && values[k].toLowerCase() !== String(c.address).toLowerCase()) {
      stop(`build: __${k}__ is ${values[k]} from ${sources[k]}, and ${rec} records ${name} at ${c.address}`);
    }
  }
  for (const k of Object.keys(onchain)) {
    if (k === 'VERSION' || k.endsWith('_BLOCK')) continue;
    if (!Object.keys(contracts).some(n => n.toUpperCase() === k)) stop(`build: ${rec} has no record of __${k}__ (${values[k]} from ${sources[k]})`);
  }
}

let html = inline(join(here, 'src'));
if (!dev) html = stripDev(html);
const sub = substitute(html, values);
if (sub.missing.length) {
  console.error(`build: nothing to substitute for ${sub.missing.map(k => `__${k}__`).join(', ')} on chain ${chain}`);
  stop("       'make deploy' writes the broadcast logs these come from, or pass --set NAME=value");
}
html = minify(sub.out);
try { assertInlineScripts(html, 'app/dist/index.html'); assertScriptsParse(html, 'app/dist/index.html'); } catch (e) { stop(e.message); }

const { gz, chunks, headroom } = size(html, maxChunk);
/* What the page took, and every block the logs gave whether or not the page took it: a project reads
   that figure here before it has a token for it. No other unused value is printed. */
const logBlocks = Object.keys(onchain).filter(k => k.endsWith('_BLOCK') && !set.has(k));
for (const k of [...new Set([...sub.used, ...logBlocks])].sort()) console.log(`dapp: __${k}__ = ${values[k]}  (${sources[k]})`);
const line = `dapp: raw ${Buffer.byteLength(html)} bytes · gzip ${gz.length} bytes · ${chunks} chunk${chunks === 1 ? '' : 's'} of ${maxChunk} · ${headroom} bytes to the next · chain ${chain}${dev ? ' · dev overrides kept' : ''}`;
/* Every refusal is above the first write: a half-written dist is two files that disagree. */
if (budget != null && gz.length > budget) stop(`${line}\nbuild: the gzip is ${gz.length - budget} bytes over the ${budget}-byte budget; nothing was written`);
/* gzip is deterministic per zlib build, not across them. The bundle that ships is built by the
   node devbox pins, or it is not written. */
const pin = (() => { try { return Object.entries(JSON.parse(readFileSync(join(root, 'devbox.lock'), 'utf8')).packages).find(([k]) => k.startsWith('nodejs@'))[1].version; } catch (e) { return null; } })();
const node = process.versions.node;
if (!dev && pin !== node) stop(`build: node ${node} (zlib ${process.versions.zlib}) is not the pinned ${pin ?? 'version: devbox.lock names none'}; run this through 'devbox run --'. Nothing was written`);

mkdirSync(join(here, 'dist'), { recursive: true });
writeFileSync(join(here, 'dist/index.html'), html);
writeFileSync(join(here, 'dist/index.html.gz'), gz);
/* What this dist is, for whatever reads it next: an upload must not take a dev bundle, or one
   built for another chain. */
writeFileSync(join(here, 'dist/build.json'), JSON.stringify({ chain, dev, maxChunk, chunks, gzipBytes: gz.length, node, values: Object.fromEntries(sub.used.map(k => [k, values[k]])) }, null, 2) + '\n');
console.log(`${line} · node ${node} · zlib ${process.versions.zlib}`);
