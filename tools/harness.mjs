#!/usr/bin/env node
/* Measure whether a document keeps MetaMask's content-script relay alive.

   node tools/chain-doc.mjs && node tools/harness.mjs

   The document under test is whatever App.html() returns on the chain — extracted and hashed by
   tools/chain-doc.mjs.

   Attaches to an already-running Chrome over CDP rather than launching one: the profile has to hold a
   real, unlocked MetaMask, and seeding that from scratch is the thing most likely to fail and be
   misread as a verdict. Chrome 136+ refuses --remote-debugging-port on the default
   profile, so that Chrome is a dedicated --user-data-dir. Its Host check accepts IP literals and
   localhost only, never a hostname — hence CDP_HOST defaults to an address, not host.internal.

   Serves the document itself on an ephemeral port: one less process to leave running, and the origin
   is a normal http:// one, which is what settled the scheme question on main. */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import { networkInterfaces } from 'node:os';

const CDP = process.env.CDP_HOST || '0.250.250.254:9222';
const SETTLE_MS = +(process.env.SETTLE_MS || 4000);   // the bootstrap inflates and rewrites async
const RPC_TIMEOUT_MS = +(process.env.RPC_TIMEOUT_MS || 8000);
const EXPECT_CHAIN = process.env.EXPECT_CHAIN || '0x7a69';

/* Matched as substrings and reported verbatim rather than paraphrased — the string is the evidence,
   not a summary of it. The split is a measurement, not a guess: `orphaned data for stream` prints four
   times on the control, whose relay demonstrably works, so it is MetaMask's own startup noise and
   cannot carry the verdict. Only inpage's own diagnosis does. */
const DISQUALIFYING = ['MetaMask extension not found'];
const NOISE = ['orphaned data for stream'];

const docPath = resolve(process.argv[2] || 'out/chain/index.html');
const lanIp = Object.values(networkInterfaces()).flat()
  .find(i => i.family === 'IPv4' && !i.internal)?.address;
const origin = process.env.ORIGIN_HOST || lanIp;
if (!origin) throw new Error('no non-internal IPv4 found; set ORIGIN_HOST');

/* ---- a CDP client small enough not to need a dependency (node 22 has a global WebSocket) ---- */
async function connect(url) {
  const ws = new WebSocket(url);
  const pending = new Map();
  const listeners = [];
  let id = 0;
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) {
      const { resolve: res, reject } = pending.get(m.id);
      pending.delete(m.id);
      m.error ? reject(new Error(m.error.message)) : res(m.result);
    } else if (m.method) listeners.forEach(f => f(m));
  });
  await new Promise((res, rej) => {
    ws.addEventListener('open', res, { once: true });
    ws.addEventListener('error', () => rej(new Error(`cannot reach CDP at ${CDP}`)), { once: true });
  });
  return {
    send(method, params = {}, sessionId) {
      const msg = { id: ++id, method, params, ...(sessionId ? { sessionId } : {}) };
      ws.send(JSON.stringify(msg));
      return new Promise((res, rej) => pending.set(msg.id, { resolve: res, reject: rej }));
    },
    on(fn) { listeners.push(fn); },
    close: () => ws.close(),
  };
}

const wait = ms => new Promise(r => setTimeout(r, ms));

/* ---- serve the one document ---- */
const body = await readFile(docPath);
const name = basename(docPath);
const server = createServer((req, res) => {
  if (req.url !== '/' + name) return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(body);
});
await new Promise(r => server.listen(0, '0.0.0.0', r));
const url = `http://${origin}:${server.address().port}/${name}`;

/* ---- attach, navigate, probe ---- */
const version = await fetch(`http://${CDP}/json/version`).then(r => r.json()).catch(() => {
  console.error(`no CDP at ${CDP}. Launch Chrome with --remote-debugging-port=9222 and a dedicated`);
  console.error('--user-data-dir (136+ refuses the default profile), then set CDP_HOST if not on OrbStack.');
  process.exit(2);
});
const { webSocketDebuggerUrl } = version;
const browser = await connect(webSocketDebuggerUrl.replace(/\/\/[^/]+/, `//${CDP}`));

/* An independent signal: if MetaMask is not installed at all, a red result says nothing about the
   document. Its service worker shows up as a target regardless of which page is open. */
const { targetInfos } = await browser.send('Target.getTargets');
const mm = targetInfos.find(t => t.url.startsWith('chrome-extension://') && /nkbihfbeogaeaoehlefnkodbefgpgknn/.test(t.url));

const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });

const logs = [];
browser.on((m) => {
  if (m.sessionId !== sessionId) return;
  if (m.method === 'Runtime.consoleAPICalled') {
    logs.push({ src: m.params.type, text: m.params.args.map(a => a.value ?? a.description ?? '').join(' ') });
  } else if (m.method === 'Log.entryAdded') {
    logs.push({ src: m.params.entry.source, text: m.params.entry.text });
  } else if (m.method === 'Runtime.exceptionThrown') {
    logs.push({ src: 'exception', text: m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text });
  }
});
await browser.send('Runtime.enable', {}, sessionId);
await browser.send('Log.enable', {}, sessionId);
await browser.send('Page.enable', {}, sessionId);
await browser.send('Page.navigate', { url }, sessionId);
await wait(SETTLE_MS);

/* eth_chainId needs no wallet approval, so the probe stays non-interactive — but it is a full
   inpage -> content script -> extension round trip, which is exactly the thing under test. A dead
   relay never settles, so the timeout is the measurement, not a convenience. */
const probe = await browser.send('Runtime.evaluate', {
  expression: `(async () => {
    const p = window.ethereum;
    /* netname ships as a literal ellipsis and the app rewrites it (app/src/index.html, route()).
       A candidate that swaps the DOM but never re-executes the scripts renders a correct-looking
       page with a relay that was simply never disturbed — this is what separates the two. */
    const nn = document.getElementById('netname');
    const out = {
      provider: !!p, isMetaMask: !!(p && p.isMetaMask), chainId: null, error: null,
      netname: nn ? nn.textContent : '(absent)',
      appRan: !!(nn && nn.textContent && nn.textContent !== '\u2026'),
    };
    if (!p) return out;
    try {
      out.chainId = await Promise.race([
        p.request({ method: 'eth_chainId' }),
        new Promise((_, rej) => setTimeout(() => rej(new Error('relay timeout: no reply in ${RPC_TIMEOUT_MS}ms')), ${RPC_TIMEOUT_MS})),
      ]);
    } catch (e) { out.error = String(e && e.message || e); }
    return out;
  })()`,
  awaitPromise: true, returnByValue: true,
}, sessionId);

const r = probe.result.value;
const title = (await browser.send('Runtime.evaluate', { expression: 'document.title', returnByValue: true }, sessionId)).result.value;
const fatal = logs.filter(l => DISQUALIFYING.some(s => l.text.includes(s)));
const noise = logs.filter(l => NOISE.some(s => l.text.includes(s)));
/* The round trip is the relay test: a live inpage provider in front of an orphaned channel answers
   nothing, so a correct chainId cannot be faked by a surviving window.ethereum. */
const chainOk = r.chainId === EXPECT_CHAIN;

console.log(`document      ${docPath} (${body.length} bytes)`);
console.log(`served        ${url}`);
console.log(`chrome        ${version.Browser}`);
console.log(`metamask      ${mm ? 'installed (' + mm.type + ')' : 'NOT FOUND — a red result below is meaningless'}`);
console.log(`title         ${JSON.stringify(title)}`);
console.log(`window.ethereum ${r.provider} · isMetaMask ${r.isMetaMask}`);
console.log(`app scripts ran ${r.appRan} · netname ${JSON.stringify(r.netname)}`);
console.log(`eth_chainId   ${r.chainId ?? 'none'}${r.error ? ' · ' + r.error : ''}  (expected ${EXPECT_CHAIN})`);
console.log(`disqualifying ${fatal.length}${fatal.length ? '' : ' — unexercised: no variant has ever emitted one, so this is not a check that passed'}`);
for (const l of fatal) console.log(`  [${l.src}] ${l.text}`);
console.log(`noise         ${noise.length} (baseline; present on the control too)`);
for (const l of noise) console.log(`  [${l.src}] ${l.text}`);
console.log(`\nRELAY ${chainOk && !fatal.length ? 'ALIVE' : 'DEAD'}`);

/* HOLD keeps the origin up and the tab open so a person can drive the app by hand — the mint needs a
   click in the extension, which nothing here can or should automate. The served origin is the one
   the hash pins. */
if (process.env.HOLD === '1') {
  console.log(`\nholding ${url} — the tab is open in that Chrome. ctrl-c to stop serving.`);
  await new Promise(() => {});
}
await browser.send('Target.closeTarget', { targetId });
browser.close();
server.close();
process.exit(chainOk && !fatal.length ? 0 : 1);
