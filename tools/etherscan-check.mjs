#!/usr/bin/env node
/* Does Etherscan show this tree's source at these addresses?

   ETHERSCAN_API_KEY=… node tools/etherscan-check.mjs --chain <id> State=0x… App=0x…
   exit: 0 every address shows this tree's source · 1 one does not, or Etherscan would not answer

   `forge verify-contract --watch` exits 0 on `is already verified` as well as on a fresh verification,
   and Etherscan says that for any address whose code it can match to source it already holds. So its
   exit code does not say whose source a reader of the address page is shown. This reads that page's own
   source back and compares every file with the one on disk, byte for byte, and the compiler settings
   with the ones this tree's artifact was built under. Run `forge build` first: the artifact supplies the
   list of files, so a file missing on either side is a difference.

   The constructor arguments are printed and not judged: what they set is read off the contract itself. */
import { readFileSync, existsSync } from 'node:fs';

const API = process.env.ETHERSCAN_API || 'https://api.etherscan.io/v2/api';
const key = process.env.ETHERSCAN_API_KEY;
const argv = process.argv.slice(2);
const die = m => { console.error(`etherscan-check: ${m}`); process.exit(1); };
const pause = ms => new Promise(r => setTimeout(r, ms));

const at = argv.indexOf('--chain');
const chain = at === -1 ? '' : argv[at + 1];
const targets = argv.filter((_, i) => at === -1 || (i !== at && i !== at + 1)).map(a => a.split('='));
if (!/^\d+$/.test(chain)) die('need --chain <id>');
if (!key) die('ETHERSCAN_API_KEY is not set');
if (!targets.length) die('name at least one contract: State=0x…');
for (const [name, address] of targets) {
  if (!/^\w+$/.test(name) || !/^0x[0-9a-fA-F]{40}$/.test(address || '')) die(`${name}=${address ?? ''} is not Name=0x<40 hex>`);
}

/* The free key allows three calls a second, and says so with HTTP 200 and status 0. */
async function sourceOf(address) {
  const url = `${API}?${new URLSearchParams({ chainid: chain, module: 'contract', action: 'getsourcecode', address, apikey: key })}`;
  let said;
  for (let i = 0; i < 4; i++) {
    if (i) await pause(1500);
    try {
      const j = await (await fetch(url)).json();
      if (j.status === '1' && Array.isArray(j.result) && j.result.length === 1) return j.result[0];
      said = typeof j.result === 'string' ? j.result : j.message;
    } catch (e) { said = e.message; }
    if (!/rate limit/i.test(said)) break;
  }
  throw new Error(`Etherscan did not answer: ${String(said).replaceAll(key, '<key>')}`);
}

function differences(name, shown) {
  if (!shown.SourceCode) return ['it is not verified: Etherscan holds no source for it'];
  const path = `out/${name}.sol/${name}.json`;
  if (!existsSync(path)) return [`${path} is missing — run \`forge build\` first`];
  const { compiler, settings, sources } = JSON.parse(readFileSync(path, 'utf8')).metadata;
  const out = [];
  const same = (what, theirs, ours) => { if (String(theirs) !== String(ours)) out.push(`${what} is ${theirs} there and ${ours} here`); };

  /* A multi-file verification is the standard JSON input inside one extra pair of braces. */
  let input;
  try { input = JSON.parse(shown.SourceCode.slice(1, -1)); } catch { return ['its source is not a standard JSON input, so its files cannot be compared']; }
  same('the contract', `${shown.ContractFileName}:${shown.ContractName}`, Object.entries(settings.compilationTarget)[0].join(':'));
  same('the compiler', shown.CompilerVersion, `v${compiler.version}`);
  same('the optimizer', `${shown.OptimizationUsed === '1'}, ${shown.Runs} runs`, `${settings.optimizer.enabled}, ${settings.optimizer.runs} runs`);
  same('the EVM version', shown.EVMVersion, settings.evmVersion);
  same('viaIR', input.settings?.viaIR ?? false, settings.viaIR ?? false);

  const theirs = input.sources ?? {};
  for (const f of new Set([...Object.keys(sources), ...Object.keys(theirs)])) {
    if (!theirs[f]) out.push(`${f} is not there`);
    else if (!sources[f]) out.push(`${f} is there and not in this build`);
    else if (!existsSync(f) || theirs[f].content !== readFileSync(f, 'utf8')) out.push(`${f} is not the file in this tree`);
  }
  if (!out.length) console.log(`${name.padEnd(14)} ${shown.CompilerVersion} · ${shown.Runs} runs · ${shown.EVMVersion} · ${Object.keys(theirs).length} files, each this tree's\n${' '.repeat(15)}constructor arguments: ${shown.ConstructorArguments || 'none'}`);
  return out;
}

let bad = 0;
for (const [i, [name, address]] of targets.entries()) {
  if (i) await pause(400);
  let why;
  try { why = differences(name, await sourceOf(address)); } catch (e) { why = [e.message]; }
  for (const w of why) console.error(`etherscan-check: FAIL ${name} ${address}: ${w}`);
  if (why.length) bad++;
}
if (bad) die(`${bad} of ${targets.length} address(es) do not show this tree's source`);
console.log(`etherscan-check: ${targets.length} address(es) on chain ${chain} show this tree's source`);
