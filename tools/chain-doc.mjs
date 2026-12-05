#!/usr/bin/env node
/* Extract the document the chain serves: App.html(), decoded, inflated and hashed.

   node tools/chain-doc.mjs --app 0x… [--rpc http://…] [--chain 31337]
                            [--out app/chain/index.html] [--expect app/dist/index.html]

   eth_call over fetch rather than `cast call`: cast prints a Solidity string literal with escapes,
   and the document has to come back byte-exact.

   On a gzipped App, `html()` is the bootstrap wrapper rather than the page, so hashing what the
   chain returns compares a loader with a document and never matches `app/dist/index.html`. The
   payload is therefore inflated as well, written beside the wrapper and hashed: `inflated sha256`
   is the hash that answers "is the page on chain the page we built". An uncompressed App prints
   neither, and its own `sha256` is that hash.

   `--expect <file>` makes it a comparison: the file's sha256 is printed beside the inflated one and
   a difference exits 1. The two documents can span any number of chunks on either side -- what is
   compared is one inflated document against one file, not a chunk list.

   `--app` is required and has no default. This tool keeps no lookup of its own: reading a broadcast
   log is one job for one reader per project (`$(DEPLOYED)` in `mk/10-forge.mk`), and a second
   reader here with its own filter is a second answer to the same question -- an earlier one had a
   CREATE-only filter, which a salted deploy never matches, so the tool silently read the wrong
   address. `make chain-doc` passes the address that reader found.

   The output lives under `app/chain/`, not forge's `out/`: `forge build --force` and `forge clean`
   empty `out/`, so a build running beside a check would delete the document it is checking.

   Every failure is one `chain-doc:` line and exit 1. A stack trace from this tool says where in
   this file the chain disagreed with the tree, which is never the question being asked. */
import { writeFileSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';

const HTML_SELECTOR = '0x33c34ac3'; // cast sig "html()"
/* src/App.sol's html(), byte for byte: what it puts in front of the base64 when `gzipped` is set. */
const BOOTSTRAP = '<!DOCTYPE html><html><head><meta charset="utf-8"><title>app</title>';

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };

/* One exit path for every refusal, so no failure in this file arrives as a trace. */
function die(msg) {
  console.error(`chain-doc: ${msg}`);
  process.exit(1);
}

const root = join(import.meta.dirname, '..');
const rpc = arg('rpc', 'http://127.0.0.1:8545');
const chain = arg('chain', '31337');
const out = join(root, arg('out', 'app/chain/index.html'));
const inflatedOut = out.replace(/(\.html)?$/, '.inflated.html');
/* Present-with-no-value is refused rather than read as absent: an empty make variable expands to
   exactly that, and silently dropping the comparison is how a check passes by not running. */
const expect = arg('expect');
if (argv.includes('--expect') && !expect) die('--expect is given with no value; it takes a file to compare against');

const app = arg('app');
if (!app) die("--app is required and has no default; 'make chain-doc' passes the address $(DEPLOYED) found");
if (!/^0x[0-9a-fA-F]{40}$/.test(app)) die(`--app "${app}" is not a 20-byte hex address`);

const sha256 = b => createHash('sha256').update(b).digest('hex');

/* Removed first, so a run that fails cannot leave the previous document standing in for this one.
   The inflated copy goes too: an App that stopped being gzipped would otherwise leave one behind. */
rmSync(out, { force: true });
rmSync(inflatedOut, { force: true });

/* Read before any network call: a missing --expect file is the caller's mistake and should not cost
   a chain round trip to discover, and a comparison that reads its two sides at different times is
   comparing two moments. */
let want;
if (expect) {
  try {
    want = readFileSync(join(root, expect));
  } catch (e) {
    die(`--expect ${expect} cannot be read (${e.code || e.message}); 'make dapp-nodev' writes it`);
  }
}

const res = await fetch(rpc, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({
    jsonrpc: '2.0', id: 1, method: 'eth_call',
    params: [{ to: app, data: HTML_SELECTOR }, 'latest'],
  }),
}).catch(e => die(`no RPC at ${rpc} (${e.message}); 'make serve' starts one`));

const body = await res.json().catch(e => die(`${rpc} answered something that is not JSON (${e.message})`));
if (body.error) die(`eth_call html() on ${app}: ${body.error.message}`);
if (typeof body.result !== 'string') die(`${rpc} answered eth_call with no result`);

/* ABI head/tail for a single returned string: a 32-byte offset, then a 32-byte length at that
   offset, then the bytes, right-padded to a word. An address with no code returns 0x, which is not
   that.

   THE OFFSET IS READ, NOT ASSUMED. `readBigUInt64BE(24)` takes the low 8 bytes of a 32-byte word
   and never looks at the other 24, so a return whose offset does not fit in 8 bytes became a
   plausible small one -- and an offset past the end of the buffer threw a RangeError from inside
   `node:internal/buffer`, which is a stack trace about this file where the header of this one
   promises a single `chain-doc:` line. A malformed return is an answer about the chain and reads
   as one. */
const raw = Buffer.from(body.result.slice(2), 'hex');
if (raw.length < 64) die(`html() on ${app} returned ${raw.length} bytes -- no App at that address on chain ${chain}`);
function abiWord(at, what) {
  if (at < 0 || at + 32 > raw.length) {
    die(`html() on ${app} returned a malformed ABI string: ${what} would be at byte ${at} of a ${raw.length}-byte return`);
  }
  for (let i = 0; i < 24; ++i) {
    if (raw[at + i] !== 0) {
      die(`html() on ${app} returned a malformed ABI string: ${what} at byte ${at} does not fit in 8 bytes`);
    }
  }
  return Number(raw.readBigUInt64BE(at + 24));
}
const offset = abiWord(0, 'the string offset');
const length = abiWord(offset, 'the string length');
const doc = raw.subarray(offset + 32, offset + 32 + length);
if (doc.length !== length) die(`truncated return: ${doc.length} of ${length} bytes`);
if (!length) die(`html() on ${app} is empty -- 'make chunks' uploads the document`);

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, doc);
console.log(`app      ${app} on chain ${chain} via ${rpc}`);
console.log(`document ${out}`);
console.log(`bytes    ${doc.length}`);
console.log(`sha256   ${sha256(doc)}`);

/* What the page is, as against what the chain hands a browser. On a gzipped App these differ and
   only this one can be compared with the tree. */
let served = doc;
let servedWhat = `html() on chain, uncompressed, ${doc.length} bytes`;
if (doc.subarray(0, BOOTSTRAP.length).toString('latin1') === BOOTSTRAP) {
  /* latin1, not utf8: the wrapper is ASCII either way, and a lossy decode of the one string this
     has to read back exactly is not worth the convenience. */
  const payload = doc.toString('latin1').match(/atob\("([^"]*)"\)/);
  if (!payload) die(`${out} starts with App's bootstrap but carries no atob() payload`);
  const gz = Buffer.from(payload[1], 'base64');
  let inflated;
  try {
    inflated = gunzipSync(gz);
  } catch (e) {
    die(`the payload html() returned does not inflate (${e.message}); the chunks may be out of order -- 'make chain-doc' writes ${out} to look at`);
  }
  writeFileSync(inflatedOut, inflated);
  console.log(`payload bytes    ${gz.length}`);
  console.log(`inflated         ${inflatedOut}`);
  console.log(`inflated bytes   ${inflated.length}`);
  console.log(`inflated sha256  ${sha256(inflated)}`);
  served = inflated;
  servedWhat = `the inflated payload, ${inflated.length} bytes`;
}

if (expect) {
  console.log(`expected         ${expect}`);
  console.log(`expected bytes   ${want.length}`);
  console.log(`expected sha256  ${sha256(want)}`);
  if (!served.equals(want)) {
    die(`the chain serves a different page from ${expect}: ${served.length} bytes on chain, ${want.length} built`);
  }
  console.log(`chain-doc: the chain serves the page this tree builds (${servedWhat})`);
}
