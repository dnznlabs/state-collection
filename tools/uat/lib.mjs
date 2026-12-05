/* What every browser check needs, written once: each helper exists because a check without it
   passed while proving nothing. */
import { chromium } from 'playwright-core';

/** Thrown by every helper, so a run stops at the first assertion that does not hold. */
export class Miss extends Error {}
export const must = (cond, what) => { if (!cond) throw new Miss(what); };

/** A browser. UAT_CHROME names the binary; otherwise the one this playwright-core installs with
    `npx playwright-core install chromium`. */
export async function browser() {
  return chromium.launch(process.env.UAT_CHROME ? { executablePath: process.env.UAT_CHROME } : { channel: 'chromium' });
}

/** A page that records, from outside it, every JSON-RPC method it POSTs and every status line it
    ever shows. A 300 ms poll misses a state painted and replaced inside one frame; a
    MutationObserver does not.

    `statusSelector` is the transaction status line and not every `.status` in the document: the
    header's `asof` and `alpha` carry that class too, and a sweep that collects them reads the
    clock as a status the page "showed". */
export async function watched(context, { statusSelector = '#txs .status' } = {}) {
  const page = await context.newPage();
  const rpc = [], errors = [];
  let inflight = 0, lastMove = Date.now();
  page.on('request', r => {
    inflight++; lastMove = Date.now();
    if (r.method() === 'POST') { try { rpc.push({ url: r.url(), method: r.postDataJSON().method }); } catch (e) {} }
  });
  const done = () => { inflight--; lastMove = Date.now(); };
  page.on('requestfinished', done); page.on('requestfailed', done);
  page.on('pageerror', e => errors.push(String(e)));
  await page.addInitScript(sel => {
    window.__seen = [];
    const note = () => document.querySelectorAll(sel).forEach(el => { const t = el.textContent.trim(); if (t && window.__seen[window.__seen.length - 1] !== t) window.__seen.push(t); });
    new MutationObserver(note).observe(document, { subtree: true, childList: true, characterData: true });
  }, statusSelector);
  return {
    page, rpc, errors,
    /** Every status line shown so far, in order. */
    seen: () => page.evaluate(() => window.__seen),
    /** Resolves once no request has started or ended for `ms`. A reading taken while the load is
        in flight is not a result. */
    quiet: async (ms = 500, limit = 15000) => {
      const end = Date.now() + limit;
      while (Date.now() < end) { if (inflight <= 0 && Date.now() - lastMove >= ms) return; await new Promise(r => setTimeout(r, 50)); }
      throw new Miss(`the page was still making requests after ${limit} ms`);
    },
    /** Calls the page made to `url`, by method. */
    count: (method, url) => rpc.filter(c => c.method === method && (!url || c.url.startsWith(url))).length,
    /** The methods the page POSTed to `url`, in order. */
    order: url => rpc.filter(c => !url || c.url.startsWith(url)).map(c => c.method),
  };
}

/** Loads `url` and fails unless the page itself sees every parameter it was sent. A static server
    that redirects drops the query, and a build that strips a parameter never reads it: either way
    an assertion about that parameter passes on nothing. A `goto` to the current URL re-runs
    nothing, so this always starts from about:blank. */
export async function open(w, url) {
  await w.page.goto('about:blank');
  await w.page.goto(url);
  const want = new URL(url);
  const got = new URL(await w.page.evaluate(() => location.href));
  must(got.pathname === want.pathname, `asked for ${want.pathname} and the page is at ${got.pathname}`);
  for (const [k, v] of want.searchParams) must(got.searchParams.get(k) === v, `the page did not see ?${k}=: location.search is ${JSON.stringify(got.search)}`);
  await w.quiet();
  must(w.errors.length === 0, `page error: ${w.errors[0]}`);
}

/** No horizontal overflow, and every nav destination visible, at each width. */
export async function widths(w, { from = 320, to = 1280, step = 160, nav = 'nav a[href], .nav a[href]' } = {}) {
  const out = [];
  for (let width = from; width <= to; width += step) {
    await w.page.setViewportSize({ width, height: 800 });
    const r = await w.page.evaluate(sel => ({
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      hidden: [...document.querySelectorAll(sel)].filter(a => { const b = a.getBoundingClientRect(); return !(b.width > 0 && b.height > 0 && b.right <= innerWidth && b.left >= 0); }).map(a => a.getAttribute('href')),
      links: document.querySelectorAll(sel).length,
    }), nav);
    must(r.links > 0, `no nav link matched ${nav}`);
    must(r.overflow <= 0, `at ${width}px the page overflows by ${r.overflow}px`);
    must(r.hidden.length === 0, `at ${width}px these nav links are not visible: ${r.hidden.join(', ')}`);
    out.push(width);
  }
  return out;
}

/* ---- the wallet the driver injects ------------------------------------------------------------ */
/* It is a provider and no real wallet: it signs nothing, it prompts nobody, and what it answers is
   decided here. What it is for is the two things no real extension can give a check — a second
   announcer, and a wallet that is demonstrably on the wrong chain. */

/** A JSON-RPC caller over one endpoint, for node. `null` is a result (an unmined receipt). */
export function relayTo(url) {
  return async (method, params) => {
    const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: params || [] }) });
    const j = await r.json().catch(() => null);
    if (j && j.error) throw new Error(`${method} relayed to ${url}: ${j.error.message}`);
    if (!j || j.result === undefined) throw new Error(`${method} relayed to ${url}: HTTP ${r.status} with no result`);
    return j.result;
  };
}

/** Announces `specs` as EIP-6963 providers, installed before the page's own scripts, and returns
    the list of asks — `{ rdns, method }` in order, recorded **in node**, which is the only place
    that can see an ask the page made through a binding rather than over the network.

    Each spec is `{ rdns, name, accounts, chainId }`. The wallet answers for its accounts, its chain
    and any `wallet_` action itself; everything else it is asked goes to `relay`, because a page
    whose own endpoint table is empty reads through the wallet and a wallet that cannot answer a
    read is a page that paints nothing. With no relay, such an ask is an error the page can read. */
export async function injectWallets(context, specs, relay) {
  const asked = [];
  await context.exposeFunction('__uat_wallet', async (rdns, method, params) => {
    asked.push({ rdns, method });
    const s = specs.find(x => x.rdns === rdns);
    if (method === 'eth_accounts' || method === 'eth_requestAccounts') return s.accounts;
    if (method === 'eth_chainId') return s.chainId;
    if (method.startsWith('wallet_')) return null;
    if (!relay) throw new Error(`the injected wallet has no endpoint for ${method}: pass --wallet-rpc <url>`);
    return relay(method, params);
  });
  await context.addInitScript(list => {
    const announce = () => {
      for (const info of list) {
        const provider = {
          request: ({ method, params }) => window.__uat_wallet(info.rdns, method, params || []),
          on: () => {},
          removeListener: () => {},
        };
        dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: Object.freeze({ info, provider }) }));
      }
    };
    addEventListener('eip6963:requestProvider', announce);
  }, specs.map((s, i) => ({ uuid: `00000000-0000-4000-8000-00000000000${i}`, name: s.name, rdns: s.rdns, icon: 'data:image/svg+xml,%3Csvg/%3E' })));
  return asked;
}

/** Gives the page an endpoint of its own, and answers it.

    Why it is needed: the scaffold ships `PUBLIC_RPC` empty on purpose, and with no entry for this
    chain `pageRead()` falls back to the wallet — so the page's central rule, that reads go through
    its own endpoint and the wallet is asked only to sign, has nothing it can be observed against.
    A project that has filled its own table needs none of this, and `run.mjs` does not call this
    for one: it drives those rows against the table the project chose and says which row that puts
    out of reach.

    Why the entry is a path on the page's own origin, answered here, rather than the real node:
    a document this driver fulfils has no remote address, so Chromium classifies it outside the
    loopback address space and refuses its cross-origin fetch to 127.0.0.1 outright — measured, as
    `Permission was denied for this request to access the loopback address space`. A same-origin
    URL is not subject to that check. Answering it here also makes every ask the page makes of its
    own endpoint readable in this process, beside every ask it makes of the wallet.

    `state.patched` counts the documents rewritten and `state.missed` the documents that carried no
    table to fill; a row that rests on the fixture asserts both. */
export async function ownEndpoint(w, { base, chainId, relay, path = '/__uat-rpc' }) {
  const url = base.replace(/\/$/, '') + path;
  const state = { patched: 0, missed: 0, asked: [] };
  await w.page.route(() => true, async route => {
    const req = route.request();
    if (req.url().startsWith(url)) {
      const { method, params, id } = JSON.parse(req.postData() || '{}');
      state.asked.push(method);
      let body;
      try { body = JSON.stringify({ jsonrpc: '2.0', id, result: await relay(method, params) }); }
      catch (e) { body = JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32000, message: String((e && e.message) || e) } }); }
      return route.fulfill({ status: 200, contentType: 'application/json', body });
    }
    if (req.resourceType() !== 'document') return route.continue();
    const res = await route.fetch();
    const before = await res.text();
    const after = before.replace('const PUBLIC_RPC = {};', `const PUBLIC_RPC = {${chainId}:'${url}'};`);
    if (after === before) state.missed++; else state.patched++;
    await route.fulfill({ response: res, body: after });
  });
  return { url, state };
}
