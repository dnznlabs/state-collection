/* The rules the shipped page keeps. These are source tests and not behaviour tests on purpose: each
   one is a rule about every call site in the document, present and future, and a rule of that shape
   cannot be held by exercising one path.

   Two readings of the page. The rules about the wallet and the store read the inlined document, the
   one `inline()` in app/bundle.mjs composes from every source file: what they guard lives in
   wallet.js as much as in index.html, and a rule read off one file passes in silence once the code
   it guards moves to another. The rules about this page's own markup and its own endpoint table
   read app/src/index.html, where both live.

   Everything here reads with the DEV fences removed, because that is what ships: app/build.mjs
   strips a DEV-fenced block unless the build is --dev, and the dev overrides deliberately break some
   of these rules — the dev endpoint is also the dev wallet. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Model from '../app/src/model.js';
import { inline, stripDev } from '../app/bundle.mjs';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..', 'app/src');
const RAW = readFileSync(join(APP, 'index.html'), 'utf8');
const FENCE = '/*' + 'DEV' + '*/';
const FENCES = RAW.split(FENCE).length - 1;
const SRC = RAW.replace(/\/\*DEV\*\/[\s\S]*?\/\*DEV\*\//g, '');
/* The same two passes app/build.mjs makes, for the tests that scan code rather than text: block
   comments and whole-line // comments hold backticks and method names of their own, and a comment
   is not a call site. A trailing // comment carrying a backtick would still confuse the template
   scan below; it would read as an unexplained interpolation and fail, which is the safe direction. */
const code = text => text.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map(l => l.replace(/^\s+/, '')).filter(l => l && !l.startsWith('//')).join('\n');
const CODE = code(SRC);
/* The inlined document, the same three ways. */
const DOC_RAW = inline(APP);
const DOC_FENCES = DOC_RAW.split(FENCE).length - 1;
const DOC = stripDev(DOC_RAW);
const DOC_CODE = code(DOC);

test('the DEV fences are paired, and this file reads the document without them', () => {
  /* Both anchors, counted: a fence renamed on one side would otherwise leave every test below
     scanning either the whole document or none of it, in silence. */
  assert.ok(FENCES >= 2 && FENCES % 2 === 0, `index.html has ${FENCES} DEV fence markers: they come in pairs`);
  assert.ok(SRC.length < RAW.length, 'nothing was stripped');
  assert.ok(!SRC.includes(FENCE), 'a DEV fence survived the strip');
  assert.ok(DOC_FENCES >= FENCES && DOC_FENCES % 2 === 0, `the inlined document has ${DOC_FENCES} DEV fence markers: they come in pairs`);
  assert.ok(!DOC.includes(FENCE), 'a DEV fence survived the strip of the inlined document');
});

test('the wallet is asked for accounts, its chain, a signature and wallet_ actions, and nothing else', () => {
  const ALLOWED = ['eth_accounts', 'eth_requestAccounts', 'eth_chainId', 'eth_sendTransaction'];
  /* Every `.request(` in the document, classified by the expression it is called on. A gate that
     matched the spelling `P.request(` alone would pass an alias: two lines, `const w = P;` and
     `w.request({ method: 'eth_call' })`, ask the wallet for a read and name the wallet nowhere. So
     the receivers are an allowlist of their own, and a fourth one fails here rather than reading
     the chain through the wallet in silence.

     One receiver is allowed by where it is rather than by its name: `provider`, inside model.js,
     which holds no wallet and is handed whatever transport its caller chooses. Outside model.js the
     same spelling fails like any other. */
  const ON_WALLET = /\bP$/, ON_PAGE = /\bpageRead\(\)$/, ON_ONEOFF = /\bModel\.rpcProvider\([^;]*\)$/, ON_HANDED = /\bprovider$/;
  const MODEL_AT = DOC_CODE.indexOf('const Model = (() => {'), MODEL_END = DOC_CODE.indexOf('</script>', MODEL_AT);
  assert.ok(MODEL_AT >= 0 && MODEL_END > MODEL_AT, 'model.js is not where the inlined document should have it');
  const inModel = i => i > MODEL_AT && i < MODEL_END;
  const sites = [...DOC_CODE.matchAll(/\.request\(/g)]
    .map(m => ({ i: m.index, at: m.index + '.request'.length, before: DOC_CODE.slice(Math.max(0, m.index - 60), m.index) }));
  assert.ok(sites.length >= 8, `${sites.length} .request( calls found: the scan is probably not matching`);
  const calls = [];
  for (const s of sites) {
    const kind = ON_WALLET.test(s.before) ? 'wallet'
      : ON_PAGE.test(s.before) || ON_ONEOFF.test(s.before) || (inModel(s.i) && ON_HANDED.test(s.before)) ? 'endpoint' : null;
    assert.ok(kind, `.request( is called on something this test does not name: …${s.before.slice(-44)}.request(`);
    if (kind === 'wallet') calls.push(s);
  }
  assert.ok(calls.length >= 5, `only ${calls.length} wallet asks found: the scan is probably not matching`);
  /* Every ask, not only the ones spelled with a literal: a method built from a variable would read
     as no ask at all. */
  for (const s of calls) {
    const m = /^\(\{\s*method:\s*'([^']*)'/.exec(DOC_CODE.slice(s.at));
    assert.ok(m, `a wallet ask names no literal method: …${s.before.slice(-44)}.request${DOC_CODE.slice(s.at, s.at + 40)}`);
    assert.ok(ALLOWED.includes(m[1]) || m[1].startsWith('wallet_'), `the wallet is asked for ${m[1]}: reads go through pageRead()`);
  }
  /* Holding the provider under another name is allowed and `wire()` does it: the event guard needs
     the provider's own identity. What that name cannot do is transport, because `p.request(` is a
     receiver the loop above does not name and fails there.

     The transport taken off the provider is the case no receiver scan can see, so it is refused
     twice: `P.request` is only ever called, never bound or assigned, and `request` is never
     destructured out of anything. */
  for (const m of DOC_CODE.matchAll(/\bP\.request\b(.?)/g)) {
    assert.equal(m[1], '(', `P.request is captured rather than called: P.request${m[1]}`);
  }
  assert.deepEqual([...DOC_CODE.matchAll(/\{[^{}]*\brequest\b[^{}]*\}\s*=[^=]/g)].map(m => m[0].trim()), [],
    'request is destructured off a provider: an ask through it names no receiver');
});

test('the page asks a wallet to change network once, only on a press, and handles 4001 and 4902', () => {
  /* A wallet keeps a network per site and a phone has no picker, so a wallet on another chain can
     reach this one only if the page asks; a single-chain build has no other chain to link to. What
     keeps the ask defensible is that it waits for the visitor's press. */
  const M = 'wallet_switchEthereumChain';
  assert.equal(DOC_RAW.split(M).length - 1, 1, `${M} must appear exactly once in the document: one call site`);
  const at = DOC_CODE.indexOf('async function switchChain('), body = DOC_CODE.slice(at, DOC_CODE.indexOf('\nfunction ', at));
  assert.ok(at >= 0 && body.includes(M), 'the ask is not inside switchChain');
  for (const code of ['4001', '4902']) assert.ok(body.includes(`=== ${code}`), `switchChain does not handle ${code}`);
  /* Every call of the page's own switch and of switchChain, wallet.js included, sits on a line that
     assigns a click handler or is that handler's own call: nothing reaches the ask on load or connect. */
  const sites = [...DOC_CODE.matchAll(/^.*\b(?:netSwitch|switchChain)\(.*$/gm)].map(m => m[0])
    .filter(l => !/^(?:async )?function (?:netSwitch|switchChain)\(/.test(l));
  assert.ok(sites.length >= 2, `${sites.length} call sites found: the scan is probably not matching`);
  for (const l of sites) {
    assert.ok(/\.onclick\s*=|^const r = await Wallet\.switchChain\(/.test(l), `the switch is reached outside a press: ${l.slice(0, 120)}`);
  }
  assert.ok(/\.onclick\s*=.*netSwitch\(\)/.test(DOC_CODE), 'netSwitch is called from no click handler');
});

test('localStorage is reached through the one store helper, with keys from Model.storeKey', () => {
  const marks = [...DOC.matchAll(/\/\*store\*\//g)];
  assert.equal(marks.length, 2, 'the store helper needs both of its anchors');
  const from = marks[0].index, to = marks[1].index;
  const sites = [...DOC.matchAll(/localStorage\./g)].map(m => m.index);
  assert.equal(sites.length, 2, `${sites.length} localStorage calls: the helper has a get and a set`);
  for (const at of sites) assert.ok(at > from && at < to, 'a localStorage call sits outside the store helper');

  const decls = [...DOC.matchAll(/\b(K_[A-Z_]+) = Model\.storeKey\('([a-z]+)'(, [^)]*)?\)/g)];
  assert.ok(decls.length >= 3, `${decls.length} keys built by Model.storeKey`);
  /* A value read from or about a chain is keyed by chain id, and a
     preference is not — a visitor's theme does not change when they change chain. */
  const unkeyed = decls.filter(m => !m[3]).map(m => m[2]).sort();
  assert.deepEqual(unkeyed, ['off', 'theme', 'wallet']);

  /* One exception, named: the theme boot in <head> runs before model.js is inlined, so its key is
     the literal. The two are pinned to the same string here, which is what stops them drifting. */
  assert.equal(Model.storeKey('theme'), 'theme');
  const names = decls.map(m => m[1]);
  for (const m of DOC.matchAll(/store\.(?:get|set)\(([^,)]+)/g)) {
    const arg = m[1].trim();
    assert.ok(names.includes(arg) || arg === "'theme'", `store key ${arg} is not built by Model.storeKey`);
  }
});

test('no wallet is taken by position', () => {
  /* Both of these were the old page's way of choosing: the first announcement won and a second
     wallet was unreachable. Model.pickWallet makes the choice, and a visitor with two wallets and
     no remembered one gets a menu. */
  assert.ok(!DOC_CODE.includes('found[0]'), 'found[0] is back: the first announcement is not the choice');
  assert.ok(!DOC_CODE.includes('WALLETS[0]'), 'WALLETS[0] is back: the first announcement is not the choice');
});

test('every value written into markup goes through a sink', () => {
  /* The heads a template interpolation may have. esc and Model.ext are the two that may take a
     value from a provider; num and short can only ever return digits, hex or an em dash; cname
     reads the page's own table and falls back to num. */
  const SINKS = ['esc(', 'Model.ext(', 'cname(', 'short(', 'num('];
  /* The exceptions this test allows, by name: each is markup a sink above already built, assembled
     one line earlier in the same function. A new one is a deliberate addition here.

     `sub` and `val` were on this list and are not any more. They were the ledger row's two values,
     written raw by a `ledgerRow` the page assembled itself, so the escaping lived at each call site
     and this test could not see a call site that forgot — the sink it is named for was the one it
     did not hold. `Model.ledgerRow` now takes data and escapes it, and `model.test.mjs` asserts its
     output rather than anyone's source. Adding a name back here re-opens exactly that hole.

     `hold` is the burn disclosure, built by burnHTML() from the ward's id through `num` and
     `esc` and assembled one line before the ward route writes it; it is empty for a ward the visitor
     does not hold. */
  const MARKUP = ['rows', 'note', 'mark', 'hold'];
  const templates = [...CODE.matchAll(/`[^`]*`/g)].map(m => m[0]).filter(t => t.includes('<'));
  assert.ok(templates.length >= 5, `${templates.length} markup templates found: the scan is probably not matching`);
  for (const t of templates) {
    const holes = [...t.matchAll(/\$\{([^{}]*)\}/g)];
    /* A nested brace would make the scan above read past its own hole. None of them has one; this
       is what says so. */
    assert.equal(holes.length, (t.match(/\$\{/g) || []).length, `an interpolation nests braces: ${t.slice(0, 80)}`);
    for (const h of holes) {
      const v = h[1].trim();
      const ok = SINKS.some(s => v.startsWith(s)) || MARKUP.includes(v) || /^[A-Z][A-Z0-9_]*$/.test(v);
      assert.ok(ok, `\${${v}} reaches innerHTML through no sink`);
    }
  }
});

test('the endpoint table holds the three chains this project measured, and no fourth', () => {
  /* Adapted from the fragment's "the scaffold ships no public endpoint", which its own TODO says to
     replace in the change that fills the table. Reads go through the visitor's wallet
     when it is on this build's chain, through this table otherwise, so a visitor needs no wallet to
     view the collection. Each entry was measured before it was pinned, with one eth_chainId and one
     eth_blockNumber. A fourth chain, or a changed
     URL, is a new measurement and fails here until this list names it. */
  const m = /const PUBLIC_RPC = \{([^}]*)\}/.exec(SRC);
  assert.ok(m, 'PUBLIC_RPC is not declared as an object literal any more');
  const entries = [...m[1].matchAll(/(\d+):\s*'([^']*)'/g)].map(x => [x[1], x[2]]);
  assert.equal(m[1].replace(/(\d+):\s*'[^']*'/g, '').replace(/[\s,]/g, ''), '', `PUBLIC_RPC holds something other than chain: 'url' entries: ${m[1].trim()}`);
  assert.deepEqual(entries, [
    ['1', 'https://ethereum-rpc.publicnode.com'],
    ['11155111', 'https://ethereum-sepolia-rpc.publicnode.com'],
    ['31337', 'http://127.0.0.1:8545'],
  ], 'PUBLIC_RPC is not the three measured endpoints: measure a new one, then name it here');
  for (const [id, url] of entries) {
    assert.ok(id === '31337' ? /^http:\/\/127\.0\.0\.1:\d+$/.test(url) : url.startsWith('https://'), `chain ${id}'s endpoint is not over https: ${url}`);
  }
});
