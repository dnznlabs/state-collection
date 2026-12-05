/* app/src/model.js, the logic the page has that needs no DOM. Every exported function is named in
   COVERED below and in a test, and the first test fails on one that is not. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Model from '../app/src/model.js';

const SRC = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'app/src/model.js'), 'utf8');
const COVERED = ['chainHref', 'clock', 'errText', 'esc', 'ext', 'isPruned', 'isThrottle', 'isWrappedRefusal',
  'ledgerRow', 'logs', 'nodeSentence', 'pickWallet', 'plainName', 'rangeCap', 'revertData', 'rpcProvider',
  'safeLink', 'secs', 'settle', 'shaped', 'storeKey', 'windows'];

test('every function in model.js is exported, and every export is covered here', () => {
  const exported = Object.keys(Model).filter(k => typeof Model[k] === 'function').sort();
  /* From the other side, so a helper added and left unexported fails here too. */
  const declared = [...SRC.matchAll(/^  (?:async )?function (\w+)\(/gm)].map(m => m[1]).sort();
  assert.deepEqual(exported, declared);
  assert.deepEqual(exported, COVERED);
  const self = readFileSync(fileURLToPath(import.meta.url), 'utf8');
  for (const name of COVERED) assert.ok(self.includes(`Model.${name}(`), `${name} is called by no test`);
});

test('esc escapes markup and quotes, and drops bidi controls', () => {
  assert.equal(Model.esc(`<img src=x onerror="a('b')">&`), '&lt;img src=x onerror=&quot;a(&#39;b&#39;)&quot;&gt;&amp;');
  assert.equal(Model.esc('a\u202Eb\u2066c\u2069d'), 'abcd');
  assert.equal(Model.esc(null), '');
});
test('shaped accepts 20 bytes for an address and 32 for a hash, and fails closed', () => {
  const a = '0x' + 'aB'.repeat(20), h = '0x' + '11'.repeat(32);
  assert.ok(Model.shaped('address', a) && Model.shaped('tx', h) && Model.shaped('hash', h));
  for (const bad of [a + '"', a.slice(0, -2), h, '"><img src=x>', null]) assert.equal(Model.shaped('address', bad), false);
  assert.equal(Model.shaped('tx', a), false);
  assert.equal(Model.shaped('block', h), false);
});
test('safeLink admits http and https and nothing else', () => {
  assert.equal(Model.safeLink('https://example.org/a?b=1'), 'https://example.org/a?b=1');
  assert.equal(Model.safeLink('http://example.org'), 'http://example.org/');
  for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'web3://0x00/', '/relative', '', null]) assert.equal(Model.safeLink(bad), null);
});
test('plainName admits lowercase ASCII labels up to 64 characters', () => {
  assert.ok(Model.plainName('vitalik.eth') && Model.plainName('a-1.b.eth'));
  for (const bad of ['Vitalik.eth', 'vіtalik.eth', 'a\u200Bb.eth', 'eth', 'a b.eth', 'a'.repeat(61) + '.eth']) assert.equal(Model.plainName(bad), false);
  assert.ok(Model.plainName('a'.repeat(60) + '.eth'));
});
const EXPLORER = 'https://sepolia.etherscan.io';
test('ext links a shaped value and prints an unshaped one as text alone', () => {
  const a = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8', h = '0x' + '11'.repeat(32);
  assert.equal(Model.ext('address', a, 'short', EXPLORER),
    `<a href="https://sepolia.etherscan.io/address/${a}" target="_blank" rel="noopener noreferrer" title="${a}">short</a>`);
  assert.equal(Model.ext('tx', h, null, EXPLORER),
    `<a href="https://sepolia.etherscan.io/tx/${h}" target="_blank" rel="noopener noreferrer" title="${h}">${h}</a>`);
  /* No explorer, an explorer that is not an http(s) URL, and a kind no explorer has a path for:
     a span carrying the whole value, never an href. */
  for (const e of [undefined, '', 'javascript:alert(1)', 'data:text/html,x']) {
    assert.equal(Model.ext('address', a, 'short', e), `<span title="${a}">short</span>`);
  }
  assert.equal(Model.ext('hash', h, 'short', EXPLORER), `<span title="${h}">short</span>`);
  /* Unshaped: escaped text and nothing else. The value reaches no attribute and no URL, and a
     kind ext does not name fails closed even when the value is well formed. */
  for (const bad of ['0x" onmouseover=alert(1) x="', a.slice(0, -2), null, '<img src=x>']) {
    assert.equal(Model.ext('address', bad, 'short', EXPLORER), Model.esc(bad));
  }
  assert.equal(Model.ext('block', h, 'short', EXPLORER), Model.esc(h));
  assert.ok(!/href|title/.test(Model.ext('address', '0x"><script>', 'x', EXPLORER)));
});
/* The two tests below read ledgerRow's *output*. They are here, and not in page.test.mjs, because
   the thing that went wrong with this row twice was invisible to a test that reads source: a call
   site that forgot `esc` looked exactly like one that did not, and escaping the parameter instead
   printed the explorer link as angle brackets while every source test stayed green. */
test('ledgerRow builds the link from its parts, so the row carries one anchor and no escaped one', () => {
  const a = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
  const row = Model.ledgerRow('number', { text: 'Counter at ', kind: 'address', value: a, label: 'short', explorer: EXPLORER }, '7');
  /* Exactly one anchor, and not one escaped anchor. Escaping an already-built link is the failure
     this shape exists to make impossible, and it is only ever visible in the output. */
  assert.equal((row.match(/<a /g) || []).length, 1, row);
  assert.ok(!row.includes('&lt;a'), row);
  assert.ok(row.includes(`Counter at <a href="https://sepolia.etherscan.io/address/${a}"`), row);
  assert.ok(row.includes('<div class="n">7</div>'), row);
  /* A caller that passes parts with an unshaped value still gets no attribute: ledgerRow adds
     nothing to ext's own refusal. */
  const unshaped = Model.ledgerRow('number', { text: 'at ', kind: 'address', value: '0x" onmouseover=alert(1) x="', label: 'x', explorer: EXPLORER }, '7');
  assert.ok(!unshaped.includes('<a '), unshaped);
  assert.ok(!/href=|title=/.test(unshaped), unshaped);
  assert.ok(unshaped.includes('at 0x&quot; onmouseover=alert(1) x=&quot;'), unshaped);
});
test('ledgerRow escapes every value handed to it, so no call site can forget', () => {
  const bad = '<img src=x onerror=1>';
  /* The error row the page paints when a read is refused: the sub is a provider's sentence and the
     value is the page's own word. Both go through the builder, and both come back escaped. */
  const row = Model.ledgerRow('number', bad, bad, 'err');
  assert.ok(!row.includes('<img'), row);
  assert.equal((row.match(/&lt;img src=x onerror=1&gt;/g) || []).length, 2, row);
  assert.ok(row.includes('<div class="row err">'), row);
  /* The key and the class are values too, and a quote in the class would end the attribute. */
  const attr = Model.ledgerRow('" onload=1', 'x', 'y', '" onload=1');
  assert.ok(!attr.includes('" onload=1"'), attr);
  assert.ok(attr.includes('&quot; onload=1'), attr);
  /* Nothing to say is an empty row, not the word undefined. */
  assert.ok(!Model.ledgerRow(null, null, null, null).includes('undefined'));
});
test('pickWallet takes the remembered wallet, or the only one, or nothing', () => {
  const w = r => ({ info: { rdns: r, name: r.toUpperCase() }, provider: { r } });
  const a = w('io.a'), b = w('io.b');
  assert.equal(Model.pickWallet([a, b], 'io.b'), b);
  assert.equal(Model.pickWallet([a], ''), a);
  assert.equal(Model.pickWallet([a], 'io.gone'), a);
  /* Several announced and none remembered: a choice, not a guess. */
  assert.equal(Model.pickWallet([a, b], ''), null);
  assert.equal(Model.pickWallet([a, b], 'io.gone'), null);
  assert.equal(Model.pickWallet([], 'io.a'), null);
  assert.equal(Model.pickWallet(undefined, ''), null);
});
test('chainHref rewrites the chain a URL names, and refuses a host it does not know', () => {
  assert.equal(Model.chainHref('https://app.example/11155111/x?q=1#/docs', 11155111, 1),
    'https://app.example/1/x?q=1#/docs');
  assert.equal(Model.chainHref('https://0xabc.11155111.w3link.io/#/docs', '11155111', '1'),
    'https://0xabc.1.w3link.io/#/docs');
  for (const no of ['https://example.org/#/docs', 'https://1.2.3.4/#/', 'https://app.11155111.io/', 'not a url']) {
    assert.equal(Model.chainHref(no, 11155111, 1), null);
  }
});
test('storeKey scopes a chain-bound value and leaves a preference alone', () => {
  assert.equal(Model.storeKey('seen', 11155111), 'seen.11155111');
  for (const name of ['theme', 'wallet', 'off']) assert.equal(Model.storeKey(name), name);
  assert.equal(Model.storeKey('theme', ''), 'theme');
  assert.equal(Model.storeKey('theme', null), 'theme');
});

test('revertData reads the bytes at both depths and nothing else', () => {
  assert.equal(Model.revertData({ code: 3, message: 'execution reverted', data: '0x30cd7471' }), '0x30cd7471');
  assert.equal(Model.revertData({ code: -32603, message: 'Internal JSON-RPC error.', data: { code: 3, data: '0x30cd7471' } }), '0x30cd7471');
  for (const none of [{ code: -32000, message: 'insufficient funds' }, { data: { message: 'nonce too low' } }, { data: '<html>' }, null]) assert.equal(Model.revertData(none), null);
});
test('errText joins a message from each depth', () => {
  assert.equal(Model.errText({ message: 'a', data: { message: 'b' }, cause: { message: 'c' } }), 'a · b · c');
  assert.equal(Model.errText(null), '');
});
test('nodeSentence keeps what a node said and drops what says nothing', () => {
  assert.equal(Model.nodeSentence('execution reverted: insufficient funds for gas * price + value.'), 'insufficient funds for gas * price + value');
  assert.equal(Model.nodeSentence('Internal JSON-RPC error.'), null);
  assert.equal(Model.nodeSentence('{"code":-32000,"message":"nonce too low"}'), 'nonce too low');
  assert.equal(Model.nodeSentence(''), null);
  assert.ok(Model.nodeSentence('x'.repeat(40) + ' ' + 'y'.repeat(80)).length <= 101);
});

const res = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => { if (typeof body === 'string') throw new SyntaxError('not JSON'); return body; } });
test('rpcProvider turns an HTML body and an HTTP error into a sentence with the status', async () => {
  const ask = (status, body) => Model.rpcProvider('http://x', async () => res(status, body)).request({ method: 'eth_blockNumber', params: [] });
  assert.equal(await ask(200, { result: '0x1' }), '0x1');
  assert.equal(await ask(200, { result: null }), null);
  await assert.rejects(ask(429, '<html>slow down</html>'), e => e.message === 'the RPC endpoint answered HTTP 429' && e.data.httpStatus === 429);
  await assert.rejects(ask(200, '<html>'), e => e.message === 'the RPC endpoint sent no result');
  await assert.rejects(ask(200, {}), e => e.message === 'the RPC endpoint sent no result');
  await assert.rejects(ask(200, { error: { code: -32005, message: 'rate limit exceeded' } }), e => e.code === -32005);
});

test('windows covers a range exactly once', () => {
  assert.deepEqual(Model.windows(1, 10, 4), [[1, 4], [5, 8], [9, 10]]);
  assert.deepEqual(Model.windows(5, 5, 100), [[5, 5]]);
  assert.deepEqual(Model.windows(6, 5, 100), []);
  assert.deepEqual(Model.windows(1, 10, 0), []);
});
test('the refusal classifiers read the measured shapes', () => {
  assert.equal(Model.rangeCap('exceed maximum block range: 50000'), 50000);
  assert.equal(Model.rangeCap('eth_getLogs is limited to a 200 range'), 200);
  assert.equal(Model.rangeCap('pruned history unavailable'), null);
  assert.ok(Model.isPruned('4444 pruned history unavailable') && !Model.isPruned('rate limit exceeded'));
  const wrapped = { code: -32080, message: 'RPC endpoint returned HTTP client error.', data: { httpStatus: 413, cause: null } };
  assert.ok(Model.isWrappedRefusal(wrapped) && Model.isWrappedRefusal({ data: { httpStatus: 413 } }));
  assert.ok(!Model.isWrappedRefusal('RPC endpoint returned HTTP client error.') && !Model.isWrappedRefusal({ code: -32000 }));
  assert.ok(Model.isThrottle('25/second request limit reached') && Model.isThrottle('', { data: { httpStatus: 429 } }));
  assert.ok(!Model.isThrottle('eth_getLogs is limited to a 429 range'));
});

/** A chain of `head` blocks with one log per block, behind an endpoint that refuses by `rule`. */
function endpoint(rule) {
  const asked = [];
  return {
    asked,
    request: async ({ params }) => {
      const a = parseInt(params[0].fromBlock, 16), b = parseInt(params[0].toBlock, 16);
      asked.push(b - a + 1);
      const refusal = rule(a, b, asked.length);
      if (refusal) throw refusal;
      return Array.from({ length: b - a + 1 }, (_, i) => ({ blockNumber: a + i }));
    },
  };
}
const blocks = r => r.logs.map(l => l.blockNumber).sort((x, y) => x - y);
const span = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

test('logs reads a whole range when nothing refuses', async () => {
  const p = endpoint(() => null);
  const r = await Model.logs(p, { address: '0x00' }, 1, 2500, { window: 1000 });
  assert.deepEqual(blocks(r), span(1, 2500));
  assert.deepEqual([r.partial, r.wall], [null, null]);
});
test('logs shrinks to the cap a refusal names, and never grows back', async () => {
  const p = endpoint((a, b) => b - a + 1 > 200 ? { code: -32614, message: 'eth_getLogs is limited to a 200 range' } : null);
  const r = await Model.logs(p, {}, 1, 3000, { window: 1000 });
  assert.deepEqual(blocks(r), span(1, 3000));
  const firstSmall = p.asked.findIndex(n => n <= 200);
  assert.ok(p.asked.slice(firstSmall).every(n => n <= 200), 'a window grew after it shrank');
});
test('logs never widens its window to a cap wider than the window', async () => {
  /* The refusal names 5000 while the window is 100: the named cap is not the deciding term, the halving is. */
  const p = endpoint((a, b) => b - a + 1 > 50 ? { code: -32614, message: 'eth_getLogs is limited to a 5000 range' } : null);
  const r = await Model.logs(p, {}, 1, 3000, { window: 100, budget: 200 });
  assert.deepEqual(blocks(r), span(1, 3000));
  assert.ok(p.asked.every(n => n <= 100), 'a window grew past the one the call started with: ' + Math.max(...p.asked));
  assert.ok(p.asked.includes(50), 'a wider cap must halve');
});
test('logs halves on a refusal a wallet rewrote, which names nothing', async () => {
  const wrapped = { code: -32080, message: 'RPC endpoint returned HTTP client error.', data: { httpStatus: 413, cause: null } };
  const p = endpoint((a, b) => b - a + 1 > 200 ? wrapped : null);
  const r = await Model.logs(p, {}, 1, 1600, { window: 1000, budget: 100 });
  assert.deepEqual(blocks(r), span(1, 1600));
  assert.ok(p.asked.includes(500) && p.asked.includes(250) && p.asked.includes(125));
});
test('logs bisects a pruned refusal down to the first block still served', async () => {
  const p = endpoint(a => a < 1000 ? { code: 4444, message: 'pruned history unavailable' } : null);
  const r = await Model.logs(p, {}, 1, 3000, { window: 1024, budget: 400 });
  assert.deepEqual(blocks(r), span(1000, 3000));
  assert.equal(r.partial, 1000);
  assert.deepEqual([r.wall.kind, r.wall.block], ['prune', 1000]);
});
test('logs stops at a throttle with what it read, and at the budget with a boundary', async () => {
  const p = endpoint((a, b, n) => n > 4 ? { code: -32005, message: 'rate limit exceeded' } : null);
  const r = await Model.logs(p, {}, 1, 3000, { window: 100 });
  assert.deepEqual(blocks(r), span(2601, 3000));
  assert.deepEqual([r.partial, r.wall.kind], [2601, 'throttle']);
  const q = await Model.logs(endpoint(() => null), {}, 1, 3000, { window: 100, budget: 8 });
  assert.deepEqual([q.partial, q.wall, q.logs.length], [2201, null, 800]);
});
test('logs stops at a refusal nobody recognises and keeps what is above it', async () => {
  const p = endpoint(a => a < 2001 ? { code: 35, message: 'method not available on this plan' } : null);
  const r = await Model.logs(p, {}, 1, 3000, { window: 500, inflight: 2 });
  assert.deepEqual(blocks(r), span(2001, 3000));
  assert.deepEqual([r.partial, r.wall.kind], [2001, 'refusal']);
});
test('logs throws only when not one window was answered, including under a nonsense cap', async () => {
  await assert.rejects(Model.logs(endpoint(() => ({ message: 'rate limit exceeded' })), {}, 1, 3000), /rate limit exceeded/);
  await assert.rejects(Model.logs(endpoint(() => ({ message: 'eth_getLogs is limited to a 0 range' })), {}, 1, 3000), /limited to a 0 range/);
  await assert.rejects(Model.logs(endpoint(() => { const e = new Error('boom'); return e; }), {}, 1, 3000), /boom/);
});
test('each call has its own budget', async () => {
  const p = endpoint(() => null);
  const a = await Model.logs(p, { topics: ['0x01'] }, 1, 3000, { window: 100, budget: 5 });
  const b = await Model.logs(p, { topics: [['0x01', '0x02']] }, 1, 3000, { window: 100, budget: 5 });
  assert.deepEqual([a.logs.length, b.logs.length, p.asked.length], [500, 500, 10]);
});

test('the chain clock follows the block, not the device', () => {
  const c = Model.clock({ timestamp: '0x' + (1_800_000_000).toString(16) }, 5_000);
  assert.equal(Model.secs(c, 5_000), 1_800_000_000);
  assert.equal(Model.secs(c, 65_999), 1_800_000_060);
  /* A dev chain moved a week ahead: the device has not moved and the clock has. */
  const later = Model.clock({ timestamp: '0x' + (1_800_000_000 + 604800).toString(16) }, 6_000);
  assert.equal(Model.secs(later, 6_000) - Model.secs(c, 6_000), 604800 - 1);
});

test('settle re-reads until the state a receipt proved is visible, and gives up after its tries', async () => {
  /* A node a block behind answers the first two reads, and the third throws before the fourth sees it. */
  const seen = [false, false, 'throw', true];
  let n = 0, now = false;
  const read = async () => { const v = seen[n++]; if (v === 'throw') throw new Error('header not found'); now = v; };
  const naps = [];
  const sleep = async ms => { naps.push(ms); };
  assert.equal(await Model.settle(read, () => now, 10, 1000, sleep), true);
  assert.equal(n, 4);
  assert.deepEqual(naps, [1000, 1000, 1000]);

  n = 0; now = false; naps.length = 0;
  assert.equal(await Model.settle(async () => { n++; }, () => false, 3, 50, sleep), false);
  assert.equal(n, 3);
  assert.deepEqual(naps, [50, 50]);
});
