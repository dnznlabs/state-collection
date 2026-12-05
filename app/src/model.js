/* Everything the page decides that needs no DOM and no global: text sinks, error reading, the
   windowed log walk, the chain clock, the wallet choice and the keys the store uses. Inlined into
   index.html by build.mjs and imported by test/model.test.mjs, which fails on a function here that
   it does not name. */
const Model = (() => {
  /* ---- text sinks ---------------------------------------------------------------------------- */
  /** Escaped for HTML text and attributes. The bidi controls are dropped first: they reorder
      every character after them, in a title attribute as much as in text. */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[\u202A-\u202E\u2066-\u2069]/g, '')
      .replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  }
  /** Whether `v` is the shape `kind` promises: 20 hex bytes for an address, 32 for a tx or a hash.
      A kind this does not name fails closed. `Eth.checksum` is not this check: it re-cases its
      input and passes every other character through. */
  function shaped(kind, v) {
    if (kind === 'address') return /^0x[0-9a-fA-F]{40}$/.test(v);
    return (kind === 'tx' || kind === 'hash') && /^0x[0-9a-fA-F]{64}$/.test(v);
  }
  /** `href` when it is an http or https URL, else null. For any link taken from data. */
  function safeLink(href) {
    try { const u = new URL(String(href)); return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null; }
    catch (e) { return null; }
  }
  /** Whether a resolved name is plain enough to print in place of an address: lowercase ASCII
      letters, digits and hyphens in two or more labels, 64 characters at most. */
  function plainName(name) {
    const s = String(name);
    return s.length <= 64 && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(s);
  }
  /** The one sink for an address or a hash: the value as a link where `explorer` is an http(s) base
      and this kind has a path there, else the value with the whole of it in a title. `text` is what
      is printed, defaulting to the value itself.

      A value that is not the shape its kind promises comes back as escaped text and nothing else —
      no element, no attribute, no URL — because every `v` that reaches here came from a provider and
      nothing between that answer and this call checks it. `Eth.checksum` is not that check: it
      re-cases its input and passes every other character through. Past `shaped` the value is hex
      and 0x alone, so it needs no escaping in an attribute; `text` and `kind` are escaped anyway. */
  function ext(kind, v, text, explorer) {
    if (!shaped(kind, v)) return esc(v);
    const body = esc(text == null || text === '' ? v : text);
    const base = kind === 'hash' ? null : safeLink(explorer);
    return base
      ? '<a href="' + esc(base.replace(/\/+$/, '') + '/' + kind + '/' + v) + '" target="_blank" rel="noopener noreferrer" title="' + v + '">' + body + '</a>'
      : '<span title="' + v + '">' + body + '</span>';
  }

  /** One ledger row's markup, built from data: this is the only place that row exists as HTML.
      `sub` is either a string, which is escaped here, or the *parts* of a link — a `text` prefix and
      the four arguments `ext` takes — which this calls `ext` with itself. `k`, `val` and `cls` are
      text and are escaped here too. No caller ever holds markup, so no call site can forget a sink.

      It is shaped this way because the gate that named this sink could not hold it. While `sub`
      arrived already built, the escaping lived at each call site; `page.test.mjs` allowed `sub` and
      `val` by name, so a call site that forgot was invisible to it; and escaping the parameter
      instead double-escaped the one caller that passed an `ext` link, printing the explorer anchor
      as visible angle brackets — which no test that reads the page's source can see either. A
      builder that takes data can be asserted on its output, and `model.test.mjs` does: one anchor
      and no `&lt;a` on the link row, `&lt;img` and no `<img` on a row given a provider's text. */
  function ledgerRow(k, sub, val, cls) {
    const body = sub != null && typeof sub === 'object' ? esc(sub.text) + ext(sub.kind, sub.value, sub.label, sub.explorer) : esc(sub);
    return '<div class="row ' + esc(cls) + '"><div><b>' + esc(k) + '</b><div class="sub">' + body + '</div></div><div class="n">' + esc(val) + '</div></div>';
  }

  /* ---- errors -------------------------------------------------------------------------------- */
  /** A refusal's text, wherever the wallet put it. */
  function errText(e) {
    return [e && e.message, e && e.data && e.data.message, e && e.cause && e.cause.message].filter(Boolean).join(' · ');
  }
  /** The revert bytes of a failed call, or null. A raw provider puts them at `error.data`; a
      MetaMask-class wallet wraps the same object one deeper. No bytes means the node refused, not
      the contract. */
  function revertData(e) {
    const d = typeof (e && e.data) === 'string' ? e.data : e && e.data && e.data.data;
    return typeof d === 'string' && /^0x[0-9a-fA-F]+$/.test(d) ? d : null;
  }
  /** One printable line from a node's refusal, or null when it says nothing worth printing. */
  function nodeSentence(message) {
    let s = String(message == null ? '' : message).replace(/\s+/g, ' ').trim();
    if (!s) return null;
    const inner = /"message"\s*:\s*"([^"]{3,})"/.exec(s);
    if (inner) s = inner[1].trim();
    if (/^internal (json-?rpc )?error\.?$/i.test(s)) return null;
    s = s.replace(/^(execution )?reverted:?\s*/i, '').replace(/https?:\/\/\S+/g, '').trim();
    if (s.length > 100) s = s.slice(0, 100).replace(/\s+\S*$/, '') + '…';
    s = s.replace(/[\s.,;:]+$/, '');
    return s.length > 2 ? s : null;
  }

  /* ---- the page's own endpoint ---------------------------------------------------------------- */
  /** An EIP-1193-shaped provider over one JSON-RPC URL. A rate limit or an outage often answers
      with an HTML body, so the body may not parse: that becomes a sentence carrying the status,
      with the status at `data.httpStatus`. `null` is a real result (an unmined receipt). */
  function rpcProvider(url, fetcher) {
    const f = fetcher || fetch;
    return {
      request: async ({ method, params }) => {
        const r = await f(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
        const j = await r.json().catch(() => null);
        if (j && j.error) throw j.error;
        if (!r.ok || !j || j.result === undefined) throw { message: r.ok ? 'the RPC endpoint sent no result' : `the RPC endpoint answered HTTP ${r.status}`, data: { httpStatus: r.status } };
        return j.result;
      },
    };
  }

  /* ---- log reads ------------------------------------------------------------------------------ */
  /** `from..to` as inclusive `[a, b]` windows of at most `size` blocks, ascending. */
  function windows(from, to, size) {
    if (!(size > 0) || to < from) return [];
    const out = [];
    for (let a = from; a <= to; a += size) out.push([a, Math.min(a + size - 1, to)]);
    return out;
  }
  const CAPS = [/block range:\s*(\d+)/i, /limited to a\s+(\d+)\s+range/i];
  /** The window size a refusal names, or null. */
  function rangeCap(message) {
    const s = String(message == null ? '' : message);
    for (const re of CAPS) { const m = re.exec(s); if (m) return Number(m[1]); }
    return null;
  }
  /** Whether a refusal says the endpoint no longer holds those blocks. */
  function isPruned(message) { return /pruned history/i.test(String(message == null ? '' : message)); }
  /** Whether an error is a range refusal a wallet rewrote, leaving no range in its text: code
      -32080, or any object carrying an HTTP 413. The shape is the only evidence left. */
  function isWrappedRefusal(e) {
    if (e == null || typeof e !== 'object') return false;
    if (e.code === -32080) return true;
    return e.data != null && typeof e.data === 'object' && e.data.httpStatus === 413;
  }
  /** Whether a refusal is about how often, not how much: it can be passed by asking later. */
  function isThrottle(text, e) {
    if (e && e.data && e.data.httpStatus === 429) return true;
    return /\brate limit\b|request limit reached|HTTP 429\b/i.test(String(text == null ? '' : text));
  }
  const RANGEY = /\brange\b|too many|more than \d+ results|response size|\blimit/i;
  /** `{ logs, partial, wall }` for one filter over `from..to`, walked newest first through
      `provider`. `partial` is the block it was read back to, null when the whole range was read.
      `wall` says why a walk stopped short: `{ block, why, kind }` with kind `throttle`, `prune` or
      `refusal`. The window only ever shrinks. `opts.budget` is the windows this one call may spend,
      so each filter shape has its own. Throws only when not one window was answered. */
  async function logs(provider, filter, from, to, opts) {
    const o = opts || {}, inflight = o.inflight || 4, budget = o.budget || 40;
    let size = o.window || 10000, hi = to, spent = 0, answered = 0, wall = null, last = null;
    const out = [];
    const one = (a, b) => provider.request({ method: 'eth_getLogs', params: [{ ...filter, fromBlock: '0x' + a.toString(16), toBlock: '0x' + b.toString(16) }] });
    while (hi >= from && spent < budget) {
      const batch = windows(Math.max(from, hi - size * inflight + 1), hi, size).reverse().slice(0, Math.min(inflight, budget - spent));
      spent += batch.length;
      const res = await Promise.all(batch.map(([a, b]) => one(a, b).then(r => ({ ok: r }), e => ({ err: errText(e) || 'refused', e }))));
      /* Kept only as far as the first refusal, so the boundary is one number and not a set of holes. */
      const i = res.findIndex(r => r.err);
      for (const r of res) if (!r.err) answered++;
      for (const r of (i < 0 ? res : res.slice(0, i))) out.push(...r.ok);
      if (i < 0) { hi = batch[batch.length - 1][0] - 1; continue; }
      const top = batch[i][1], text = res[i].err, cap = rangeCap(text);
      last = text;
      /* Asked before anything about width: RANGEY matches the bare word `limit`. */
      if (isThrottle(text, res[i].e)) {
        if (!answered) throw new Error(text);
        return { logs: out, partial: top + 1, wall: { block: top + 1, why: text, kind: 'throttle' } };
      }
      if (!isPruned(text) && cap == null && !RANGEY.test(text) && !isWrappedRefusal(res[i].e)) {
        if (!answered) throw new Error(text);
        return { logs: out, partial: top + 1, wall: { block: top + 1, why: text, kind: 'refusal' } };
      }
      /* A pruned refusal names no window, but a smaller one can still fit above the block the
         endpoint stopped keeping, so it shrinks like any other and the shrinking bisects there. */
      if (isPruned(text)) wall = { block: top + 1, why: text, kind: 'prune' };
      if (size === 1) {
        if (!answered) throw new Error(text);
        return { logs: out, partial: top + 1, wall: wall || { block: top + 1, why: text, kind: 'refusal' } };
      }
      /* Strictly smaller every time. A cap of zero, or one no narrower than what failed, halves. */
      size = cap != null && cap > 0 && cap < size ? cap : Math.max(1, Math.floor(size / 2));
      hi = top;
    }
    if (!answered && spent) throw new Error(last || 'no window was answered');
    return { logs: out, partial: hi >= from ? hi + 1 : null, wall };
  }

  /* ---- wallets, chains and the store ---------------------------------------------------------- */
  /** The wallet to read and send through, given every EIP-6963 announcement and the `rdns` of the
      one remembered: the remembered one, or the only one that announced, or null. Null is a choice
      to be made, not a failure — with several announced and none remembered the page reads through
      its own endpoint until Connect offers the menu, rather than silently taking whichever wallet
      announced first. */
  function pickWallet(wallets, remembered) {
    const list = Array.isArray(wallets) ? wallets : [];
    const found = remembered ? list.find(w => w && w.info && w.info.rdns === remembered) : null;
    return found || (list.length === 1 ? list[0] : null);
  }
  /* How a page's URL names its chain, so a network menu can open the same route on another one. Each
     entry rewrites a `URL` from chain `from` to chain `to`, or returns null where its scheme is not
     the one in use; the first that applies wins. A new gateway is a new entry here. */
  const GATEWAYS = [
    // One origin, the chain as the first path segment.
    (u, from, to) => u.pathname.split('/')[1] === from ? (u.pathname = u.pathname.replace('/' + from, '/' + to), u.href) : null,
    // `<app>.<chain id>.<gateway host>`. Only the second label is the chain: matching any label
    // would rewrite an octet of an IP host.
    (u, from, to) => { const h = u.hostname.split('.'); return h.length > 2 && h[1] === from && /^0x/i.test(h[0]) ? (h[1] = to, u.hostname = h.join('.'), u.href) : null; },
  ];
  /** `href` on chain `to`, keeping route, query and hash, or null for a host whose shape names no
      chain. Null is the honest answer: a rewritten URL that guesses at a gateway is a link to
      somebody else's copy of the page. */
  function chainHref(href, from, to) {
    let u;
    try { u = new URL(String(href)); } catch (e) { return null; }
    for (const g of GATEWAYS) { const r = g(new URL(u.href), String(from), String(to)); if (r) return r; }
    return null;
  }
  /** The `localStorage` key for `name`, scoped to a chain when the value is about one. A value that
      is not — the theme, the wallet choice, the disconnect mark — takes no chain id and stays one
      per origin, as a visitor would expect of a preference. */
  function storeKey(name, chainId) {
    const n = String(name);
    return chainId == null || chainId === '' ? n : n + '.' + String(chainId);
  }

  /* ---- time ----------------------------------------------------------------------------------- */
  /** A clock anchored to a block's timestamp: `{ t, at }`, where `at` is the device's milliseconds
      when the block was read. The only time source for a countdown or a gate. */
  function clock(block, nowMs) { return { t: Number(BigInt(block.timestamp)), at: nowMs }; }
  /** The chain's seconds now, by `clock`. */
  function secs(c, nowMs) { return c.t + Math.floor((nowMs - c.at) / 1000); }

  /* ---- reads after a receipt ------------------------------------------------------------------ */
  /** Re-runs `read` until `ok()` holds, at most `tries` times, `ms` apart; true when it held. A
      load-balanced endpoint can return a receipt from one node and answer the next read from another
      a block behind, so state a receipt proves is not yet state every read sees. A read that throws
      counts as not yet. */
  async function settle(read, ok, tries, ms, sleep) {
    for (let i = 0; i < tries; i++) {
      if (i) await sleep(ms);
      try { await read(); } catch (e) { continue; }
      if (ok()) return true;
    }
    return false;
  }

  return { esc, shaped, safeLink, plainName, ext, ledgerRow, errText, revertData, nodeSentence, rpcProvider, windows, rangeCap, isPruned, isWrappedRefusal, isThrottle, logs, pickWallet, chainHref, storeKey, clock, secs, settle };
})();
export default Model;
