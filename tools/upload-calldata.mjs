#!/usr/bin/env node
/* The one call a vault signs to change the page, checked against the chain before it is printed.

   node tools/upload-calldata.mjs --chain 1 --app 0x… --pointers 0x…,0x… --rpc https://…
   node tools/upload-calldata.mjs …the same… --live      # after it executed: is it what App serves?

   Where a vault owns `App`, the chunks are written first by any funded key (`make chunks-write`).
   They do nothing until `App.setChunks` names them, and code on chain cannot be edited, so the vault
   signs that one call and nothing else.

   A signer sees a list of addresses, which says nothing about the page. This tool is what connects the
   two, and each signer runs it on their own checkout of the commit being uploaded: the bytes at those
   pointers, joined in that order, must be the gzip this tree builds. Only then does it print the call.
   `App` itself checks that a pointer holds a chunk and not which one, so a swapped pair would be
   accepted on chain and serve a page that does not inflate. Here it is a refusal.

   It sends nothing, and it does not build: `make upload-calldata` builds first, with the project's own
   flags. Exit 2 is an argument or a build to fix, 1 is a chain that disagrees.

   The calldata comes from `cast calldata`, not from an encoder written here: the oracle is never the
   thing under test. */
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';

const argv = process.argv.slice(2);
const arg = k => { const i = argv.indexOf('--' + k); return i < 0 ? undefined : argv[i + 1]; };
const stop = (code, ...lines) => { for (const l of lines) console.error(`upload-calldata: ${l}`); process.exit(code); };
const sha = b => createHash('sha256').update(b).digest('hex');
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const same = (a, b) => a.length === b.length && a.every((x, i) => x.toLowerCase() === b[i].toLowerCase());

/* Every argument before the first file or chain read, so a wrong one reads the same in a clean checkout
   as in a built one. */
const chain = arg('chain'), app = arg('app'), rpc = arg('rpc'), live = argv.includes('--live');
if (!/^[0-9]+$/.test(chain || '')) stop(2, `--chain takes a chain id, got ${JSON.stringify(chain)}`);
if (!ADDRESS.test(app || '')) stop(2, `--app takes App's 20-byte address and has no default, got ${JSON.stringify(app)}`);
if (!rpc) stop(2, '--rpc takes an endpoint: the chunks are read back from the chain');
const pointers = String(arg('pointers') || '').split(',').map(p => p.trim());
if (!pointers.every(p => ADDRESS.test(p))) {
  stop(2, `--pointers takes the chunk addresses in order, joined by commas, got ${JSON.stringify(arg('pointers'))}`,
    "  'make chunks-write' prints them on its POINTERS= line");
}
if (new Set(pointers.map(p => p.toLowerCase())).size !== pointers.length) stop(2, '--pointers names one address twice');

const dist = resolve(join(import.meta.dirname, '..'), arg('dist') || 'app/dist');
let gz, page, build;
try {
  build = JSON.parse(readFileSync(join(dist, 'build.json'), 'utf8'));
  gz = readFileSync(join(dist, 'index.html.gz'));
  page = readFileSync(join(dist, 'index.html'));
} catch (e) { stop(2, `the build in ${dist} cannot be read (${e.message}); 'make dapp-nodev' writes it`); }
if (build.dev !== false || String(build.chain) !== chain) {
  stop(2, `${dist} is not a non-dev build for chain ${chain}: build.json says dev ${build.dev}, chain ${build.chain}`);
}
if (!gz.length) stop(2, `${dist}/index.html.gz is empty`);

async function call(method, ...params) {
  let j;
  try {
    const r = await fetch(rpc, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
    j = await r.json();
  } catch (e) { stop(1, `${method}: no answer from ${rpc} (${e.message})`); }
  if (j.error) throw Object.assign(new Error(j.error.message), { data: j.error.data });
  if (typeof j.result !== 'string') stop(1, `${method}: ${rpc} sent no result`);
  return j.result;
}
const cast = (...a) => execFileSync('cast', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const read = async (sig, ...a) => {
  try { return await call('eth_call', { to: app, data: cast('calldata', sig, ...a) }, 'latest'); }
  catch (e) { return stop(1, `${sig} on ${app}: ${e.message}`); }
};
const word = h => { if (!/^0x[0-9a-fA-F]{64}$/.test(h)) stop(1, `${app} on chain ${chain} does not answer as App does`); return BigInt(h); };
const address = h => '0x' + word(h).toString(16).padStart(40, '0');

try {
  const at = Number(await call('eth_chainId'));
  if (String(at) !== chain) stop(1, `${rpc} answers chain ${at}, not the ${chain} this upload is for`);
  const owner = address(await read('owner()'));

  /* SSTORE2 writes one STOP byte and then the data, so the chunk is the code less its first byte. */
  const parts = [];
  for (const [i, p] of pointers.entries()) {
    const code = Buffer.from((await call('eth_getCode', p, 'latest')).slice(2), 'hex');
    if (!code.length) stop(1, `chunk ${i} ${p}: no code there on chain ${chain}`);
    if (code[0] !== 0) stop(1, `chunk ${i} ${p}: its code does not start with the 00 every chunk has, so it is not one`);
    parts.push(code.subarray(1));
  }
  const onchain = Buffer.concat(parts);
  if (!onchain.equals(gz)) {
    stop(1, 'the chunks are not the page this tree builds:',
      `  on chain  ${onchain.length} bytes  sha256 ${sha(onchain)}`,
      `  built     ${gz.length} bytes  sha256 ${sha(gz)}`,
      '  either the pointers are in another order, or this checkout is not the commit they were written from.');
  }
  const git = (...a) => { try { return execFileSync('git', ['-C', join(import.meta.dirname, '..'), ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch (e) { return ''; } };
  console.log(`commit    ${git('rev-parse', 'HEAD') || 'unknown'}${git('status', '--porcelain', '--', 'app', 'src', 'tools') ? ', with uncommitted changes: nobody else can reproduce this' : ''}`);
  console.log(`page      ${page.length} bytes  sha256 ${sha(page)}`);
  console.log(`payload   ${gz.length} bytes  sha256 ${sha(gz)}`);
  console.log(`chunks    ${pointers.length}, read from chain ${chain} and equal to the payload byte for byte`);

  const count = Number(word(await read('chunkCount()')));
  const now = [];
  for (let i = 0; i < count; ++i) now.push(address(await read('chunks(uint256)', String(i))));
  const gzipped = word(await read('gzipped()')) === 1n;
  const serves = same(now, pointers) && gzipped;
  if (live) {
    if (!serves) stop(1, `App ${app} does not serve this upload: it lists ${count} chunk(s) ${now.join(',')}, gzipped ${gzipped}`);
    console.log(`upload-calldata: App ${app} on chain ${chain} serves this page`);
    process.exit(0);
  }
  if (serves) stop(1, `App ${app} already serves this page, so there is nothing to sign`);

  /* Asked of the chain as the owner, so a locked App or a wrong address is found here and not by a vault
     after its signatures and its delay. */
  const data = cast('calldata', 'setChunks(address[],bool)', `[${pointers.join(',')}]`, 'true');
  try { await call('eth_call', { from: owner, to: app, data }, 'latest'); }
  catch (e) { stop(1, `App refuses this call from its owner ${owner}: ${e.message}${typeof e.data === 'string' ? ' ' + e.data : ''}`); }

  console.log('\nThe transaction to propose. Every signer compares these four lines with their own run:');
  console.log(`  from      ${owner}  (App's owner)`);
  console.log(`  to        ${app}`);
  console.log('  value     0');
  console.log(`  calldata  ${data}`);
  console.log('\nupload-calldata: the call was accepted in a simulation from the owner. After it executes, run make upload-verify');
} catch (e) { stop(1, String(e.stderr || e.message).trim().split('\n')[0]); }
