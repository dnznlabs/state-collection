#!/usr/bin/env node
/* The deployment record and its three checks.

   node tools/attest.mjs                       every deployments/<chainId>.json against its chain and this build
   node tools/attest.mjs --addresses           no chain: recompute each CREATE2 address from this build
   node tools/attest.mjs --record --chain <id> --rpc <url>     write deployments/<id>.json from the broadcast logs
   options: --dir deployments · --logs broadcast · --chain <id> (limits the first two to one record)
   exit: 0 everything matched · 1 a mismatch, a missing contract, or a chain that would not answer

   The default run answers two questions. Is the chain still what was recorded: `cast code` at each
   address, hashed, against the record's `codeKeccak`. And are those bytes the ones this tree
   builds: the same code against the artifact's `deployedBytecode`. An immutable is zero in the
   build and the real value on chain, so the comparison skips the artifact's own
   `immutableReferences` spans and then checks what the spans hold against the record's
   `immutables`, as a set, because a span's offset moves between compiler builds and its value
   does not. Spans come from the artifact: `forge inspect` has no field for them.

   Every read goes through `cast` at the record's own `rpc`. No key, so anyone can run it. */
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { create2, deployed } from './broadcast.mjs';

const argv = process.argv.slice(2);
const arg = (name, fallback) => { const i = argv.indexOf(`--${name}`); return i === -1 ? fallback : argv[i + 1]; };
const dir = arg('dir', 'deployments');
const logs = arg('logs', 'broadcast');
const only = arg('chain');

const cast = (...args) => execFileSync('cast', args, { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const keccak = code => execFileSync('cast', ['keccak'], { input: `0x${code}`, encoding: 'utf8' }).trim();
const lower = s => String(s).replace(/^0x/i, '').toLowerCase();
const firstLine = e => String(e.stderr || e.message).trim().split('\n')[0];

/* `out/<Name>.sol/<Name>.json` unless the entry names its own; a name two files declare has to. */
function artifact(name, entry) {
  let path = entry.artifact;
  if (!path) {
    const found = existsSync('out')
      ? readdirSync('out').map(d => join('out', d, `${name}.json`)).filter(p => existsSync(p))
      : [];
    if (found.length !== 1) throw new Error(`${found.length} artifacts named ${name}.json under out/ — run \`forge build\`, or name one in this entry's "artifact"`);
    [path] = found;
  }
  if (!existsSync(path)) throw new Error(`${path} is missing — run \`forge build\` first`);
  const j = JSON.parse(readFileSync(path, 'utf8'));
  const spans = Object.values(j.deployedBytecode.immutableReferences ?? {}).flat()
    .map(({ start, length }) => ({ start, length })).sort((a, b) => a.start - b.start);
  return { runtime: lower(j.deployedBytecode.object), creation: lower(j.bytecode.object), spans };
}

const held = (code, spans) => spans.map(({ start, length }) => code.slice(start * 2, (start + length) * 2)).sort();

/* Equal outside the spans. A list of differences, empty when it matches. */
function compareOutsideSpans(onChain, built, spans) {
  if (onChain.length !== built.length) return [`${onChain.length / 2} bytes on chain against ${built.length / 2} built`];
  const mask = s => spans.reduce((acc, { start, length }) => acc.slice(0, start * 2) + '0'.repeat(length * 2) + acc.slice((start + length) * 2), s);
  const a = mask(onChain), b = mask(built);
  if (a === b) return [];
  let n = 0, first = -1;
  for (let i = 0; i < a.length; i += 2) if (a.slice(i, i + 2) !== b.slice(i, i + 2)) { n++; if (first < 0) first = i / 2; }
  return [`${n} byte(s) outside the immutable spans differ from what this tree builds, first at ${first}`];
}

const treeCompiler = () => (readFileSync('foundry.toml', 'utf8').match(/^solc\s*=\s*"([^"]+)"/m) || [])[1] ?? null;

/* The record is committed and published, and its `rpc` is what every later check reads through, so
   it must be an endpoint anyone can use: a URL with credentials, a query string, or a path segment
   shaped like an API key is refused rather than written into the record. */
function keyed(url) {
  let u;
  try { u = new URL(url); } catch (e) { return 'is not a URL'; }
  if (u.username || u.password) return 'carries credentials';
  if (u.search) return 'carries a query string';
  if (u.pathname.split('/').some(s => s.length >= 20 && /[0-9]/.test(s) && /^[A-Za-z0-9_-]+$/.test(s))) return 'has a path segment shaped like an API key';
  return null;
}

function record() {
  const chain = arg('chain'), rpc = arg('rpc');
  if (!chain || !rpc) throw new Error('--record needs --chain <id> and --rpc <url>');
  const why = keyed(rpc);
  if (why) throw new Error(`the --rpc for a record ${why}; the record is published, so pass a public endpoint`);
  const answered = cast('chain-id', '--rpc-url', rpc);
  if (answered !== chain) throw new Error(`${rpc} answered chain id ${answered}, not ${chain}`);
  const contracts = {};
  for (const c of deployed(chain, logs)) {
    if (contracts[c.name]) throw new Error(`the logs for chain ${chain} create ${c.name} twice — a record holds one address per name`);
    const code = lower(cast('code', c.address, '--rpc-url', rpc));
    if (!code) throw new Error(`no code at ${c.address} (${c.name}) on chain ${chain}`);
    const art = artifact(c.name, {});
    const bad = compareOutsideSpans(code, art.runtime, art.spans);
    if (bad.length) throw new Error(`${c.name} at ${c.address}: ${bad[0]} — record from the commit that was deployed`);
    const entry = { address: cast('to-check-sum-address', c.address), codeKeccak: keccak(code), immutables: held(code, art.spans).map(v => `0x${v}`) };
    if (c.type === 'CREATE2') {
      /* What the address is a function of, so a later build can be asked whether it still computes it. */
      const init = lower(c.initCode);
      if (!init.startsWith(art.creation)) throw new Error(`${c.name}: the logged init code does not start with this build's creation code`);
      entry.create2 = { deployer: c.deployer, salt: c.salt, args: `0x${init.slice(art.creation.length)}` };
    }
    contracts[c.name] = entry;
  }
  if (!Object.keys(contracts).length) throw new Error(`the logs under ${logs}/ create nothing on chain ${chain}`);
  const out = {
    chainId: Number(chain),
    read: new Date().toISOString().slice(0, 10),
    commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    compiler: treeCompiler(),
    rpc,
    contracts,
  };
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${chain}.json`), `${JSON.stringify(out, null, 2)}\n`);
  console.log(`attest: wrote ${join(dir, `${chain}.json`)} — ${Object.keys(contracts).length} contract(s) at commit ${out.commit.slice(0, 7)}`);
}

/* A record that will not parse names itself, for the same reason the broadcast reader's does: the
   bare error names neither the file nor this tool. */
function readRecord(f) {
  const path = join(dir, f);
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (e) {
    throw new Error(`${path} cannot be read: ${e.message}`);
  }
}

function records() {
  const files = existsSync(dir) ? readdirSync(dir).filter(f => /^\d+\.json$/.test(f)).sort() : [];
  return files.map(f => ({ file: f, rec: readRecord(f) }))
    .filter(({ rec }) => !only || only === String(rec.chainId));
}

/* A record with no contracts in it would otherwise walk no addresses and report that none failed.
   A pass over nothing is not a pass, so it is refused, named, by both readers below: an empty
   `contracts` is a half-written record or a hand-made one, never a deployment. */
const emptyRecord = (file, rec) =>
  Object.keys(rec.contracts ?? {}).length === 0 &&
  `${join(dir, file)} records no contract: "contracts" is empty, and a pass over no address is not a pass — write it with \`make record\`, or delete it`;

let failures = 0;
const fail = (chain, contract, why) => { console.error(`attest: FAIL chain ${chain} · ${contract}: ${why}`); failures++; };

function addresses() {
  let recomputed = 0, plain = 0;
  for (const { file, rec } of records()) {
    const empty = emptyRecord(file, rec);
    if (empty) { fail(rec.chainId, '-', empty); continue; }
    for (const [name, entry] of Object.entries(rec.contracts ?? {})) {
      if (!entry.create2) { plain++; continue; }
      let art;
      try { art = artifact(name, entry); } catch (e) { fail(rec.chainId, name, e.message); continue; }
      const now = create2(entry.create2.deployer, entry.create2.salt, art.creation + lower(entry.create2.args));
      if (now !== entry.address.toLowerCase()) {
        fail(rec.chainId, name, `this tree's init code under the recorded salt computes ${now}, the record says ${entry.address} — the init code moved (source, compiler pin, settings or constructor arguments)`);
        continue;
      }
      recomputed++;
    }
  }
  if (failures) { console.error(`attest: ${failures} failure(s)`); process.exit(1); }
  console.log(`attest: ${recomputed} recorded CREATE2 address(es) recomputed from this build; ${plain} placed by CREATE, which follow a nonce and cannot be recomputed`);
}

function attest() {
  const all = records();
  if (!all.length) { console.error(`attest: no <chainId>.json under ${dir}/ — nothing to attest`); process.exit(1); }
  let matched = 0;
  for (const { file, rec } of all) {
    const chain = String(rec.chainId);
    if (file !== `${chain}.json`) { fail(chain, '-', `${file} declares chainId ${chain}`); continue; }
    const empty = emptyRecord(file, rec);
    if (empty) { fail(chain, '-', empty); continue; }
    if (!rec.rpc) { fail(chain, '-', 'no endpoint: put one in this record\'s "rpc"'); continue; }
    /* The chain is asked who it is first, so a redirected endpoint cannot pass one chain off as another. */
    let answered;
    try { answered = cast('chain-id', '--rpc-url', rec.rpc); } catch (e) { fail(chain, '-', `${rec.rpc} did not answer: ${firstLine(e)}`); continue; }
    if (answered !== chain) { fail(chain, '-', `${rec.rpc} answered chain id ${answered}`); continue; }
    console.log(`chain ${chain} · ${rec.rpc} · commit ${String(rec.commit).slice(0, 7)} · solc ${rec.compiler}`);
    for (const [name, entry] of Object.entries(rec.contracts ?? {})) {
      let code;
      try { code = lower(cast('code', entry.address, '--rpc-url', rec.rpc)); } catch (e) { fail(chain, name, `cast code failed: ${firstLine(e)}`); continue; }
      if (!code) { fail(chain, name, `no code at ${entry.address}`); continue; }
      const got = keccak(code);
      if (lower(got) !== lower(entry.codeKeccak)) { fail(chain, name, `the chain's code hashes to ${got}, the record says ${entry.codeKeccak}`); continue; }
      let art;
      try { art = artifact(name, entry); } catch (e) { fail(chain, name, e.message); continue; }
      const bad = compareOutsideSpans(code, art.runtime, art.spans);
      if (bad.length) {
        const pin = treeCompiler();
        fail(chain, name, bad[0] + (pin !== rec.compiler ? ` (recorded under solc ${rec.compiler}, this tree pins ${pin})` : ''));
        continue;
      }
      const want = (entry.immutables ?? []).map(lower).sort();
      const have = held(code, art.spans);
      if (JSON.stringify(want) !== JSON.stringify(have)) {
        fail(chain, name, `the ${have.length} immutable span(s) hold [${have.map(v => `0x${v}`).join(', ')}], the record says [${want.map(v => `0x${v}`).join(', ')}]`);
        continue;
      }
      matched++;
      console.log(`  ${name.padEnd(14)} ${entry.address}  matches this tree ${art.spans.length ? `outside ${art.spans.length} immutable span(s), each holding a recorded value` : 'byte for byte'}`);
    }
  }
  if (failures) { console.error(`attest: ${failures} failure(s)`); process.exit(1); }
  console.log(`attest: ${matched} recorded address(es) on ${all.length} chain(s) hold the bytes this tree builds`);
}

try {
  if (argv.includes('--record')) record();
  else if (argv.includes('--addresses')) addresses();
  else attest();
} catch (e) {
  console.error(`attest: ${e.message}`);
  process.exit(1);
}
