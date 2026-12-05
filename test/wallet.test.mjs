/* app/src/wallet.js, the page's wallet: discovery, the remembered pick, connect, disconnect, the
   chain-change policy and the menu's rows. Every exported function is named in COVERED below and in
   a test, and the first test fails on one that is not.

   wallet.js holds its state in one closure, as the page does, so each test imports a fresh copy and
   hands it a fresh browser: an event target for the EIP-6963 handshake, a location, a navigator,
   a store and the page's two redraws, which record that they were called. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Model from '../app/src/model.js';

const SRC = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'app/src/wallet.js'), 'utf8');
const COVERED = ['acc', 'adopt', 'asChain', 'chain', 'chainChanged', 'connect', 'connected', 'disconnect',
  'discover', 'init', 'isPhone', 'menuRows', 'phoneLinks', 'provider', 'readChain', 'send', 'switchChain',
  'usePick', 'wallets', 'wire'];

/* model.js is inlined before wallet.js, so the page has `Model` by the time wallet.js runs. */
globalThis.Model = Model;

/** A wallet: answers by method, a function of params or a value; `{ fail }` throws it. Records every
    ask, and the handlers the page attached. */
function provider(answers = {}) {
  const asks = [], handlers = {};
  return {
    asks, handlers,
    request: async ({ method, params }) => {
      asks.push(method);
      const a = answers[method];
      if (a && a.fail) throw a.fail;
      return typeof a === 'function' ? a(params) : a;
    },
    on(ev, f) { (handlers[ev] ||= []).push(f); },
  };
}
const memStore = (init = {}) => {
  const m = new Map(Object.entries(init));
  return { m, get: k => (m.has(k) ? m.get(k) : null), set: (k, v) => { m.set(k, v); } };
};
const PHONE = { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)', maxTouchPoints: 5 };
const DESK = { userAgent: 'Mozilla/5.0 (X11; Linux x86_64)', maxTouchPoints: 0 };

let n = 0;
/** A fresh wallet.js in a fresh browser. `announce` is the wallets that answer the request. */
async function fresh(o = {}) {
  const et = new EventTarget(), reloads = [];
  globalThis.addEventListener = et.addEventListener.bind(et);
  globalThis.dispatchEvent = et.dispatchEvent.bind(et);
  for (const d of o.announce || []) {
    et.addEventListener('eip6963:requestProvider', () => et.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: d })));
  }
  globalThis.window = { ethereum: o.ethereum };
  globalThis.location = { protocol: o.protocol || 'https:', host: 'app.example', pathname: '/x/', hash: '#/docs', reload: () => reloads.push(1) };
  Object.defineProperty(globalThis, 'navigator', { value: o.navigator || DESK, configurable: true, writable: true });
  const { default: Wallet } = await import(`../app/src/wallet.js?fresh=${++n}`);
  const calls = [], store = o.store || memStore();
  Wallet.init({ store, onAccount: () => calls.push('account'), onChain: () => calls.push('chain') });
  return { Wallet, calls, store, et, reloads };
}
const ann = (rdns, name, p) => ({ info: { rdns, name }, provider: p || provider() });

test('every function in wallet.js is exported, and every export is covered here', async () => {
  const { Wallet } = await fresh();
  const exported = Object.keys(Wallet).filter(k => typeof Wallet[k] === 'function').sort();
  /* From the other side, so a helper added and left unexported fails here too. */
  const declared = [...SRC.matchAll(/^  (?:async )?function (\w+)\(/gm)].map(m => m[1]).sort();
  assert.deepEqual(exported, declared);
  assert.deepEqual(exported, COVERED);
  const self = readFileSync(fileURLToPath(import.meta.url), 'utf8');
  for (const name of COVERED) assert.ok(self.includes(`Wallet.${name}(`), `${name} is called by no test`);
});

test('asChain reads a hex or decimal chain id and makes anything else null', async () => {
  const { Wallet } = await fresh();
  assert.equal(Wallet.asChain('0xaa36a7'), 11155111);
  assert.equal(Wallet.asChain(31337), 31337);
  for (const bad of [null, undefined, 'mainnet', {}]) assert.equal(Wallet.asChain(bad), null);
});

test('before discovery there is no wallet, no account and no chain', async () => {
  const { Wallet } = await fresh();
  assert.deepEqual([Wallet.acc(), Wallet.chain(), Wallet.connected(), Wallet.provider(), Wallet.wallets()], [null, null, false, null, []]);
});

test('discover takes the one wallet that announced, and asks it for its account and chain', async () => {
  const p = provider({ eth_accounts: ['0xA'], eth_chainId: '0x7a69' });
  const { Wallet } = await fresh({ announce: [ann('io.one', 'One', p)] });
  await Wallet.discover();
  assert.equal(Wallet.provider(), p);
  assert.deepEqual([Wallet.acc(), Wallet.chain(), Wallet.connected()], ['0xA', 31337, true]);
  assert.deepEqual(p.asks, ['eth_accounts', 'eth_chainId']);
  assert.deepEqual(Object.keys(p.handlers).sort(), ['accountsChanged', 'chainChanged']);
});

test('discover lists every wallet once, takes none by position, and ignores a malformed announcement', async () => {
  const a = ann('io.a', 'A'), b = ann('io.b', 'B');
  const { Wallet } = await fresh({ announce: [a, b, ann('io.a', 'A again'), { info: { name: 'no rdns' }, provider: provider() }, { info: { rdns: 'io.c' } }] });
  await Wallet.discover();
  assert.deepEqual(Wallet.wallets().map(w => w.info.rdns), ['io.a', 'io.b']);
  assert.deepEqual([Wallet.provider(), Wallet.connected()], [null, false]);
  assert.deepEqual(a.provider.asks.concat(b.provider.asks), [], 'a wallet nobody picked was asked something');
});

test('wallets() is a copy: the page cannot change the list', async () => {
  const { Wallet } = await fresh({ announce: [ann('io.a', 'A'), ann('io.b', 'B')] });
  await Wallet.discover();
  Wallet.wallets().pop();
  assert.equal(Wallet.wallets().length, 2);
});

test('discover keeps a remembered pick, and forgets one that did not announce', async () => {
  const b = ann('io.b', 'B', provider({ eth_accounts: [], eth_chainId: '0x1' }));
  const kept = await fresh({ announce: [ann('io.a', 'A'), b], store: memStore({ wallet: 'io.b' }) });
  await kept.Wallet.discover();
  assert.equal(kept.Wallet.provider(), b.provider);
  assert.equal(kept.store.get('wallet'), 'io.b');

  const gone = await fresh({ announce: [ann('io.a', 'A'), ann('io.c', 'C')], store: memStore({ wallet: 'io.b' }) });
  await gone.Wallet.discover();
  assert.equal(gone.store.get('wallet'), '');
  /* Nothing announced is a slow or disabled extension, not a choice withdrawn. */
  const quiet = await fresh({ store: memStore({ wallet: 'io.b' }) });
  await quiet.Wallet.discover();
  assert.equal(quiet.store.get('wallet'), 'io.b');
});

test('discover reads window.ethereum only when nothing announced', async () => {
  const injected = provider({ eth_accounts: ['0xE'], eth_chainId: '0x1' });
  const alone = await fresh({ ethereum: injected });
  await alone.Wallet.discover();
  assert.equal(alone.Wallet.provider(), injected);
  const crowded = await fresh({ ethereum: injected, announce: [ann('io.a', 'A'), ann('io.b', 'B')] });
  await crowded.Wallet.discover();
  assert.equal(crowded.Wallet.provider(), null);
});

test('discover does not ask for the account once the visitor has disconnected', async () => {
  const p = provider({ eth_accounts: ['0xA'], eth_chainId: '0x1' });
  const { Wallet } = await fresh({ announce: [ann('io.one', 'One', p)], store: memStore({ off: '1' }) });
  await Wallet.discover();
  assert.deepEqual(p.asks, ['eth_chainId']);
  assert.equal(Wallet.acc(), null);
});

test('connect asks for permissions first, and redraws the header then the gate', async () => {
  const p = provider({ wallet_requestPermissions: [], eth_accounts: ['0xA'], eth_chainId: '0x1' });
  const { Wallet, calls, store } = await fresh({ announce: [ann('io.one', 'One', p)], store: memStore({ off: '1' }) });
  await Wallet.discover();
  p.asks.length = 0;
  await Wallet.connect();
  assert.deepEqual(p.asks, ['wallet_requestPermissions', 'eth_accounts', 'eth_chainId']);
  assert.deepEqual([Wallet.acc(), store.get('off'), calls.join()], ['0xA', '', 'account,chain']);
});

test('connect falls back to eth_requestAccounts, but not after a refusal', async () => {
  const old = provider({ wallet_requestPermissions: { fail: { code: -32601 } }, eth_requestAccounts: ['0xB'], eth_chainId: '0x1' });
  const a = await fresh({ announce: [ann('io.old', 'Old', old)] });
  await a.Wallet.discover();
  await a.Wallet.connect();
  assert.equal(a.Wallet.acc(), '0xB');
  assert.ok(old.asks.includes('eth_requestAccounts'));

  const no = provider({ wallet_requestPermissions: { fail: { code: 4001 } }, eth_requestAccounts: ['0xB'] });
  const b = await fresh({ announce: [ann('io.no', 'No', no)] });
  await b.Wallet.discover();
  b.calls.length = 0;
  await b.Wallet.connect();
  assert.ok(!no.asks.includes('eth_requestAccounts'), 'a refusal was asked a second time');
  assert.deepEqual([b.Wallet.acc(), b.calls.join()], [null, 'account']);
});

test('usePick remembers a wallet only once it hands over an account', async () => {
  const yes = provider({ wallet_requestPermissions: [], eth_accounts: ['0xA'], eth_chainId: '0x1' });
  const a = await fresh({ announce: [ann('io.yes', 'Yes', yes), ann('io.b', 'B')] });
  await a.Wallet.discover();
  await a.Wallet.usePick('io.yes');
  assert.deepEqual([a.Wallet.provider(), a.Wallet.acc(), a.store.get('wallet')], [yes, '0xA', 'io.yes']);

  /* Abandoned: the prompt answers nothing, and the page is left where it started. */
  const quiet = provider({ wallet_requestPermissions: [], eth_accounts: [], eth_chainId: '0x1' });
  const b = await fresh({ announce: [ann('io.q', 'Q', quiet), ann('io.b', 'B')] });
  await b.Wallet.discover();
  b.calls.length = 0;
  await b.Wallet.usePick('io.q');
  assert.deepEqual([b.Wallet.provider(), b.Wallet.connected(), b.store.get('wallet')], [null, false, null]);
  assert.deepEqual(b.calls.slice(-2), ['account', 'chain']);

  /* A request that throws leaves no pick behind either. */
  const boom = provider({ wallet_requestPermissions: { fail: { code: -1 } }, eth_requestAccounts: { fail: new Error('x') } });
  const c = await fresh({ announce: [ann('io.x', 'X', boom), ann('io.b', 'B')] });
  await c.Wallet.discover();
  await assert.rejects(c.Wallet.usePick('io.x'));
  assert.deepEqual([c.Wallet.provider(), c.store.get('wallet')], [null, null]);
  /* An rdns nobody announced is not a pick. */
  await c.Wallet.usePick('io.nobody');
  assert.equal(c.Wallet.provider(), null);
});

test('disconnect marks the store before it revokes, and forgets the pick where there was a choice', async () => {
  /* The revoke reads the mark as it is asked, and then fails: the mark was already set, and the
     page is disconnected anyway. */
  const store = memStore();
  let markAtRevoke = 'unasked';
  const p = provider({ wallet_requestPermissions: [], eth_accounts: ['0xA'], eth_chainId: '0x1',
    wallet_revokePermissions: () => { markAtRevoke = store.get('off'); throw new Error('no'); } });
  const a = await fresh({ announce: [ann('io.p', 'P', p), ann('io.b', 'B')], store });
  await a.Wallet.discover();
  await a.Wallet.usePick('io.p');
  await a.Wallet.disconnect();
  assert.equal(markAtRevoke, '1', 'the revoke was asked before the mark was set');
  assert.deepEqual([a.Wallet.acc(), a.Wallet.connected(), a.store.get('off'), a.store.get('wallet')], [null, false, '1', '']);

  /* One wallet: nothing to choose between, so it stays in use for the next Connect. */
  const one = provider({ eth_accounts: ['0xA'], eth_chainId: '0x1' });
  const b = await fresh({ announce: [ann('io.one', 'One', one)] });
  await b.Wallet.discover();
  await b.Wallet.disconnect();
  assert.deepEqual([b.Wallet.acc(), b.Wallet.connected(), b.calls.slice(-2).join()], [null, true, 'account,chain']);
});

test('wire attaches once per provider, and a replaced provider is ignored', async () => {
  const a = provider({ wallet_requestPermissions: [], eth_accounts: ['0xA'], eth_chainId: '0x1' });
  const b = provider({ wallet_requestPermissions: [], eth_accounts: ['0xB'], eth_chainId: '0x1' });
  const { Wallet, calls, store } = await fresh({ announce: [ann('io.a', 'A', a), ann('io.b', 'B', b)] });
  await Wallet.discover();
  await Wallet.usePick('io.a');
  Wallet.wire();
  assert.equal(a.handlers.accountsChanged.length, 1, 'wired twice');
  await Wallet.usePick('io.b');
  a.handlers.accountsChanged[0](['0xStale']);
  assert.equal(Wallet.acc(), '0xB', 'a replaced wallet set the account');
  calls.length = 0;
  b.handlers.accountsChanged[0](['0xC']);
  assert.deepEqual([Wallet.acc(), calls.join()], ['0xC', 'account,chain']);
  store.set('off', '1');
  b.handlers.accountsChanged[0](['0xD']);
  assert.equal(Wallet.acc(), '0xC', 'an account was taken after a disconnect');
});

test('chainChanged records the first chain and reloads only on a real change', async () => {
  const p = provider({ eth_accounts: [], eth_chainId: { fail: new Error('unread') } });
  const { Wallet, reloads } = await fresh({ announce: [ann('io.p', 'P', p)] });
  await Wallet.discover();
  Wallet.chainChanged('0x1');
  assert.deepEqual([Wallet.chain(), reloads.length], [1, 0]);
  p.handlers.chainChanged[0]('0x1');
  Wallet.chainChanged('nonsense');
  assert.deepEqual([Wallet.chain(), reloads.length], [1, 0]);
  p.handlers.chainChanged[0]('0xaa36a7');
  assert.equal(reloads.length, 1);
});

test('readChain reads the wallet now, and an unreadable answer is null', async () => {
  let id = '0x1';
  const p = provider({ eth_accounts: [], eth_chainId: () => id });
  const { Wallet } = await fresh({ announce: [ann('io.p', 'P', p)] });
  await Wallet.discover();
  id = '0xaa36a7';
  assert.equal(await Wallet.readChain(), 11155111);
  assert.equal(Wallet.chain(), 11155111);
  id = 'garbage';
  assert.equal(await Wallet.readChain(), null);
  assert.equal(Wallet.chain(), null);
});

test('send asks the wallet to sign exactly the transaction it is given', async () => {
  const seen = [];
  const p = provider({ eth_accounts: ['0xA'], eth_chainId: '0x1', eth_sendTransaction: params => (seen.push(params), '0xhash') });
  const { Wallet } = await fresh({ announce: [ann('io.p', 'P', p)] });
  await Wallet.discover();
  const tx = { from: '0xA', to: '0xB', data: '0x' };
  assert.equal(await Wallet.send(tx), '0xhash');
  assert.deepEqual(seen, [[tx]]);
});

test('send asks for the account when the wallet has dropped it, and refuses one it has swapped', async () => {
  /* Dropped: the page still holds 0xA, the wallet connects nothing until asked, then hands 0xA back. */
  const seen = [];
  const accs = [['0xA'], []];
  const p = provider({ eth_accounts: () => accs.shift() || [], eth_requestAccounts: ['0xa'], eth_chainId: '0x1', eth_sendTransaction: params => (seen.push(params), '0xhash') });
  const { Wallet } = await fresh({ announce: [ann('io.p', 'P', p)] });
  await Wallet.discover();
  const tx = { from: '0xA', to: '0xB', data: '0x' };
  assert.equal(await Wallet.send(tx), '0xhash');
  assert.deepEqual(seen, [[tx]]);
  assert.equal(p.asks.filter(m => m === 'eth_requestAccounts').length, 1);

  /* Swapped: the wallet answers 0xC both times. Nothing is sent, and the page now holds 0xC. */
  const sent = [];
  let cur = ['0xA'];
  const q = provider({ eth_accounts: () => cur, eth_requestAccounts: ['0xC'], eth_chainId: '0x1', eth_sendTransaction: params => (sent.push(params), '0xhash') });
  const w2 = (await fresh({ announce: [ann('io.q', 'Q', q)] })).Wallet;
  await w2.discover();
  cur = ['0xC'];
  await assert.rejects(w2.send({ from: '0xA', to: '0xB', data: '0x' }), /another account/);
  assert.deepEqual(sent, []);
  assert.equal(w2.acc(), '0xC');
});

test('switchChain asks once for the chain it is given, and names a decline apart from a failure', async () => {
  const err = code => Object.assign(new Error('no'), { code });
  for (const [answer, want] of [[null, 'switched'], [{ fail: err(4001) }, 'declined'], [{ fail: err(4902) }, 'unknown'], [{ fail: err(-32603) }, 'refused'], [{ fail: new Error('x') }, 'refused']]) {
    const seen = [];
    const p = provider({ eth_accounts: ['0xA'], eth_chainId: '0x1', wallet_switchEthereumChain: answer && answer.fail ? answer : params => (seen.push(params), null) });
    const { Wallet } = await fresh({ announce: [ann('io.p', 'P', p)] });
    await Wallet.discover();
    assert.equal(await Wallet.switchChain('11155111'), want);
    assert.equal(p.asks.filter(m => m === 'wallet_switchEthereumChain').length, 1);
    if (want === 'switched') assert.deepEqual(seen, [[{ chainId: '0xaa36a7' }]]);
  }
});

test('adopt makes the dev endpoint the wallet, with the account it is given', async () => {
  const p = provider({ eth_chainId: '0x7a69' });
  const { Wallet } = await fresh();
  await Wallet.adopt(p, '0xF');
  assert.deepEqual([Wallet.provider(), Wallet.acc(), Wallet.chain(), Wallet.connected()], [p, '0xF', 31337, true]);
});

test('isPhone reads the browser\'s own flag, then the user agent, then an iPad\'s touch points', async () => {
  const cases = [
    [{ userAgentData: { mobile: false }, userAgent: PHONE.userAgent }, false],
    [{ userAgentData: { mobile: true }, userAgent: DESK.userAgent }, true],
    [PHONE, true],
    [DESK, false],
    [{ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', maxTouchPoints: 5 }, true],
    [{ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', maxTouchPoints: 0 }, false],
  ];
  for (const [nav, want] of cases) {
    const { Wallet } = await fresh({ navigator: nav });
    assert.equal(Wallet.isPhone(), want, nav.userAgent);
  }
});

test('phoneLinks opens this page in a wallet\'s browser, only on a phone over https with no wallet', async () => {
  const phone = await fresh({ navigator: PHONE });
  await phone.Wallet.discover();
  assert.deepEqual(phone.Wallet.phoneLinks(), [
    ['MetaMask', 'https://metamask.app.link/dapp/app.example/x/#/docs'],
    ['Coinbase Wallet', 'https://go.cb-w.com/dapp?cb_url=' + encodeURIComponent('https://app.example/x/#/docs')],
  ]);
  const http = await fresh({ navigator: PHONE, protocol: 'http:' });
  await http.Wallet.discover();
  assert.deepEqual(http.Wallet.phoneLinks(), []);
  const desk = await fresh();
  await desk.Wallet.discover();
  assert.deepEqual(desk.Wallet.phoneLinks(), []);
  const has = await fresh({ navigator: PHONE, announce: [ann('io.a', 'A'), ann('io.b', 'B')] });
  await has.Wallet.discover();
  assert.deepEqual(has.Wallet.phoneLinks(), []);
});

test('menuRows: disconnect with an account, a pick per wallet, else why and a phone\'s links', async () => {
  const p = provider({ eth_accounts: ['0xA'], eth_chainId: '0x1' });
  const on = await fresh({ announce: [ann('io.p', 'P', p)] });
  await on.Wallet.discover();
  assert.deepEqual(on.Wallet.menuRows(), [{ kind: 'disconnect', text: 'disconnect' }]);

  const two = await fresh({ announce: [ann('io.a', '<b>A</b>'), ann('io.b', '')] });
  await two.Wallet.discover();
  assert.deepEqual(two.Wallet.menuRows(), [
    { kind: 'pick', text: '<b>A</b>', rdns: 'io.a' },
    { kind: 'pick', text: 'io.b', rdns: 'io.b' },
  ]);

  const none = await fresh({ navigator: PHONE });
  await none.Wallet.discover();
  const rows = none.Wallet.menuRows();
  assert.deepEqual(rows.map(r => r.kind), ['note', 'link', 'link']);
  assert.match(rows[0].text, /^no wallet found/);
  assert.deepEqual(rows.slice(1).map(r => [r.text, r.href]), none.Wallet.phoneLinks().map(([name, href]) => ['open in ' + name, href]));
});
