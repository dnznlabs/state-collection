#!/usr/bin/env node
/* This project's browser check, against the dev stack.

   node tools/uat/run.mjs --base http://127.0.0.1:3000 --rpc http://127.0.0.1:8545 --from 0x…
                          [--wallet-rpc [<chainId>=]<url>]… [--control]

   Exits non-zero on the first assertion that does not hold. --control drives the same rows at a
   page that cannot satisfy them and requires the run to FAIL: a driver that cannot fail has shown
   nothing, so `make uat` means nothing without `make uat-control` beside it.

   Nine sections, the seventh in two sittings, each sitting in its own browser context so nothing
   one leaves behind is read by the next: the dev query (1); no wallet at all (2); a phone with no
   wallet, and who else gets its app links (3); an injected wallet on this build's chain and what it
   is asked (4); two announcers (5); one relayed sitting per chain the page lists (6); a mint the
   chain refuses and one whose receipt does not come (6b); a wallet on
   another chain, refused at the button and at the press (7a); the network switch around the ask
   (7b); every control a 44 px target and the header one row (8); and a ward burned through the
   page (9), which runs on anvil only. A sitting this page's own configuration or its own read
   routing puts out of reach prints `n/a` with the reason instead of failing.

   **This driver opens the dev bundle only.** The first row needs `?rpc=`, and a build without
   --dev strips the block that reads it, so the bundle that ships is never loaded in a browser
   here: test/bundle.test.mjs is what holds the shipped bundle, by assembling it from the build's
   own steps and asserting what is in it and what is not.

   **A phone context hides horizontal overflow.** Chromium with `isMobile` lays the page out wider than
   the screen when something overflows and then zooms out to fit, so `scrollWidth - clientWidth` reads
   0 while the header runs past the edge. A row in a phone context asserts that the layout width
   equals the viewport instead. `widths()` uses a desktop context and is not affected. */
import { browser, watched, open, widths, injectWallets, relayTo, must, Miss } from './lib.mjs';
/* The device descriptors come from the package and not from lib.mjs, which is held byte-identical
   to the fragment's copy so the next sync is a file copy rather than a merge. */
import { devices } from 'playwright-core';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const all = k => process.argv.map((a, i) => (a === `--${k}` ? process.argv[i + 1] : null)).filter(Boolean);
const base = arg('base', 'http://127.0.0.1:3000').replace(/\/$/, '');
const rpc = arg('rpc', 'http://127.0.0.1:8545');
const from = arg('from');
const control = process.argv.includes('--control');
if (!from) { console.error('run.mjs: --from <address> is required'); process.exit(2); }

/* `admitted()`, spelled out rather than encoded by app/src/eth.js: the page's own codec cannot be
   the oracle for a check of the page's own decode. Read from a tool that is not this project's,
   `devbox run -- cast sig 'admitted()'`; it is absent from test/fixtures/abi/selectors.txt because
   tools/abi-vectors.sh generates that file and is held at the fragment's copy. */
const ADMITTED = '0x31eb4666';
/* The ten wings and their caps, in the chain's order, as the driver's own oracle for what the
   gallery's ledger must say. Not read off the page for the same reason the selector is not. */
const WINGS = ['veil', 'wrap', 'hair', 'hood', 'bars', 'plate', 'sunken', 'rim', 'ink', 'doubled'];
const CAPS = [40, 32, 36, 40, 18, 18, 10, 10, 28, 24];
/* `mint(uint64)` and `Invalid(uint8)`. The design view asks the chain for the mint as an `eth_call`
   before it enables `#mint` and again at the press. Spelled out from a tool that is not this
   project's, `devbox run -- cast sig`, for the reason `ADMITTED` is: sitting 7 asserts the selector's
   absence, so it may not come from the page. */
const MINT = '0xfb9d09c8', INVALID = '0x5f3b45f3';
const isMint = (m, p) => m === 'eth_call' && String((p[0] || {}).data || '').startsWith(MINT);
/* The chain names this page prints, and the two sentences it writes when a wallet is on a chain
   that is not this build's (app/src/index.html:472, :580, from `cname()` at :228 and `wrongNet()`
   at :236). The driver's own oracle, not read off the page, for the reason `WINGS` is not: a row
   that asked the page what its own refusal says would pass on any wording at all, including none. */
const CHAIN_NAMES = { 1: 'mainnet', 11155111: 'sepolia', 31337: 'anvil' };
const cname = id => CHAIN_NAMES[id] || `chain ${id}`;
const wrongNet = (built, wallet) => `mints go to ${cname(built)} and this wallet is on ${cname(wallet)}`;
const REFUSE_BUTTON = (built, wallet) => `${wrongNet(built, wallet)} · switch networks to mint`;
const REFUSE_SEND = (built, wallet) => `not sent · ${wrongNet(built, wallet)}`;
/* The transaction status line of this page. lib.mjs defaults to the scaffold's own selector, which
   is why it is a per-call option: this document has one status element and it is `#st`, rendered by
   the minting view (app/src/index.html:567). */
const STATUS = '#st';
const short = a => String(a).slice(0, 6) + '…' + String(a).slice(-4);
/* What this page may ask a wallet, in the browser rather than in the source. test/page.test.mjs's
   rule reads `pageRead()` as the endpoint; on this page `pageRead()` IS the wallet whenever one is
   connected on this build's chain, so at runtime the reads arrive here too. That is an accepted
   cost, and this list is it, named. */
const ASKED = ['eth_accounts', 'eth_requestAccounts', 'eth_chainId', 'eth_sendTransaction', 'eth_call', 'eth_getBalance', 'eth_getTransactionReceipt'];
const WALLET_A = { rdns: 'test.uat.first', name: 'First Test Wallet', accounts: [from], chainId: null };
/* Only this address's spelling is used — the second wallet signs nothing in any row below. */
const WALLET_B = { rdns: 'test.uat.second', name: 'Second Test Wallet', accounts: ['0x70997970C51812dc3A010C7d01b50e0d17dc79C8'], chainId: null };

/** One JSON-RPC call of the driver's own, over `url`. */
async function rpcCall(url, method, params) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  const j = await r.json();
  if (j.error) throw new Miss(`${method} at ${url}: ${j.error.message}`);
  return j.result;
}
const counted = url => { const seen = []; const r = relayTo(url); const f = (m, p) => { seen.push(m); return r(m, p); }; f.seen = seen; return f; };
const hexChain = id => '0x' + Number(id).toString(16);
/** `--wallet-rpc` as a table: `<chainId>=<url>` entries, and a bare URL for the page's own chain. */
function relayTable(pageChain) {
  const out = {};
  for (const v of all('wallet-rpc')) {
    const m = /^(\d+)=(.+)$/.exec(v);
    if (m) out[m[1]] = m[2]; else out[String(pageChain)] = v;
  }
  return out;
}

const said = [], na = [];
const say = s => { said.push(s); console.log('ok  ' + s); };
/** A row this page's own configuration or an undecided product question puts out of reach, named
    with the reason. Not a pass and not a failure: a project that has filled `PUBLIC_RPC` has done
    what the page's own notice tells it to, and a driver that calls that a fault is a driver that
    stops working at the first real project. */
const skip = (row, why) => { na.push(row); console.log(`n/a  ${row} — ${why}`); };
const text = (w, sel) => w.page.locator(sel).textContent();
const eyes = c => watched(c, { statusSelector: STATUS });

/** `admitted()`'s ten `uint16` words, decoded here. A static `uint16[10]` is ten inline 32-byte
    words, each count right-aligned in its own, so the driver reads the return itself and never
    asks the page what it means. */
function decodeAdmitted(hex) {
  const b = String(hex).replace(/^0x/, '');
  must(b.length === 640, `admitted() answered ${b.length / 2} bytes, not the 320 of ten inline words`);
  return [...Array(10)].map((_, i) => Number(BigInt('0x' + b.slice(i * 64, i * 64 + 64))));
}
/** The driver's own read of the ten counts, over `url`. */
const chainCounts = async (url, state) => decodeAdmitted(await rpcCall(url, 'eth_call', [{ to: state, data: ADMITTED }, 'latest']));
/** The ledger as elements, never as one text blob: a blob matches a word in an error sentence.
    Each row is the wing in `<b>`, what the page says it has admitted in `.sub`, and what is left
    in `.n` (app/src/index.html:376). */
const ledger = w => w.page.locator('.ledger .row').evaluateAll(rows => rows.map(r => ({
  wing: (r.querySelector('b') || {}).textContent, sub: (r.querySelector('.sub') || {}).textContent, n: (r.querySelector('.n') || {}).textContent,
})));
/** The gallery's ledger against the driver's own decode: ten rows, `W.WING`'s ten in order, each
    saying what the chain answered and what its cap leaves. */
function galleryHolds(rows, counts) {
  must(rows.length === 10, `the gallery's ledger has ${rows.length} rows, not the ten wings`);
  must(rows.map(r => r.wing).join(',') === WINGS.join(','), `the ledger names ${JSON.stringify(rows.map(r => r.wing))}, not the ten wings in order`);
  rows.forEach((r, i) => {
    must(r.sub === `${counts[i]} admitted`, `wing ${i} (${WINGS[i]}) says ${JSON.stringify(r.sub)} and the chain answers ${counts[i]}`);
    must(r.n === String(CAPS[i] - counts[i]), `wing ${i} (${WINGS[i]}) has ${JSON.stringify(r.n)} left of its cap ${CAPS[i]} against ${counts[i]} admitted`);
  });
}
/** The hash routes, because every view here is one. */
const go = (w, hash) => w.page.evaluate(h => { location.hash = h; }, hash);
/** The press, the way the page does it: the design route, a wing and a tone picked, `#mint` once
    the chain's answer has enabled it (`checkMint`), and then the minting view's own wording.
    `#mint`'s onclick asks the chain again and then routes to `#/mint`, where the send is made. */
async function press(w, { wing, tone }) {
  await go(w, '#/design');
  await w.page.locator(`.picks button[data-k=wing][data-v="${wing}"]`).click();
  await w.page.locator(`.picks button[data-k=tone][data-v="${tone}"]`).click();
  await w.page.locator('#mint:not([disabled])').waitFor();
  await w.page.locator('#mint').click();
  await w.page.locator(STATUS).waitFor();
  return wing;
}
/** Waits for the minting view to end in the one word it prints when the ward is in: `admitted`
    (app/src/index.html:624). Not a substring of a longer line — the page sets this text exactly. */
const admitted = w => w.page.waitForFunction(s => { const el = document.querySelector(s); return !!el && el.textContent.trim() === 'admitted'; }, STATUS);
/** Every line the status element showed, against the wording the page actually prints: the first,
   the one it waits on, the block it landed in, and the last (:567, :595, :618, :624). */
async function statusRead(w) {
  const seen = await w.seen();
  for (const line of ['confirm in your wallet', 'sent · waiting for the block', 'admitted']) {
    must(seen.includes(line), `the status line never read "${line}": ${JSON.stringify(seen)}`);
  }
  must(seen.some(s => /^in block \d+ · drawing$/.test(s)), `no status line read "in block <n> · drawing": ${JSON.stringify(seen)}`);
  return seen;
}
const key = (w, k) => w.page.evaluate(n => localStorage.getItem(n), k);

const b = await browser();
let failed = null;
try {
  /* ---- 1. the dev query: the page reads and writes through ?rpc=, with no wallet at all ------- */
  const w = await eyes(await b.newContext());
  /* What --control takes away is the dev query itself. This page still paints without it, because
     `PUBLIC_RPC` answers the reads, so the control reaches the page's own branches instead
     of stopping at the door: with no `?rpc=` and no wallet there is no account, and the account is
     what every row of this sitting rests on. The scaffold asked for `index.html` and leaned on the
     static server's redirect to drop the query, which fails inside `open()` for a reason about the
     server rather than about this page. */
  const devq = `?rpc=${encodeURIComponent(rpc)}&from=${from}`;
  await open(w, `${base}/${control ? '' : devq}`);
  say(control ? 'the page was opened with no dev query, which is what --control takes away' : 'the page saw ?rpc= and ?from=');

  must(await text(w, '#who') !== 'connect', 'the page shows no account: it took the no-wallet branch');
  /* `#view > .notice` and not `.notice`: route() replaces the whole view with one of its two
     refusal notices when it cannot read (app/src/index.html:761, :762), and that is this row's
     subject. The gallery nests a notice of its own inside the view while no ward has been minted
     (:379), so a sweep over every `.notice` reads an empty collection as a page that cannot read. */
  const refusals = await w.page.locator('#view > .notice').count();
  must(refusals === 0, `the view is ${refusals} of route()'s refusal notices rather than the collection`);
  say('the page took the provider branch');

  /* Elements and counts, never a text pattern: a pattern matches a word in an error sentence. */
  /* The page's own endpoint table, read off the page rather than assumed, and the one thing that
     decides which of the sittings below apply. The dev query overrides the table, so this sitting
     reads the same whether or not it is filled. */
  const own = await w.page.evaluate(() => ({ chain: String(CFG.chainId), state: CFG.state, pub: Object.assign({}, PUBLIC_RPC) }));
  const ownRpc = own.pub[own.chain] || null;
  const listed = [own.chain, ...Object.keys(own.pub)].filter((v, i, a) => a.indexOf(v) === i);
  const relays = relayTable(own.chain);

  /* The end-to-end decode: the page's ABI decode of a static `uint16[10]` return, against the
     driver's own, over the same ten rows the gallery shows. */
  const before = await chainCounts(rpc, own.state);
  galleryHolds(await ledger(w), before);
  const calls = w.count('eth_call', rpc);
  must(calls >= 1, `the page made ${calls} eth_call to ${rpc}`);
  say(`ten ledger rows, ${WINGS.length} wings in order, each reading the driver's own decode of admitted(): ${JSON.stringify(before)}, ${calls} eth_call counted from outside the page`);

  /* Where the click starts, so the send below is this press's and not the load's. */
  const atClick = w.rpc.length;
  const wing = await press(w, { wing: 0, tone: 1 });
  await admitted(w);
  await w.quiet();

  const sent = w.rpc.findIndex((c, i) => i >= atClick && c.method === 'eth_sendTransaction');
  must(sent >= atClick, 'the press sent nothing to the endpoint');
  must(w.count('eth_sendTransaction', rpc) === 1, `the page sent ${w.count('eth_sendTransaction', rpc)} transactions`);
  say(`one transaction sent, status lines seen: ${JSON.stringify(await statusRead(w))}`);

  /* Back on the gallery, because the press leaves the page on `#/mint`, whose ledger is the mint
     log's own rows and not the ten wings. */
  await go(w, '#/');
  await w.page.locator('.ledger .row').nth(9).waitFor();
  const after = await chainCounts(rpc, own.state);
  const moved = after.map((n, i) => n - before[i]);
  must(moved.filter(d => d !== 0).length === 1 && moved[wing] === 1,
    `admitted() went ${JSON.stringify(before)} → ${JSON.stringify(after)}: the press was in wing ${wing} (${WINGS[wing]})`);
  galleryHolds(await ledger(w), after);
  say(`one wing went up by one, wing ${wing} (${WINGS[wing]}), and its row reads ${JSON.stringify(`${after[wing]} admitted`)}`);

  /* What replaces the scaffold's refresh row, which asserted a control this page does not have:
     the same subject, that a re-read reaches the chain rather than a memo, through the one thing
     this page does have — a fresh load. */
  const reread = w.count('eth_call', rpc);
  await open(w, `${base}/${devq}`);
  galleryHolds(await ledger(w), after);
  must(w.count('eth_call', rpc) > reread, `a fresh load made ${w.count('eth_call', rpc) - reread} new eth_call to ${rpc}`);
  say(`a fresh load re-read the chain: ${reread} → ${w.count('eth_call', rpc)} eth_call, and the ten rows carry the new counts`);

  /* The empty sub-line, checked in the browser rather than in test/page.test.mjs. `Model.ledgerRow` always emits
     `<div class="sub">`, empty or not (app/src/model.js:63), and `.row .sub:empty{display:none}`
     (app/src/index.html:58) is the only thing that hides the empty one — a CSS rule with no test
     behind it. The rule is CSS, so a source-reading test would assert the stylesheet's text and
     stay green for a rule that no longer has its effect, which is how the rule gets deleted and
     the test stays green. `#/mine`'s by-wing ledger is where an empty sub is true: `myWards`
     passes `''` as the sub for every wing the account holds (app/src/index.html:393), while the
     gallery's ledger passes `<n> admitted` for all ten. Both are read, so "none" is shown to be
     this rule's doing and not the computed display of every `.sub` on the page. */
  const gallerySubs = await w.page.locator('.ledger .row .sub').evaluateAll(els => els.map(el => ({ text: el.textContent, display: getComputedStyle(el).display })));
  must(gallerySubs.length === 10 && gallerySubs.every(s => s.text !== '' && s.display !== 'none'),
    `the gallery's ten subs are not all filled and shown: ${JSON.stringify(gallerySubs)}`);
  await go(w, '#/mine');
  await w.page.locator('.ledger .row').first().waitFor();
  const mineSubs = await w.page.locator('.ledger .row .sub').evaluateAll(els => els.map(el => ({ text: el.textContent, display: getComputedStyle(el).display })));
  const empty = mineSubs.filter(s => s.text === '');
  must(empty.length > 0, `#/mine's by-wing ledger emitted no empty .sub for the rule to hide: ${JSON.stringify(mineSubs)}`);
  must(empty.every(s => s.display === 'none'), `an empty .sub at #/mine computes ${JSON.stringify(empty.map(s => s.display))}, not "none": the row carries a blank line where ledgerRow emitted nothing`);
  say(`#/mine's by-wing ledger emits ${empty.length} empty .sub of ${mineSubs.length}, each display:none by rule, while the gallery's ${gallerySubs.length} filled ones compute ${JSON.stringify([...new Set(gallerySubs.map(s => s.display))])}`);
  await go(w, '#/');
  await w.page.locator('.ledger .row').nth(9).waitFor();

  /* From the helper's 320. This page used to drop its three nav links below 720 px by rule, and this
     sweep started at 800 to step over it; the rule is gone, because a header whose
     destinations vanish on a phone has no navigation, so every width the helper knows must now
     show every link with nothing overflowing. `collection` is the one left out: on a phone it is
     hidden on purpose, the lockup being the same link, and section 8 holds both sides of that edge. */
  say(`no overflow and every nav link visible at ${(await widths(w, { nav: 'nav a[href]:not(#nav-g)' })).join(', ')} px`);

  /* The removal itself, by computed style, so a rule that comes back cannot hide behind a sweep that
     steps over it: at 360 px design and docs compute something other than `display: none`, and
     the lockup, which is the collection's link on a phone, where the header takes `collection` out of the
     row, still keeps the way back to it. Computed style and not a screenshot,
     because an element pushed off screen is still `block`; the sweep above is what checks they are
     on screen. */
  await w.page.setViewportSize({ width: 360, height: 800 });
  const narrow = await w.page.locator('#nav-d, #nav-docs').evaluateAll(as => as.map(a => getComputedStyle(a).display));
  must(narrow.length === 2 && narrow.every(d => d !== 'none'), `at 360px the nav links compute ${JSON.stringify(narrow)}: a destination is hidden`);
  must(await w.page.locator('a.lockup').isVisible(), 'at 360px the lockup is gone too, so there is no way back to the collection');
  say(`at 360 px the two nav links compute ${JSON.stringify(narrow)} and the lockup still reaches the collection`);

  /* ---- 2. no wallet and no dev query: the page says there is nothing to read through --------- */
  if (ownRpc) {
    skip('no wallet and no ?rpc=: the no-endpoint notice, and 0 eth_ requests',
      `this page has an endpoint of its own for chain ${own.chain} (${ownRpc}), so it has no no-endpoint branch to show`);
  } else {
    const w2 = await eyes(await b.newContext());
    await open(w2, `${base}/`);
    must(await w2.page.locator('#view > .notice').count() === 1, 'the page without an endpoint shows no notice');
    must((await text(w2, '#view > .notice')).includes('no way to read this network'), `the notice reads ${JSON.stringify(await text(w2, '#view > .notice'))}`);
    must(await text(w2, '#who') === 'connect', 'the page claims an account with no wallet');
    const eth = w2.rpc.filter(c => /^eth_/.test(c.method));
    must(eth.length === 0, `the page made ${eth.length} eth_ requests with no endpoint and no wallet: ${JSON.stringify(eth)}`);
    say('no wallet and no ?rpc=: the no-endpoint notice, and 0 eth_ requests from the page');
  }

  /* ---- 3. a phone with no wallet: the two app links, and who else is offered them ------------ */
  /* `phoneLinks()` is reachable. It is the one case a desktop run cannot
     reach, and a phone-sized viewport is not it — `isPhone()` reads `navigator.userAgentData.mobile`,
     then the user-agent's own words, then an iPad's touch points (app/src/wallet.js:180-185), none
     of which a resized desktop context changes. So each case below is its own context built from a
     device **descriptor**.

     The `https:` origin is load-bearing twice. `phoneLinks()` returns `[]` on anything but `https:`
     by design (app/src/wallet.js:191), and `navigator.userAgentData` is a secure-context-only API,
     so over `http:` it is absent and `isPhone()` answers on its user-agent branch instead of the
     first branch a phone takes — an `http:` row would exercise a different branch and pass for the
     wrong reason. Both are asserted below rather than assumed.

     There is no https server here, so the browser is served the document from its own bytes:
     fetched once from the dev server and fulfilled for the document request, so these rows ride
     the same build as every other sitting. Nothing else is answered. The page's own endpoint for
     this chain is on 127.0.0.1, and Chromium refuses a fetch from a public origin into the
     loopback address space (local network access), so the reads refuse
     into `S.error` and `route()` paints that — which the Connect menu does not depend on, and
     `who()` builds it either way (app/src/index.html:788).

     `Pixel 7` and not `iPhone 13`: measured,
     `devices['iPhone 13'].defaultBrowserType` is `webkit` while `browser()` launches chromium only
     (tools/uat/lib.mjs:12), so the iPhone descriptor would be a user-agent string inside a Chromium
     engine rather than the engine the descriptor names. A webkit build is on this machine; a second
     engine in this driver is not built. */
  const doc = await (await fetch(`${base}/`)).text();
  /* A host that resolves nowhere, and a path and a fragment that are both non-default: each link
     must carry this page's own host, path and fragment (app/src/wallet.js:192), and against a bare
     `https://host/` a link that carried only the host would pass. */
  const PHONE_HOST = 'phone.uat.invalid', PHONE_PATH = '/collection/', PHONE_HASH = '#/design';
  const PHONE_URL = `https://${PHONE_HOST}${PHONE_PATH}${PHONE_HASH}`;
  const HERE = PHONE_HOST + PHONE_PATH + PHONE_HASH;
  /** One phone-sitting context: this build's document over https, and nothing else answered. */
  const onHttps = async (opts, specs) => {
    const c = await b.newContext(opts);
    await c.route(() => true, route => (route.request().resourceType() === 'document'
      ? route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: doc })
      : route.abort()));
    if (specs) await injectWallets(c, specs.map(x => ({ ...x, chainId: hexChain(own.chain) })));
    const wp = await eyes(c);
    await open(wp, PHONE_URL);
    must(await wp.page.evaluate(() => location.protocol) === 'https:', 'the phone sitting is not on an https: origin, where phoneLinks() returns nothing by design');
    return wp;
  };
  /** The Connect menu's link rows, as the page built them. Elements and not a text blob, and the
      `href` as authored rather than as resolved, because the resolved form of a relative mistake
      still carries this origin. */
  const appLinks = wx => wx.page.locator('#who-menu a[href]').evaluateAll(as => as.map(a => ({ text: a.textContent, href: a.getAttribute('href') })));

  const wp1 = await onHttps({ ...devices['Pixel 7'] }, null);
  must(await wp1.page.evaluate(() => !!navigator.userAgentData && navigator.userAgentData.mobile === true),
    'the Pixel 7 context does not report navigator.userAgentData.mobile === true, so isPhone() is answering on a later branch than the one a phone takes');
  const links1 = await appLinks(wp1);
  must(links1.map(r => r.text).join(' · ') === 'open in MetaMask · open in Coinbase Wallet',
    `the Connect menu offers ${JSON.stringify(links1.map(r => r.text))}, not exactly the two app links`);
  /* Decoded, because the Coinbase link carries this page's URL as a percent-encoded query value
     and the MetaMask one carries it as a path (app/src/wallet.js:194). */
  for (const r of links1) must(decodeURIComponent(r.href).includes(HERE), `${JSON.stringify(r.text)} points at ${JSON.stringify(r.href)}, which does not carry this page's own ${HERE}`);
  must(await wp1.page.locator('#who-menu [data-a=pick]').count() === 0, 'the Connect menu offers a wallet to pick where none announced');
  say(`a Pixel 7 over https with no wallet: the Connect menu offers exactly ${JSON.stringify(links1.map(r => r.text))}, each carrying this page's own ${HERE}`);
  /* The rows as a thumb meets them: each link a block row at 44 px, and no label broken mid-phrase,
     which in a 118 px column is what they were. Opened at 320, the narrowest. */
  await wp1.page.setViewportSize({ width: 320, height: 800 });
  await wp1.page.locator('#who').click();
  const rows1 = await wp1.page.locator('#who-menu a[href]').evaluateAll(as => as.map(a => { const r = a.getBoundingClientRect(), m = a.closest('.menu'); return { text: a.textContent, display: getComputedStyle(a).display, full: Math.abs(r.width - (m.clientWidth)) < 2, w: Math.round(r.width), h: Math.round(r.height), lines: (() => { const g = document.createRange(); g.selectNodeContents(a); return new Set([...g.getClientRects()].map(q => Math.round(q.top))).size; })() }; }));
  must(rows1.every(r => r.display !== 'inline' && r.full && r.h >= 44 && r.w >= 44), `at 320 px the app links are ${JSON.stringify(rows1)}: not block rows at 44 px`);
  must(rows1.every(r => r.lines === 1), `at 320 px an app link breaks across lines: ${JSON.stringify(rows1)}`);
  const right1 = await wp1.page.locator('#who-menu').evaluate(m => m.getBoundingClientRect().right <= innerWidth && m.getBoundingClientRect().left >= 0);
  must(right1, 'at 320 px the open menu runs past the viewport');
  say(`at 320 px the app links are ${rows1.map(r => `"${r.text}" ${r.display} ${r.w} x ${r.h} on ${r.lines} line`).join(', ')}, and the menu sits inside the viewport`);

  const wp2 = await onHttps({ ...devices['Pixel 7'] }, [WALLET_A]);
  const links2 = await appLinks(wp2);
  must(links2.length === 0, `a phone with a wallet is offered ${JSON.stringify(links2.map(r => r.text))}`);
  /* The menu was built, so the zero above is the rule and not an empty element: the one wallet that
     announced handed back its account, and what the menu holds instead is the way out of it. */
  must(await wp2.page.locator('#who-menu [data-a=off]').count() === 1, `the menu holds no disconnect row either, so 0 link rows is an unbuilt menu rather than phoneLinks() declining: ${JSON.stringify(await wp2.page.locator('#who-menu *').evaluateAll(es => es.map(e => e.textContent)))}`);
  say('a Pixel 7 over https with one wallet injected: no link rows, and the connected wallet’s disconnect row in their place');

  const wp3 = await onHttps(undefined, null);
  must(await wp3.page.evaluate(() => !!navigator.userAgentData && navigator.userAgentData.mobile === false),
    'the default context does not report navigator.userAgentData.mobile === false, so this row is not the desktop case');
  const links3 = await appLinks(wp3);
  must(links3.length === 0, `the desktop context is offered ${JSON.stringify(links3.map(r => r.text))}`);
  must((await text(wp3, '#wsec .k')).includes('no wallet found'), 'the desktop context shows no no-wallet note either, so 0 link rows is an unbuilt menu rather than phoneLinks() declining');
  say('the default desktop context over https with no wallet: no link rows, and the no-wallet note in their place');

  /* ---- 4. an injected wallet on this build's chain, and what it is asked --------------------- */
  /* The scaffold's row here was the page's own endpoint beside a wallet, because there
     `pageRead()` is page-first. This page inverts it: a wallet connected on this build's
     chain IS `pageRead()` (app/src/index.html:215), so the reads go to the wallet and the page's
     own endpoint answers nothing while one is connected. That inversion is this row's subject, and
     it is the one configuration in which the two providers are told apart from outside. */
  const c3 = await b.newContext();
  const asked3 = await injectWallets(c3, [{ ...WALLET_A, chainId: hexChain(own.chain) }], counted(relays[own.chain] || rpc));
  const w3 = await eyes(c3);
  await open(w3, `${base}/`);
  const wing3 = await press(w3, { wing: 1, tone: 2 });
  await admitted(w3);
  await w3.quiet();
  const methods3 = [...new Set(asked3.map(a => a.method))].sort();
  for (const m of methods3) must(ASKED.includes(m) || m.startsWith('wallet_'), `the wallet was asked ${m}, which this page has no reason to ask of one`);
  must(asked3.some(a => a.method === 'eth_sendTransaction'), 'the wallet was never asked to send');
  must(asked3.some(a => a.method === 'eth_call'), 'the wallet was asked no read: with one connected on this chain it is what pageRead() returns');
  must(ownRpc === null || w3.count('eth_call', ownRpc) === 0, `${w3.count('eth_call', ownRpc)} eth_call went to the page's own endpoint ${ownRpc} while a wallet was connected on its chain`);
  await statusRead(w3);
  say(`the injected wallet on chain ${own.chain} was asked ${JSON.stringify(methods3)}, minted in wing ${wing3} (${WINGS[wing3]}), and the page's own endpoint ${ownRpc} answered 0 eth_call while it was connected`);

  /* ---- 5. two announcers: a menu, a choice, and the choice remembered only once it answered -- */
  const c4 = await b.newContext();
  const asked4 = await injectWallets(c4, [WALLET_A, WALLET_B].map(x => ({ ...x, chainId: hexChain(own.chain) })), counted(relays[own.chain] || rpc));
  const w4 = await eyes(c4);
  await open(w4, `${base}/`);
  must(await key(w4, 'wallet') == null, `the wallet key was ${JSON.stringify(await key(w4, 'wallet'))} before any pick`);
  await w4.page.locator('#who').click();
  const picks = w4.page.locator('#who-menu [data-a=pick]');
  must(await picks.count() === 2, `the Connect menu offers ${await picks.count()} wallets, not 2`);
  must(await key(w4, 'wallet') == null, 'the wallet key was written by opening the menu');
  await picks.nth(1).click();
  await w4.page.waitForFunction(() => document.getElementById('who').textContent !== 'connect');
  await w4.quiet();
  must(await text(w4, '#who') === short(WALLET_B.accounts[0]), `the header shows ${await text(w4, '#who')}, not ${short(WALLET_B.accounts[0])}`);
  must(await key(w4, 'wallet') === WALLET_B.rdns, `the wallet key is ${JSON.stringify(await key(w4, 'wallet'))}`);
  must(!asked4.some(a => a.rdns === WALLET_A.rdns && a.method !== 'eth_chainId' && a.method !== 'eth_accounts'), 'the wallet nobody picked was asked for more than its chain and its accounts');
  say(`two wallets announced: 2 rows in the Connect menu, picking the second connected ${short(WALLET_B.accounts[0])}, and the wallet key was stored only after (null → ${WALLET_B.rdns})`);

  /* ---- 6. the relay, once per chain the page lists ------------------------------------------- */
  /* The scaffold ships `PUBLIC_RPC` empty, so there this loop is one chain. This page lists three,
     and on any of them but the one the document was built for the two assertions below
     have nothing to read: a wallet on another chain is not what `pageRead()` returns
     (app/src/index.html:214–:215), so the page's own reads never reach the relay, and since the
     wrong-network guards (:472, :580) the press on another chain is refused by the page rather than
     relayed anywhere. Every listed chain but the build's is reported with that reason, whether or
     not this run was given a `--wallet-rpc` for it, and the chain the document was built for can
     never be skipped at all. Sitting 7 is where a wallet on another chain is now asserted. */
  for (const id of listed) {
    const url = relays[id];
    if (String(id) !== String(own.chain)) {
      skip(`the relay on chain ${id}`, `this page reads through a wallet only on chain ${own.chain}, the one it was built for, so on chain ${id} none of its reads reach a relay and its press is refused before any send — there is nothing here to relay${url ? ', the --wallet-rpc for it notwithstanding' : ''}`);
      continue;
    }
    must(url, `--wallet-rpc names no endpoint for chain ${id}, the chain this document was built for: pass --wallet-rpc ${id}=<url>`);
    const relay = counted(url);
    const c5 = await b.newContext();
    await injectWallets(c5, [{ ...WALLET_A, chainId: hexChain(id) }], relay);
    const w5 = await eyes(c5);
    await open(w5, `${base}/`);
    /* A wallet on this chain is what `pageRead()` returns, so this relay answers the reads as well
       as the send, and both are part of the row. */
    must(relay.seen.includes('eth_call'), `nothing was relayed for chain ${id}: the wallet was asked ${JSON.stringify(relay.seen)}`);
    const state5 = await w5.page.evaluate(() => CFG.state);
    const direct = await chainCounts(url, state5);
    galleryHolds(await ledger(w5), direct);
    const wing5 = await press(w5, { wing: 2, tone: 3 });
    /* Not `quiet()`: in this sitting the page's traffic goes through a binding this process
       answers, so nothing is ever in flight for `quiet()` to wait on. */
    await admitted(w5);
    must(relay.seen.includes('eth_sendTransaction'), `the send was not relayed for chain ${id}: the wallet was asked ${JSON.stringify(relay.seen)}`);
    await statusRead(w5);
    say(`--wallet-rpc relayed ${JSON.stringify([...new Set(relay.seen)].sort())} for chain ${id}: the ten rows agreed with a direct read at ${url} (${JSON.stringify(direct)}), and the mint in wing ${wing5} (${WINGS[wing5]}) went through it`);
  }

  /* ---- 6b. the mint the chain refuses, and the mint whose receipt does not come ------------------ */
  /* The wing fills between the check that enabled the button and the press: the driver lets the first
     answers through and then refuses as a node does, with code 2, spec 5's `wing full`, in the error's
     `data`. Over the dev query and not a wallet, because an injected relay can only reject with a message. */
  {
    const cF = await b.newContext();
    let full = false;
    await cF.route(url => url.href.startsWith(rpc), route => {
      let j = null;
      try { j = route.request().postDataJSON(); } catch (e) {}
      if (!full || !j || !isMint(j.method, j.params)) return route.continue();
      return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json',
        body: JSON.stringify({ jsonrpc: '2.0', id: j.id, error: { code: 3, message: 'execution reverted', data: INVALID + '2'.padStart(64, '0') } }) });
    });
    const wF = await eyes(cF);
    await open(wF, `${base}/${devq}`);
    await go(wF, '#/design');
    await wF.page.locator('.picks button[data-k=wing][data-v="0"]').click();
    await wF.page.locator('#mint:not([disabled])').waitFor();
    full = true;
    await wF.page.locator('#mint').click();
    await wF.page.waitForFunction(() => !['', 'checking…'].includes((document.getElementById('vmsg') || { textContent: 'left' }).textContent.trim()));
    await wF.quiet();
    const at = await wF.page.evaluate(() => ({ hash: location.hash, off: (document.getElementById('mint') || {}).disabled, why: (document.getElementById('vmsg') || {}).textContent }));
    must(at.hash === '#/design' && at.off === true && at.why === 'wing full' && wF.count('eth_sendTransaction', rpc) === 0,
      `a press on a wing that has just filled leaves ${JSON.stringify(at)} and ${wF.count('eth_sendTransaction', rpc)} sends, not the design with "wing full" beside a disabled button`);
    say('a press on a wing that filled since the check stays on the design: "wing full" beside a disabled button, 0 eth_sendTransaction');
    /* The refusal is about that design and not the page: once the wing has room, a new pick asks again. */
    full = false;
    await wF.page.locator('.picks button[data-k=tone][data-v="2"]').click();
    await wF.page.locator('#mint:not([disabled])').waitFor();
    await cF.close();
  }
  /* An account with nothing in it, at a node that does not check: the mint's eth_call is answered as a
     success, so what refuses is the page's own reading of the balance and not any node's wording. */
  {
    const poor = '0x000000000000000000000000000000000000bEEF';
    must(BigInt(await rpcCall(rpc, 'eth_getBalance', [poor, 'latest'])) === 0n, `${poor} holds something on this chain, so it cannot stand for an empty account`);
    const cP = await b.newContext();
    await cP.route(url => url.href.startsWith(rpc), route => {
      let j = null;
      try { j = route.request().postDataJSON(); } catch (e) {}
      if (!j || !isMint(j.method, j.params)) return route.continue();
      return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify({ jsonrpc: '2.0', id: j.id, result: '0x' + '1'.padStart(64, '0') }) });
    });
    const wP = await eyes(cP);
    await open(wP, `${base}/?rpc=${encodeURIComponent(rpc)}&from=${poor}`);
    await go(wP, '#/design');
    await wP.page.waitForFunction(() => { const e = document.getElementById('vmsg'); return !!e && e.textContent.trim() !== 'checking…'; });
    const why = (await text(wP, '#vmsg')).trim();
    must(await wP.page.locator('#mint').isDisabled() && why === 'this wallet holds less than the Ξ 0.005 fee', `an empty account is told ${JSON.stringify(why)}`);
    say(`an account that cannot cover the fee is not offered the mint: "${why}"`);
    await cP.close();
  }
  /* `?poll=1000` is the dev build's deadline. The receipt reads come back empty until the driver lets
     them through, which is a transaction nobody has mined yet as far as the page can tell. */
  {
    const relay = relayTo(rpc), seenW = [];
    let held = true;
    const cW = await b.newContext({ ...devices['Pixel 7'], viewport: { width: 375, height: 800 }, screen: { width: 375, height: 800 } });
    await injectWallets(cW, [{ ...WALLET_A, chainId: hexChain(own.chain) }], (m, p) => {
      if (isMint(m, p) || m === 'eth_sendTransaction') seenW.push([m, p[0]]);
      return held && m === 'eth_getTransactionReceipt' ? null : relay(m, p);
    });
    const wW = await eyes(cW);
    await open(wW, `${base}/?poll=1000`);
    await press(wW, { wing: 0, tone: 2 });
    const kw = wW.page.locator('#kw'), waits = async () => (await ledger(wW)).filter(r => r.wing === 'wait' && r.n === 'pending').length;
    await kw.waitFor();
    const size = await kw.evaluate(e => { const r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; });
    must((await text(wW, STATUS)).trim() === 'still pending' && await waits() === 1, `past the deadline #st reads ${JSON.stringify(await text(wW, STATUS))} with ${await waits()} pending rows`);
    must(size[0] >= 44 && size[1] >= 44, `keep waiting measures ${size.join('×')}`);
    must(await wW.page.locator('#mint').count() === 0, 'a mint is offered while one is pending');
    /* Pressed with the receipt still missing, it waits again and says so again. */
    await kw.click();
    await wW.page.waitForFunction(() => [...document.querySelectorAll('#log .row .n')].filter(n => n.textContent === 'pending').length === 2);
    await kw.waitFor();
    held = false;
    await kw.click();
    await admitted(wW);
    const sends = seenW.filter(([m]) => m === 'eth_sendTransaction');
    must(sends.length === 1, `waiting for one mint sent ${sends.length} transactions`);
    const i = seenW.findIndex(([m]) => m === 'eth_sendTransaction');
    must(i >= 2 && JSON.stringify(seenW[i - 1]) === JSON.stringify(['eth_call', seenW[i][1]]),
      `the wallet saw ${JSON.stringify(seenW)}: not the same mint asked of the chain, for the button and at the press, and then sent`);
    say(`a mint with no receipt reads "still pending" with keep waiting at ${size.join('×')}; pressed twice, it ends admitted on one send, and the chain was asked for that mint ${i} times before it`);
    await cW.close();
  }

  /* ---- 7a. a wallet on another chain: refused at the button and at the press ----------------- */
  /* Two assertions and not one, because either guard passing for the other's reason is what this
     sitting exists to catch. Guard 1 (app/src/index.html:472) leaves `#mint` disabled and writes
     why beside it, without asking any chain about a mint meant for another. Guard 2
     (:580) refuses the press itself, before `Wallet.send` (:587), and the wallet is asked no
     `eth_sendTransaction` — its chain and its accounts it is asked either way, so "nothing asked of
     the wallet" is not the row.

     It is also the one configuration in which a wallet is present and the page's own endpoint still
     answers: on another chain `walletReads()` is false (:214–:215), so the reads fall to
     `PUBLIC_RPC` and that path has a browser row again, which it has not had since the dev query is
     the only other thing that fills it. The wallet is injected with no relay, so anything that got
     past guard 2 would be recorded here as an ask and reach no chain at all. */
  const wrong = listed.find(id => String(id) !== String(own.chain));
  must(wrong, `this page lists only chain ${own.chain}, so no wallet can be put on another one`);
  const c6 = await b.newContext();
  const asked6 = await injectWallets(c6, [{ ...WALLET_A, chainId: hexChain(wrong) }]);
  const w6 = await eyes(c6);
  /* The driver's own request listener, for the one check `lib.mjs` cannot carry: it records url and
     method only (tools/uat/lib.mjs:28), and on the wrong chain every read is an `eth_call` to the
     same address, so method and url together cannot tell the mint's check from the gallery's
     reads. `lib.mjs` is held byte-identical to the fragment, so the calldata is read here. */
  const calls6 = [];
  w6.page.on('request', r => {
    if (r.method() !== 'POST') return;
    try { const j = r.postDataJSON(); if (j.method === 'eth_call') calls6.push(String((j.params[0] || {}).data || '')); } catch (e) {}
  });
  await open(w6, `${base}/`);
  must(await text(w6, '#who') !== 'connect', `the wallet on chain ${wrong} never connected, so the mint control was never built`);
  await go(w6, '#/design');
  await w6.page.locator('.picks button[data-k=wing][data-v="3"]').click();
  await w6.page.locator('.picks button[data-k=tone][data-v="1"]').click();
  /* `#vmsg` renders as `checking…` and the debounce is 250 ms (:464–:479), so the reading waits
     for that timer to have run — on any branch it takes, which is what makes this wait fair to a
     page without the guard. */
  await w6.page.waitForFunction(() => { const el = document.getElementById('vmsg'); return !!el && el.textContent.trim() !== 'checking…'; });
  await w6.quiet();
  const vmsg6 = (await text(w6, '#vmsg')).trim();
  const mint6 = await w6.page.locator('#mint').evaluate(el => ({ disabled: el.disabled, cls: el.className }));
  const validated = calls6.filter(d => d.toLowerCase().startsWith(MINT)).length;
  must(mint6.disabled, `#mint is offered to a wallet on chain ${wrong}: disabled=${mint6.disabled}, class ${JSON.stringify(mint6.cls)}, #vmsg ${JSON.stringify(vmsg6)}, and ${validated} of ${calls6.length} eth_call carried mint(uint64)`);
  must(mint6.cls.split(/\s+/).includes('off'), `#mint's class is ${JSON.stringify(mint6.cls)}, so it is not painted as the button that cannot be pressed`);
  must(vmsg6 === REFUSE_BUTTON(own.chain, wrong), `#vmsg reads ${JSON.stringify(vmsg6)} beside the disabled button, not this page's refusal ${JSON.stringify(REFUSE_BUTTON(own.chain, wrong))}`);
  must(validated === 0, `${validated} of ${calls6.length} eth_call carried mint(uint64) (${MINT}): the page asked a chain about a mint the wallet would send to chain ${wrong}`);
  const ownCalls6 = ownRpc === null ? 0 : w6.count('eth_call', ownRpc);
  must(ownRpc === null || ownCalls6 > 0, `the page's own endpoint ${ownRpc} answered 0 eth_call while a wallet was connected on chain ${wrong}`);
  say(`a wallet on chain ${wrong} is not offered the mint: #mint disabled with class ${JSON.stringify(mint6.cls)} and #vmsg "${vmsg6}", 0 of ${calls6.length} eth_call carrying mint(uint64), and the page's own endpoint ${ownRpc} answering ${ownCalls6} of them`);

  /* Two pokes, because the UI cannot reach either once the button is disabled. Re-enabled from outside and
     pressed, the press asks the same question again and refuses on the design view. Then guard 2 alone: the
     minting view entered as the press enters it, with `PENDING` set. */
  await w6.page.locator('#mint').evaluate(el => { el.disabled = false; });
  await w6.page.locator('#mint').click();
  await w6.page.waitForFunction(() => { const el = document.getElementById('vmsg'); return !el || el.textContent.trim() !== 'checking…'; });
  const poked6 = await w6.page.evaluate(() => ({ hash: location.hash, why: (document.getElementById('vmsg') || {}).textContent }));
  must(poked6.hash === '#/design' && poked6.why === REFUSE_BUTTON(own.chain, wrong), `the re-enabled button, pressed on chain ${wrong}, leaves ${JSON.stringify(poked6)}`);
  await w6.page.evaluate(() => { PENDING = { cfg: { ...D }, idx: IDX }; location.hash = '#/mint'; });
  /* `#done` is unhidden by the refusal and by the `catch` it reuses, so this waits for the minting
     view to have finished either way rather than for the wording this row asserts. */
  await w6.page.locator('#done:not([hidden])').waitFor();
  await w6.quiet();
  const methods6 = [...new Set(asked6.map(a => a.method))].sort();
  must(!asked6.some(a => a.method === 'eth_sendTransaction'), `the wallet on chain ${wrong} was asked ${JSON.stringify(methods6)}: eth_sendTransaction reached it, so the press was not refused`);
  const st6 = (await text(w6, STATUS)).trim();
  must(st6 === REFUSE_SEND(own.chain, wrong), `${STATUS} reads ${JSON.stringify(st6)} after the press, not this page's refusal ${JSON.stringify(REFUSE_SEND(own.chain, wrong))}`);
  const rows6 = await ledger(w6);
  must(rows6.length === 1 && rows6[0].n === 'failed' && rows6[0].sub === wrongNet(own.chain, wrong),
    `the minting view's log reads ${JSON.stringify(rows6)}, not one failed row carrying ${JSON.stringify(wrongNet(own.chain, wrong))}`);
  say(`the press refuses on chain ${wrong} with #mint re-enabled from outside the page, and so does the minting view entered without it: #st "${st6}", one failed log row, and the wallet asked only ${JSON.stringify(methods6)} — no eth_sendTransaction`);

  /* ---- 7b. the network switch, around the ask -------------------------------------------------- */
  /* What these rows cannot see: a switch. The injected wallet has a fixed chain and emits no events,
     so no sitting here moves a wallet; a row claiming one would be reporting the
     fixture's answer. What they hold is the page around the ask: the row is offered to a connected
     wallet on another chain and to nobody else, and the two refusals a wallet can give read as they
     should, in a menu that stays open. */
  const SWITCH = '#net-menu [data-a=switch]', UNKNOWN = `your wallet doesn't know ${cname(own.chain)} — add it there first`;
  await w6.page.locator('#who').click();
  must(await w6.page.locator(SWITCH).count() === 1, `a wallet on chain ${wrong} opens the header's menu and is offered no switch row`);
  const label7 = (await text(w6, SWITCH)).trim(), box7 = await w6.page.locator(SWITCH).boundingBox();
  must(label7 === `switch wallet to ${cname(own.chain)}`, `the switch row reads ${JSON.stringify(label7)}`);
  must(box7 && box7.width >= 44 && box7.height >= 44, `the switch row is ${box7 && Math.round(box7.width)} × ${box7 && Math.round(box7.height)} px, under 44 × 44`);
  say(`a wallet on chain ${wrong} is offered "${label7}" in the network section of the header's one menu, ${Math.round(box7.width)} × ${Math.round(box7.height)} px`);

  const c7 = await b.newContext();
  const w7 = await eyes(c7);
  await open(w7, `${base}/`);
  await w7.page.locator('#who').click();
  must(!(await w7.page.locator('#who-menu').isHidden()), 'the header\'s menu did not open with no wallet');
  must(await w7.page.locator(SWITCH).count() === 0, 'with no wallet connected the network menu offers a switch row');
  say('with no wallet connected the network menu offers no switch row');
  await c7.close();

  /* A wallet that refuses the switch with `code`, announced the way the fixture announces, and
     answering only its account and its chain: a refusing provider is what lib.mjs's wallet, which
     answers every wallet_ action with null, cannot be. */
  const refusing = async (context, code) => {
    const asked = [];
    await context.exposeFunction('__uat_refusing', m => { asked.push(m); });
    await context.addInitScript(([acc, chainId, code]) => {
      const provider = {
        request: async ({ method }) => {
          window.__uat_refusing(method);
          if (method === 'eth_accounts' || method === 'eth_requestAccounts') return [acc];
          if (method === 'eth_chainId') return chainId;
          if (method === 'wallet_switchEthereumChain') throw Object.assign(new Error('refused by the driver'), { code });
          throw new Error(`the refusing wallet has no endpoint for ${method}`);
        },
        on: () => {}, removeListener: () => {},
      };
      const info = { uuid: '00000000-0000-4000-8000-0000000000f7', name: 'Refusing Test Wallet', rdns: 'test.uat.refusing', icon: 'data:image/svg+xml,%3Csvg/%3E' };
      addEventListener('eip6963:requestProvider', () => dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: Object.freeze({ info, provider }) })));
    }, [from, hexChain(wrong), code]);
    return asked;
  };
  for (const [code, want] of [[4001, ''], [4902, UNKNOWN]]) {
    const c = await b.newContext(), asked = await refusing(c, code), w = await eyes(c);
    await open(w, `${base}/`);
    await w.page.locator('#who').click();
    await w.page.locator(SWITCH).click();
    await w.quiet();
    const asks = asked.filter(m => m === 'wallet_switchEthereumChain').length;
    const open7 = !(await w.page.locator('#who-menu').isHidden());
    const msg = await w.page.locator('#netmsg').evaluate(el => el.hidden ? '' : el.textContent.trim());
    must(asks === 1, `the press asked wallet_switchEthereumChain ${asks} times of a wallet refusing ${code}`);
    must(open7, `the network menu closed after a ${code} refusal`);
    must(msg === want, `after a ${code} refusal the menu reads ${JSON.stringify(msg)}, not ${JSON.stringify(want)}`);
    say(code === 4001 ? 'a declined switch (4001) leaves the menu open and says nothing, asked once'
      : `a switch the wallet cannot make (4902) reads "${msg}" in the open menu, asked once`);
    await c.close();
  }

  /* ---- 8. every control a 44 px target, and the header one row ------------------------------- */
  /* Six routes at four phone widths, each a fresh load in a Pixel 7 context at that width (Pixel 7
     for the reason section 3 gives), and the header's one menu opened on each so its rows are graded
     with the rest. A control is anything a visitor can press; it holds if its box is 44 x 44 or more.
     Figures per route and width, not a pass line: the table is the evidence.

     Exempt, by name and not by selector match, each for the reason given. A row that matched none
     says so, because on this build's chain some of them do not exist: */
  const EXEMPT = [
    { route: '#/docs', sel: '.doc pre a', why: 'an address inside a cast command in a code block: a word in a line of code, constrained by that line (WCAG 2.5.8, inline). Only a chain with an explorer links it; on one without, it is a <span>' },
  ];
  const CONTROLS = 'a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button], .menu div[data-t], .menu div[data-a]';
  const WIDTHS8 = [320, 375, 390, 412], ROUTES8 = ['#/', '#/ward/1', '#/mine', '#/mint', '#/design', '#/docs'];
  const grade = ([sel, exempt]) => {
    const out = [], ex = exempt.length ? [...document.querySelectorAll(exempt.join(','))] : [];
    let skipped = 0;
    for (const el of document.querySelectorAll(sel)) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || getComputedStyle(el).visibility === 'hidden') continue;
      if (ex.includes(el)) { skipped++; continue; }
      if (r.width < 44 || r.height < 44) out.push(`${el.id ? '#' + el.id : el.tagName.toLowerCase()} "${el.textContent.trim().slice(0, 24)}" ${Math.round(r.width)} x ${Math.round(r.height)}`);
    }
    return { failing: out, skipped, graded: document.querySelectorAll(sel).length };
  };
  const cells = [], matched = EXEMPT.map(() => 0);
  for (const width of WIDTHS8) {
    const row = [];
    for (const route of ROUTES8) {
      const c = await b.newContext({ ...devices['Pixel 7'], viewport: { width, height: 800 }, screen: { width, height: 800 } });
      const w = await eyes(c);
      await open(w, `${base}/${route}`);
      await w.quiet();
      const exempt = EXEMPT.filter(x => x.route === route).map(x => x.sel);
      const shut = await w.page.evaluate(grade, [CONTROLS, exempt]);
      await w.page.locator('#who').click();
      must(!(await w.page.locator('#who-menu').isHidden()), `at ${width} px on ${route} the header's menu did not open`);
      const menu = await w.page.evaluate(grade, ['#who-menu ' + CONTROLS.split(', ').join(', #who-menu '), []]);
      const head = await w.page.evaluate(() => {
        const R = e => e.getBoundingClientRect(), nav = R(document.querySelector('nav')), l = R(document.querySelector('a.lockup')), n = R(document.querySelector('.navr'));
        return { oneRow: Math.abs(n.top - l.top) < l.height && Math.abs(n.bottom - l.bottom) < l.height, inside: l.left >= nav.left - 0.5 && n.right <= nav.right + 0.5 && Math.max(...[...document.querySelector('a.lockup').children].map(c => R(c).right)) <= n.left && R(document.querySelector('a.lockup svg')).width >= 16, layout: document.documentElement.clientWidth, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth };
      });
      EXEMPT.forEach((x, i) => { if (x.route === route) matched[i] += shut.skipped; });
      const failing = shut.failing.concat(menu.failing.map(f => 'menu ' + f)), graded = shut.graded - shut.skipped + menu.graded;
      must(failing.length === 0, `at ${width} px on ${route}, ${failing.length} of ${graded} controls are under 44 x 44: ${failing.join('; ')}`);
      must(head.overflow <= 0, `at ${width} px on ${route} the page overflows by ${head.overflow} px`);
      must(head.oneRow, `at ${width} px on ${route} the header is not one row`);
      /* A phone's row has no `collection` and no theme button: the lockup is the one and the open
         menu holds the other. */
      must(!(await w.page.locator('#nav-g').isVisible()) && !(await w.page.locator('#theme-btn').isVisible()) && await w.page.locator('#who-menu .themes').isVisible(), `at ${width} px on ${route} the header is not folded`);
      /* A phone context lays the page out wider than the screen when something overflows and then
         zooms out to fit, so scrollWidth equals clientWidth and the overflow reads 0: the layout
         width itself is the check, .navr must end inside nav, and the wordmark must end before
         .navr starts, with the mark at its own 16 px: a lockup squeezed by flex either spills its text
         under the row or squashes the mark, and keeps its own box clear either way. */
      must(head.layout === width && head.inside, `at ${width} px on ${route} the header does not fit: layout width ${head.layout}, lockup and .navr clear of each other and inside nav: ${head.inside}`);
      must(w.errors.length === 0, `at ${width} px on ${route} the page threw: ${w.errors.join('; ')}`);
      row.push(`${route} 0/${graded}`);
      await c.close();
    }
    cells.push(`${width}: ${row.join(' · ')}`);
  }
  /* And only a phone's. From 721 px up the header has all of it: the folded header is the phone's, and
     applying it at every width is the defect this holds. 720 and 721 are the two sides of the edge. */
  const wide = [];
  for (const width of [720, 721, 1280]) {
    const c = await b.newContext({ viewport: { width, height: 800 } }), w = await eyes(c), phone = width <= 720;
    await open(w, `${base}/`);
    await w.quiet();
    const seen = s => w.page.locator(s).isVisible();
    must(await seen('#nav-g') === !phone && await seen('#theme-btn') === !phone, `at ${width} px collection is ${await seen('#nav-g') ? 'shown' : 'hidden'} and the theme button ${await seen('#theme-btn') ? 'shown' : 'hidden'}`);
    const marks = await w.page.evaluate(() => ({ on: document.getElementById('nav-g').classList.contains('on'), title: ['a.lockup', 'a.lockup b'].map(s => getComputedStyle(document.querySelector(s)).textDecorationLine).join() }));
    must(marks.on && marks.title === 'none,none', `at ${width} px on the gallery the page marks ${JSON.stringify(marks)}`);
    const fit = await w.page.evaluate(() => { const R = s => document.querySelector(s).getBoundingClientRect(), l = R('a.lockup'), n = R('.navr'); return Math.abs(n.top - l.top) < l.height && l.right <= n.left && n.right <= R('nav').right + 0.5; });
    must(fit, `at ${width} px the header is not one row inside nav`);
    await w.page.locator('#who').click();
    must(await seen('#net-menu') && await seen('#who-menu .themes') === phone, `at ${width} px the connect menu shows network ${await seen('#net-menu')}, theme ${await seen('#who-menu .themes')}`);
    /* The 44 px boxes are a phone's too: above the edge the header's buttons keep their own size. */
    const tall = await w.page.locator('#who').evaluate(el => Math.round(el.getBoundingClientRect().height));
    must(phone ? tall >= 44 : tall < 40, `at ${width} px connect is ${tall} px tall`);
    if (!phone) { await w.page.locator('#theme-btn').click(); must(!(await seen('#who-menu')) && await seen('#theme-menu'), `at ${width} px the theme button did not swap the connect menu for its own`); }
    const list = phone ? '#who-menu .themes' : '#theme-menu', dark = () => w.page.evaluate(() => document.documentElement.classList.contains('dark'));
    await w.page.locator(`${list} [data-t=dark]`).click();
    must(await dark() && !(await seen(list)), `at ${width} px picking dark left dark ${await dark()}, menu open ${await seen(list)}`);
    must(w.errors.length === 0, `at ${width} px the page threw: ${w.errors.join('; ')}`);
    wide.push(`${width} ${phone ? 'folded' : 'collection and theme in the row'}, connect ${tall} px tall`);
    await c.close();
  }
  /* The footer's 44 px boxes must not push its right half onto a second line. A desktop window stops
     narrowing near 500 px, where it always fitted, so only a phone's widths can show this. */
  const feet = [];
  for (const width of [360, 390, 391, 412, 430]) {
    const c = await b.newContext({ viewport: { width, height: 800 }, isMobile: true, hasTouch: true }), w = await eyes(c);
    await open(w, `${base}/`);
    await w.quiet();
    const f = await w.page.evaluate(() => { const R = e => e.getBoundingClientRect(), [l, r] = [...document.querySelectorAll('footer .fl')].map(R); return { oneRow: Math.abs(l.top - r.top) < 1 && l.right < r.left, tall: Math.round(R(document.querySelector('footer')).height), layout: innerWidth }; });
    must(f.oneRow && f.layout === width, `at ${width} px the footer is ${f.oneRow ? '' : 'not '}one row, ${f.tall} px tall, layout width ${f.layout}`);
    feet.push(`${width}: ${f.tall} px`);
    await c.close();
  }
  say(`the footer is one row on a phone, its height at each width ${feet.join(', ')}`);
  say(`the header folds on a phone only, the title is never underlined, network is in the connect menu at each: ${wide.join(', ')}`);
  say(`every control at least 44 x 44, header one row, overflow 0 — failing/graded per route: ${cells.join(' | ')}`);
  say(`exempt by name: ${EXEMPT.map((x, i) => `${x.route} ${x.sel} matched ${matched[i]} (${x.why})`).join('; ')}`);

  /* The one anchor in its three states, at the four widths: disconnected,
     connected on this build's chain, connected on another. Only the last is amber, and only it
     reaches the switch row; the press on that row is how a visitor reaches this build's chain. */
  const amberOf = p => p.evaluate(() => { const d = document.createElement('div'); d.style.color = 'var(--amber)'; document.body.appendChild(d); const c = getComputedStyle(d).color; d.remove(); return c; });
  const states = [];
  for (const [name, spec, relay] of [['disconnected', null, null], ['connected on ' + cname(own.chain), own.chain, relayTo(rpc)], ['connected on ' + cname(wrong), wrong, null]]) {
    const seen = [];
    for (const width of WIDTHS8) {
      const c = await b.newContext({ ...devices['Pixel 7'], viewport: { width, height: 800 }, screen: { width, height: 800 } });
      const asked = spec ? await injectWallets(c, [{ ...WALLET_A, chainId: hexChain(spec) }], relay) : [];
      const w = await eyes(c);
      await open(w, `${base}/`);
      await w.quiet();
      const a = await w.page.locator('#who').evaluate(el => ({ text: el.textContent.trim(), color: getComputedStyle(el).color, w: el.getBoundingClientRect().width, h: el.getBoundingClientRect().height }));
      const amber = a.color === await amberOf(w.page), isWrong = spec !== null && String(spec) !== String(own.chain);
      must(a.w >= 44 && a.h >= 44, `the ${name} anchor at ${width} px is ${Math.round(a.w)} x ${Math.round(a.h)}`);
      must(amber === isWrong, `the ${name} anchor at ${width} px is ${amber ? '' : 'not '}amber (${a.color})`);
      const head = await w.page.evaluate(() => { const R = e => e.getBoundingClientRect(), nav = R(document.querySelector('nav')), l = R(document.querySelector('a.lockup')), n = R(document.querySelector('.navr')); return { oneRow: Math.abs(n.top - l.top) < l.height, fits: n.right <= nav.right + 0.5 && Math.max(...[...document.querySelector('a.lockup').children].map(c => R(c).right)) <= n.left && R(document.querySelector('a.lockup svg')).width >= 16, layout: document.documentElement.clientWidth }; });
      must(head.oneRow && head.fits && head.layout === width, `${name} at ${width} px the header is ${head.oneRow ? '' : 'not '}one row, layout width ${head.layout}`);
      await w.page.locator('#who').click();
      const sw = w.page.locator(SWITCH);
      must(await sw.count() === (isWrong ? 1 : 0), `the ${name} menu at ${width} px holds ${await sw.count()} switch rows`);
      if (isWrong) {
        await sw.click();
        const asks = asked.filter(x => x.method === 'wallet_switchEthereumChain').length;
        must(asks === 1, `at ${width} px the amber anchor's switch row asked the wallet ${asks} times`);
      }
      seen.push(`${width} ${JSON.stringify(a.text)} ${Math.round(a.w)}x${Math.round(a.h)}${amber ? ' amber' : ''}`);
      await c.close();
    }
    states.push(`${name}: ${seen.join(', ')}`);
  }
  say(`the one anchor, amber only on another chain, and there amber → tap → "switch wallet to ${cname(own.chain)}" → tap asked the wallet once: ${states.join(' | ')}`);

  /* ---- 9. burn ------------------------------------------------------------------------------- */
  /* A ward the driver's first wallet holds, burned through the page: the disclosure's gating, a click
     and a short hold that send nothing, the reduced-motion label, then a full 3 s press relayed to this
     chain, and what the page shows once it lands. The chain is read from outside the page throughout,
     with the selectors written out: totalMinted() 0xa2309ff8, burned() 0x73f42561, ownerOf(uint256)
     0x6352211e, tokenURI(uint256) 0xc87b56dd, record(uint256) 0x2c16cd8a, extra(uint256) 0x6f2641e1,
     burn(uint256) 0x42966c68, dump() 0xe4330545 (each from `cast sig`). */
  /* A burn cannot be undone and --rpc / --from are free arguments, so this section refuses any chain
     but anvil's before it reads anything: pointed at a live network it would consume an id for good. */
  must(String(own.chain) === '31337', `section 9 burns a ward and runs on anvil (31337) only; this page is built for chain ${own.chain}`);
  const HOLD9 = 3000;
  const SEL9 = { totalMinted: '0xa2309ff8', burned: '0x73f42561', ownerOf: '0x6352211e', tokenURI: '0xc87b56dd', record: '0x2c16cd8a', extra: '0x6f2641e1', burn: '0x42966c68', dump: '0xe4330545' };
  const word9 = async (sel, arg) => BigInt(await rpcCall(rpc, 'eth_call', [{ to: own.state, data: sel + (arg == null ? '' : BigInt(arg).toString(16).padStart(64, '0')) }, 'latest']));
  const ownerOf9 = async id => { try { return '0x' + (await word9(SEL9.ownerOf, id)).toString(16).padStart(40, '0'); } catch (e) { return null; } };
  const minted9 = Number(await word9(SEL9.totalMinted)), burned9 = Number(await word9(SEL9.burned));
  const heldA = [];
  for (let id = 1; id <= minted9; id++) if ((await ownerOf9(id) || '').toLowerCase() === from.toLowerCase()) heldA.push(id);
  must(heldA.length >= 4, `the driver's wallet holds ${heldA.length} live wards of ${minted9}: the rows above minted too few to burn three and keep one`);
  const id9 = heldA[0], kept9 = heldA[1];
  /* Each eth_call's selector, as the page sent it: the tombstone rows count what it asked for. */
  const selectors = w => { const seen = []; w.page.on('request', r => { if (r.method() !== 'POST') return; try { const j = r.postDataJSON(); if (j.method === 'eth_call') seen.push(String((j.params[0] || {}).data || '').slice(0, 10)); } catch (e) {} }); return seen; };

  /* A wallet that declines the send: the likeliest answer this button gets. The disclosure must come
     back as the visitor left it — three statements checked, the button live — with one not-sent row,
     and the chain untouched. */
  {
    const relay = relayTo(rpc);
    const cR = await b.newContext({ ...devices['Pixel 7'], viewport: { width: 375, height: 800 }, screen: { width: 375, height: 800 } });
    const askedR = await injectWallets(cR, [{ ...WALLET_A, chainId: hexChain(own.chain) }], (m, p) => (m === 'eth_sendTransaction' ? Promise.reject(new Error('User rejected the request.')) : relay(m, p)));
    const wR = await eyes(cR);
    await open(wR, `${base}/#/ward/${id9}`);
    await wR.page.locator('#burn summary').click();
    for (const i of [0, 1, 2]) await wR.page.locator(`#burn input[data-ack="${i}"]`).click();
    const hb = await wR.page.locator('#hold').boundingBox();
    await wR.page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
    await wR.page.mouse.down(); await wR.page.waitForTimeout(HOLD9 + 300); await wR.page.mouse.up();
    await wR.page.locator('#blog .row').first().waitFor();
    await wR.quiet();
    const after = await wR.page.evaluate(() => ({ acks: [...document.querySelectorAll('#burn input[data-ack]')].map(a => (a.checked ? 'x' : a.disabled ? '-' : 'o')).join(''), hold: document.getElementById('hold').disabled, log: [...document.querySelectorAll('#blog .row')].map(r => r.textContent.replace(/\s+/g, ' ').trim()) }));
    const tried = askedR.filter(x => x.method === 'eth_sendTransaction').length;
    must(tried === 1 && Number(await word9(SEL9.burned)) === burned9, `the declined burn asked the wallet ${tried} times and burned() reads ${Number(await word9(SEL9.burned))}, was ${burned9}`);
    must(after.acks === 'xxx' && !after.hold && after.log.length === 1 && /not sent$/.test(after.log[0]), `after a declined burn the disclosure is ${JSON.stringify(after)}: not re-armed as the visitor left it, with one not-sent row`);
    say(`a burn the wallet declines leaves ward #${id9} unburned, one row "${after.log[0]}", and the disclosure re-armed: ${after.acks}, hold to burn live`);
    await cR.close();
  }

  const c9 = await b.newContext({ ...devices['Pixel 7'], viewport: { width: 375, height: 800 }, screen: { width: 375, height: 800 } });
  const asked9 = await injectWallets(c9, [{ ...WALLET_A, chainId: hexChain(own.chain) }], relayTo(rpc));
  const w9 = await eyes(c9);
  await open(w9, `${base}/#/ward/${id9}`);
  await w9.page.locator('#burn').waitFor();
  must(!(await w9.page.locator('#burn').evaluate(d => d.open)), 'the burn disclosure is open before anyone opened it');
  await w9.page.locator('#burn summary').click();
  const state9 = () => w9.page.evaluate(() => ({ acks: [...document.querySelectorAll('#burn input[data-ack]')].map(a => (a.checked ? 'x' : a.disabled ? '-' : 'o')).join(''), hold: document.getElementById('hold').disabled }));
  const steps9 = [await state9()];
  const box9 = i => w9.page.locator(`#burn input[data-ack="${i}"]`);
  for (const i of [0, 1, 2]) { await box9(i).click(); steps9.push(await state9()); }
  must(JSON.stringify(steps9) === JSON.stringify([{ acks: 'o--', hold: true }, { acks: 'xo-', hold: true }, { acks: 'xxo', hold: true }, { acks: 'xxx', hold: false }]),
    `the statements do not unlock one by one: ${JSON.stringify(steps9)}`);
  await box9(0).click();
  const back9 = await state9();
  must(back9.acks === 'o--' && back9.hold, `unchecking the first statement leaves ${JSON.stringify(back9)}`);
  for (const i of [0, 1, 2]) await box9(i).click();
  const texts9 = await w9.page.locator('#burn .ack span').allTextContents();
  const pad9 = String(id9).padStart(3, '0');
  const want9 = [
    `Burning destroys ward #${pad9} permanently. Nobody can reverse it, recover it or mint it again — not the collection's owner, not me.`,
    `Id ${pad9} stays consumed and its place in its wing stays taken. The collection does not refill: burning makes it smaller, it does not free a slot for anyone else.`,
    `I own ward #${pad9} and I am burning it. Its record stays readable on chain as a burned ward; what I lose is the ward.`];
  must(JSON.stringify(texts9) === JSON.stringify(want9), `the statements read ${JSON.stringify(texts9)}`);
  const sizes9 = await w9.page.locator('#burn summary, #burn input[data-ack], #hold').evaluateAll(es => es.map(e => { const r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }));
  must(sizes9.length === 5 && sizes9.every(([x, y]) => x >= 44 && y >= 44), `the disclosure's controls measure ${JSON.stringify(sizes9)}, not all 44 x 44`);
  say(`ward #${id9}'s burn disclosure starts closed, unlocks its statements one by one (${steps9.map(s => s.acks + (s.hold ? ' locked' : ' unlocked')).join(' → ')}), relocks on unchecking the first, reads the three ruled statements, and its 5 controls measure ${sizes9.map(s => s.join('×')).join(', ')}`);

  const sends9 = () => asked9.filter(x => x.method === 'eth_sendTransaction').length;
  const hold9 = w9.page.locator('#hold'), hb9 = await hold9.boundingBox();
  await hold9.click();
  await w9.page.waitForTimeout(HOLD9 + 500);
  must(sends9() === 0, `a click on hold to burn sent ${sends9()} transactions`);
  await w9.page.mouse.move(hb9.x + hb9.width / 2, hb9.y + hb9.height / 2);
  await w9.page.mouse.down(); await w9.page.waitForTimeout(1500); await w9.page.mouse.up();
  await w9.page.waitForTimeout(HOLD9);
  must(sends9() === 0, `a 1.5 s hold sent ${sends9()} transactions`);
  await w9.page.emulateMedia({ reducedMotion: 'reduce' });
  await w9.page.mouse.down(); await w9.page.waitForTimeout(400);
  const rm9 = await hold9.evaluate(el => ({ fill: parseFloat(getComputedStyle(el, '::before').width) / el.getBoundingClientRect().width, label: el.textContent.trim() }));
  await w9.page.mouse.up();
  must(rm9.fill < 0.5 && /· [123]$/.test(rm9.label), `under reduced motion, 400 ms into a press the fill is ${Math.round(rm9.fill * 100)} % and the label reads ${JSON.stringify(rm9.label)}`);
  await w9.page.waitForTimeout(HOLD9);
  must(sends9() === 0, `the reduced-motion press, let go at 400 ms, sent ${sends9()} transactions`);
  say(`a click, a 1.5 s hold and a 0.4 s hold sent nothing; under reduced motion the fill read ${Math.round(rm9.fill * 100)} % and the label "${rm9.label}" 400 ms in`);

  await w9.page.emulateMedia({ reducedMotion: 'no-preference' });
  /* The keyboard path holdToFire ports: Enter held is a press, letting go early cancels it. */
  await hold9.focus();
  await w9.page.keyboard.down('Enter'); await w9.page.waitForTimeout(400);
  const kOn = await hold9.evaluate(el => el.classList.contains('on'));
  await w9.page.waitForTimeout(1100); await w9.page.keyboard.up('Enter');
  const kOff = await hold9.evaluate(el => !el.classList.contains('on'));
  await w9.page.waitForTimeout(HOLD9);
  must(kOn && kOff && sends9() === 0, `Enter held 1.5 s: pressed ${kOn}, released ${kOff}, ${sends9()} transactions sent`);
  say('Enter held on hold to burn starts the press, and let go at 1.5 s it cancels with nothing sent');
  await w9.page.mouse.move(hb9.x + hb9.width / 2, hb9.y + hb9.height / 2);
  await w9.page.mouse.down(); await w9.page.waitForTimeout(HOLD9 + 300); await w9.page.mouse.up();
  await w9.page.locator('.preview.burnt').waitFor({ timeout: 30000 });
  await w9.quiet();
  const after9 = { burned: Number(await word9(SEL9.burned)), owner: await ownerOf9(id9) };
  must(sends9() === 1, `the full hold sent ${sends9()} transactions, not one`);
  must(after9.burned === burned9 + 1 && after9.owner === null, `after the hold burned() reads ${after9.burned} (was ${burned9}) and ownerOf(${id9}) ${after9.owner}`);
  const eyebrow9 = (await text(w9, '#view > .eyebrow')).trim();
  must(await w9.page.locator('#hold').count() === 0 && eyebrow9.endsWith('· burned'), `after the burn landed the route reads ${JSON.stringify(eyebrow9)} with ${await w9.page.locator('#hold').count()} hold buttons`);
  const blk9 = Number(((await word9(SEL9.extra, id9)) >> 32n) & 0xffffffffn);
  const hand9 = (await text(w9, '#cnote')).trim();
  must(hand9.includes(`burned in block ${blk9}`), `the tombstone reads ${JSON.stringify(hand9)}, not burned in block ${blk9}`);
  say(`a 3.3 s hold on ward #${id9} sent one transaction; burned() ${burned9} → ${after9.burned}, ownerOf reverts, and without a reload the route became its tombstone: "${eyebrow9}", "${hand9.replace(/\s+/g, ' ')}", no hold button`);

  await go(w9, '#/');
  await w9.page.locator('.grid .cell').first().waitFor();
  const counts9 = await chainCounts(rpc, own.state), wings9 = counts9.filter(n => n > 0).length;
  const head9 = (await text(w9, '.two.side > div:first-child > .eyebrow')).trim();
  const wantHead9 = `${minted9} of 256 wards · ${after9.burned} burned · ${wings9} wings`;
  const cells9 = await w9.page.locator('.grid .cell').evaluateAll(cs => cs.map(c => ({ href: c.getAttribute('href'), burnt: c.classList.contains('burnt') })));
  must(head9.toLowerCase() === wantHead9.toLowerCase(), `the headline reads ${JSON.stringify(head9)}, not ${JSON.stringify(wantHead9)}`);
  must(cells9.length === minted9 && cells9[id9 - 1].href === `#/ward/${id9}` && cells9[id9 - 1].burnt, `the grid has ${cells9.length} cells for ${minted9} minted, and cell ${id9} is ${JSON.stringify(cells9[id9 - 1])}`);
  /* The burned cell is an empty square and a link, with no reveal of its own. The ward page's square shows
     the drawing while it is held, by pointer or by key, and is `burned` again when it is let go. */
  const cell9 = w9.page.locator(`.grid .cell[href="#/ward/${id9}"]`);
  must(await cell9.locator('img').count() === 0 && (await cell9.locator('.gone').textContent()) === 'burned', `the burned cell's square reads ${await cell9.locator('.gone').textContent()}`);
  await cell9.locator('.gone').click();
  const sealed9 = w9.page.locator('.preview.burnt button.gone'), drawn9 = sealed9.locator('img'), cue9 = sealed9.locator('.r');
  await sealed9.waitFor({ timeout: 10000 });
  must(await w9.page.evaluate(() => location.hash) === `#/ward/${id9}` && !(await drawn9.isVisible()), 'the burned ward shows its drawing before it is held');
  const at9 = await sealed9.boundingBox();
  await w9.page.mouse.move(at9.x + at9.width / 2, at9.y + at9.height / 2);
  for (const [how9, down9, up9] of [['pointer', () => w9.page.mouse.down(), () => w9.page.mouse.up()], ['Enter', () => w9.page.keyboard.down('Enter'), () => w9.page.keyboard.up('Enter')]]) {
    if (how9 === 'Enter') await sealed9.focus();
    await down9();
    const held9 = await drawn9.isVisible() && !(await cue9.isVisible());
    await up9();
    must(held9 && !(await drawn9.isVisible()), `by ${how9}, held shows the drawing: ${held9}; let go it is still shown: ${await drawn9.isVisible()}`);
  }
  await go(w9, '#/mine');
  await w9.page.locator('.grid .cell, .notice').first().waitFor();
  const mine9 = await w9.page.locator('.grid .cell').evaluateAll(cs => cs.map(c => c.getAttribute('href')));
  must(!mine9.includes(`#/ward/${id9}`) && mine9.includes(`#/ward/${kept9}`), `#/mine lists ${JSON.stringify(mine9)}: the burned ward is in it, or the kept one is not`);
  say(`the headline reads "${head9}" (minted ${minted9} from totalMinted(), wings ${wings9} from admitted()), the grid keeps ${cells9.length} cells with #${id9}'s in place linking to its tombstone, which shows the drawing only while held, and #/mine leaves it out (${mine9.length} held)`);
  await c9.close();

  /* What the tombstone and the empty id ask the chain for, with no wallet: record and extra once each,
     and never tokenURI or ownerOf, which revert for a burned id. */
  for (const [route9, wantText] of [[`#/ward/${id9}`, '· burned'], [`#/ward/${minted9 + 1}`, 'no such ward']]) {
    const cx = await b.newContext(), wx = await eyes(cx), sx = selectors(wx);
    await open(wx, `${base}/`);
    await wx.page.locator('.grid .cell').first().waitFor();
    const from9 = sx.length;
    await go(wx, route9);
    await wx.page.waitForFunction(t => document.getElementById('view').textContent.includes(t), wantText);
    await wx.quiet();
    const routeCalls = sx.slice(from9);
    const n = s => routeCalls.filter(x => x === s).length;
    must(n(SEL9.tokenURI) === 0 && n(SEL9.ownerOf) === 0, `${route9} called tokenURI ${n(SEL9.tokenURI)} and ownerOf ${n(SEL9.ownerOf)} times`);
    if (wantText === '· burned') must(n(SEL9.record) === 1 && n(SEL9.extra) === 1 && routeCalls.length === 2, `the tombstone made ${JSON.stringify(routeCalls)}, not record and extra once each`);
    else must(routeCalls.length === 0, `${route9} made ${JSON.stringify(routeCalls)}`);
    /* This context has a hover, which the phone above does not, and the hover's words must give way to the
       drawing too: left in, they push it out of its square. */
    if (wantText === '· burned') {
      const b9 = wx.page.locator('button.gone');
      await b9.hover(); await wx.page.mouse.down();
      const fit9 = await b9.evaluate(b => { const o = b.getBoundingClientRect(), i = b.querySelector('img').getBoundingClientRect(); return { words: [...b.querySelectorAll('span')].filter(x => x.getClientRects().length).length, off: Math.round(Math.abs(i.left - o.left) + Math.abs(i.width - o.width)) }; });
      await wx.page.mouse.up();
      must(fit9.words === 0 && fit9.off === 0, `held under a hover, the burned ward's square is ${JSON.stringify(fit9)}`);
    }
    say(`${route9} reads "${wantText}" and asked the chain for ${JSON.stringify(routeCalls)} — no tokenURI, no ownerOf`);
    await cx.close();
  }

  /* A burn that lands while the page cannot read the chain back: the wallet relays the send, then
     refuses dump(), which is load()'s read. The page must still end on the tombstone and offer no
     hold, from the receipt alone (TASK § 6: never a live hold to burn on a ward that is gone). */
  {
    const relay = relayTo(rpc), idL = heldA[2];
    let sent = false;
    const cL = await b.newContext({ ...devices['Pixel 7'], viewport: { width: 375, height: 800 }, screen: { width: 375, height: 800 } });
    await injectWallets(cL, [{ ...WALLET_A, chainId: hexChain(own.chain) }], (m, p) => {
      if (m === 'eth_sendTransaction') sent = true;
      if (sent && m === 'eth_call' && String((p[0] || {}).data || '').startsWith(SEL9.dump)) return Promise.reject(new Error('the driver refuses dump() after the send'));
      return relay(m, p);
    });
    const wL = await eyes(cL);
    await open(wL, `${base}/#/ward/${idL}`);
    await wL.page.locator('#burn summary').click();
    for (const i of [0, 1, 2]) await wL.page.locator(`#burn input[data-ack="${i}"]`).click();
    const hb = await wL.page.locator('#hold').boundingBox();
    await wL.page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
    await wL.page.mouse.down(); await wL.page.waitForTimeout(HOLD9 + 300); await wL.page.mouse.up();
    await wL.page.waitForFunction(() => { const e = document.querySelector('#view > .eyebrow'); return e && e.textContent.includes('· burned'); }, undefined, { timeout: 30000 });
    await wL.quiet();
    const holds = await wL.page.locator('#hold').count(), ownerL = await ownerOf9(idL);
    must(sent && ownerL === null && holds === 0, `with load() refused after the send: sent ${sent}, ownerOf(${idL}) ${ownerL}, ${holds} hold buttons on the page`);
    await go(wL, '#/');
    await wL.page.locator('#view .eyebrow').first().waitFor();
    const headL = (await text(wL, '.two.side > div:first-child > .eyebrow')).trim();
    must(/ · \d+ burned · /.test(headL), `with load() refused the headline reads ${JSON.stringify(headL)}`);
    say(`a burn of ward #${idL} that lands while dump() is refused still ends on its tombstone with no hold button, and the headline "${headL}" counts it`);
    await cL.close();
  }

  /* A burn whose receipt does not come, the mint's row over again (6b), with the read refused outright
     instead of empty: the pending row names the error, nothing can be pressed but keep waiting, and the
     press that finds the receipt ends on the tombstone. */
  {
    const relay = relayTo(rpc), idP = heldA[3];
    let held = true, sends = 0;
    const cP = await b.newContext({ ...devices['Pixel 7'], viewport: { width: 375, height: 800 }, screen: { width: 375, height: 800 } });
    await injectWallets(cP, [{ ...WALLET_A, chainId: hexChain(own.chain) }], (m, p) => {
      if (m === 'eth_sendTransaction') sends++;
      return held && m === 'eth_getTransactionReceipt' ? Promise.reject(new Error('the driver holds the receipt')) : relay(m, p);
    });
    const wP = await eyes(cP);
    await open(wP, `${base}/?poll=1000#/ward/${idP}`);
    await wP.page.locator('#burn summary').click();
    for (const i of [0, 1, 2]) await wP.page.locator(`#burn input[data-ack="${i}"]`).click();
    const hb = await wP.page.locator('#hold').boundingBox();
    await wP.page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
    await wP.page.mouse.down(); await wP.page.waitForTimeout(HOLD9 + 300); await wP.page.mouse.up();
    const kw = wP.page.locator('#burn button', { hasText: 'keep waiting' });
    await kw.waitFor();
    const at = await wP.page.evaluate(() => ({ live: [...document.querySelectorAll('#burn input, #hold')].filter(e => !e.disabled).length, row: document.querySelector('#blog .row:last-child').textContent.replace(/\s+/g, ' ').trim() }));
    const size = await kw.evaluate(e => { const r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; });
    must(at.live === 0 && /the driver holds the receipt/.test(at.row) && /pending$/.test(at.row), `while the burn is pending the disclosure is ${JSON.stringify(at)}`);
    must(size[0] >= 44 && size[1] >= 44, `the burn's keep waiting measures ${size.join('×')}`);
    held = false;
    await kw.click();
    await wP.page.locator('.preview.burnt').waitFor({ timeout: 30000 });
    must(sends === 1 && await ownerOf9(idP) === null, `waiting for one burn sent ${sends} transactions and ownerOf(${idP}) reads ${await ownerOf9(idP)}`);
    say(`a burn of ward #${idP} with no receipt leaves nothing live but keep waiting at ${size.join('×')}, and the press ends on its tombstone with one send`);
    await cP.close();
  }

  /* A ward someone else holds shows no disclosure. */
  const cB = await b.newContext();
  await injectWallets(cB, [{ ...WALLET_B, chainId: hexChain(own.chain) }], relayTo(rpc));
  const wB = await eyes(cB);
  await open(wB, `${base}/#/ward/${kept9}`);
  await wB.page.locator('#cnote').waitFor();
  must(await wB.page.locator('#burn').count() === 0, `ward #${kept9}, held by ${short(from)}, offers ${short(WALLET_B.accounts[0])} a burn disclosure`);
  say(`ward #${kept9}, held by ${short(from)}, shows ${short(WALLET_B.accounts[0])} no burn disclosure`);
  await cB.close();
} catch (e) {
  /* A locator that never arrives is an assertion that did not hold, not a crash: Playwright's own
     timeout carries the selector it waited for, which is the finding. Anything else is this
     driver being wrong rather than the page, and is left to print its stack. */
  if (e instanceof Miss) failed = e.message;
  else if (e && e.name === 'TimeoutError') failed = String(e.message).replace(/\s*\n\s*/g, ' ').trim();
  else throw e;
} finally { await b.close(); }

if (control) {
  if (!failed) { console.error('run.mjs: the control passed. This driver cannot fail, so its passes mean nothing'); process.exit(1); }
  console.log(`ok  the control failed as it must: ${failed}`);
} else if (failed) { console.error(`MISS  ${failed}`); process.exit(1); }
else console.log(`uat: every row held (${said.length}${na.length ? `; ${na.length} not applicable to this page's configuration` : ''})`);
