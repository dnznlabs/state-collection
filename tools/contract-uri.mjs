#!/usr/bin/env node
/* Turn a minted ward #1 into the collection's `contractURI` string.

   node tools/contract-uri.mjs --state 0x… --renderer 0x… [--rpc http://…] [--no-verify] [--json]

   Prints the exact string to pass to `State.setContractURI`. The runbook pipes it; nobody edits it by
   hand, and nobody types a design or an address into it.

   **All three inputs to `preview` come off the chain, from `record(1)`.** That is the point of the
   script: a design transcribed into a runbook can
   differ from the design actually minted, and — the one no amount of care catches — an image rendered
   for the deploying key wears a hand ward #1 does not have, because `Hand.derive` reads the minter
   (`src/lib/Hand.sol:24`). Neither failure is reachable if the values are never spoken aloud. So this
   script takes no design and no address: give it two contract addresses and a chain.

   The record is split exactly as `src/lib/Design.sol` does (`:61`, `:67`, `:74`). Those three lines
   are the spec in Solidity; the constants below mirror them and nothing else may.

   **Verification is on by default.** It reads `tokenURI(1)` and asserts the image it carries is
   byte-equal to the one computed here, printing nothing to stdout and exiting 1 on a mismatch — so a
   URI this script emits has always been checked against the contract's own metadata. The contract-side
   half of that equality is already a test; this is the half that checks *this script* agrees with
   the contract, which no test covers. It costs one `eth_call`. `--no-verify` skips it, and exists only so the check can be
   switched off deliberately rather than forgotten: an opt-in would have put the guarantee one missing
   argument away from absent on the one path that matters, the runbook's.

   eth_call over fetch rather than `cast`, following tools/chain-doc.mjs: no dependency, and `cast`
   prints a Solidity string literal with escapes where this needs bytes back exactly. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const SEL = {
  record: '0x2c16cd8a', //   record(uint256)
  preview: '0xc27d6013', //  preview(uint64,address,uint8)
  tokenURI: '0xc87b56dd', // tokenURI(uint256)
};
const TOKEN_ID = 1n; // the collection's face is ward #1
const PLACEHOLDER = '<IMAGE>';
const SVG_PREFIX = 'data:image/svg+xml;base64,';
/* ERC-7572 says the returned string MAY be an offchain resource or an onchain JSON data string, and
   gives `data:application/json;utf8,{}` as that form. Note `;utf8,` is the ERC's spelling and is not
   RFC 2397 conformant (which defines `;charset=`); it is used here because consumers key off the ERC
   rather than the RFC. Kept deliberately, not an oversight. */
const JSON_PREFIX = 'data:application/json;utf8,';

const root = join(import.meta.dirname, '..');
const arg = (k, d) => {
  const i = process.argv.indexOf('--' + k);
  return i > 0 ? process.argv[i + 1] : (process.env[k.toUpperCase()] || d);
};
const flag = (k) => process.argv.includes('--' + k);
const die = (m) => { console.error(`contract-uri: ${m}`); process.exit(1); };

const rpc = arg('rpc', 'http://127.0.0.1:8545');
const state = arg('state') || die('need --state <address>');
const renderer = arg('renderer') || die('need --renderer <address>');

const word = (v) => BigInt(v).toString(16).padStart(64, '0');
async function ethCall(to, data) {
  const res = await fetch(rpc, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params: [{ to, data }, 'latest'] }),
  }).catch((e) => die(`no RPC at ${rpc} (${e.message}); 'make serve' starts one`));
  const { result, error } = await res.json();
  if (error) die(`eth_call ${data.slice(0, 10)} on ${to}: ${error.message}`);
  return Buffer.from(result.slice(2), 'hex');
}

/* ABI head/tail for one returned string, decoded by hand — same shape as tools/chain-doc.mjs. */
function decodeString(raw, what) {
  const offset = Number(raw.readBigUInt64BE(24));
  const length = Number(raw.readBigUInt64BE(offset + 24));
  const body = raw.subarray(offset + 32, offset + 32 + length);
  if (body.length !== length) die(`truncated ${what}: ${body.length} of ${length} bytes`);
  return body.toString('utf8');
}

// ---- 1. the record, and the three fields it packs ------------------------------------------------
const recRaw = await ethCall(state, SEL.record + word(TOKEN_ID));
const r = BigInt('0x' + recRaw.subarray(0, 32).toString('hex'));
if (r === 0n) die(`record(${TOKEN_ID}) is 0 on ${state} — ward #${TOKEN_ID} is not minted yet`);

// mirrors src/lib/Design.sol:61, :67, :74 — do not re-derive these shifts from anywhere else
const design = r & 0x7FFFFFFFFFFFFFFFn;
const index = (r >> 64n) & 0xFFn;
const minter = '0x' + ((r >> 72n) & ((1n << 160n) - 1n)).toString(16).padStart(40, '0');

// ---- 2. the image, rendered from exactly those three ---------------------------------------------
const svgCall = SEL.preview + word(design) + word(BigInt(minter)) + word(index);
const svg = decodeString(await ethCall(renderer, svgCall), 'preview()');
const image = SVG_PREFIX + Buffer.from(svg, 'utf8').toString('base64');

// ---- 3. the JSON ---------------------------------------------------------------------------------
/* The committed template is pretty-printed for review; what goes on chain is re-serialised compact
   here. `_contractURI` is a plain storage string (`src/State.sol:66`) at ~625 gas per byte, so the
   template's indentation must not reach the chain — and the output has to be identical whatever the
   template's formatting, which a textual substitution alone would not guarantee. */
const templatePath = join(root, 'docs/contract-uri.json');
const template = JSON.parse(readFileSync(templatePath, 'utf8'));
if (template.image !== PLACEHOLDER) die(`${templatePath} image is ${JSON.stringify(template.image)}, expected "${PLACEHOLDER}"`);
template.image = image;
const json = JSON.stringify(template);
const uri = JSON_PREFIX + json;

// ---- 4. verification against the contract's own metadata -----------------------------------------
// On by default: see the header. `--no-verify` is the deliberate escape, not the normal path.
if (!flag('no-verify')) {
  const tokenUri = decodeString(await ethCall(state, SEL.tokenURI + word(TOKEN_ID)), 'tokenURI()');
  const b64 = tokenUri.replace(/^data:application\/json;base64,/, '');
  if (b64 === tokenUri) die(`tokenURI(${TOKEN_ID}) is not a base64 JSON data URI: ${tokenUri.slice(0, 48)}…`);
  const onchain = JSON.parse(Buffer.from(b64, 'base64').toString('utf8')).image;
  if (onchain !== image) {
    console.error(`contract-uri: MISMATCH — the image computed here is not the image in tokenURI(${TOKEN_ID})`);
    console.error(`  computed ${image.length} bytes  ${image.slice(0, 64)}…`);
    console.error(`  tokenURI ${onchain.length} bytes  ${onchain.slice(0, 64)}…`);
    process.exit(1);
  }
  console.error(`contract-uri: verified — image is byte-equal to tokenURI(${TOKEN_ID})'s, ${image.length} bytes`);
}

if (flag('json')) {
  console.log(JSON.stringify({ design: design.toString(), mintIndex: Number(index), minter, uri }, null, 2));
} else {
  process.stdout.write(uri);
}
