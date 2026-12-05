#!/usr/bin/env node
/* What a public endpoint will actually serve to this page's browser.
 *
 * A page that walks `eth_getLogs` backwards meets a narrow window, a refusal of old blocks, or a
 * rate limit, and which one it meets decides what the page can honestly show. None of that is in
 * any endpoint's documentation in a form you can rely on, so it is measured, per endpoint, here and
 * now. Nothing is carried from a previous run.
 *
 *   span    the widest `eth_getLogs` range answered at the head
 *   depth   the oldest block still served at that span, and the text refused past it
 *   block   seconds per block, from two block timestamps
 *   burst   N requests a few at a time: how many were answered, and the first refusal
 *   cors    the `access-control-allow-origin` handed to --origin
 *
 * Usage:
 *   node tools/rpc-depth.mjs --endpoint http://127.0.0.1:8545
 *   node tools/rpc-depth.mjs --chain 11155111 --origin https://example.org --address 0x…
 *   node tools/rpc-depth.mjs --selftest
 *
 * ENDPOINTS come from `--endpoint`, repeatable, and from `tools/rpc-endpoints.json`, which this
 * project fills and commits. It ships with no entries: measuring a project's own endpoints is that
 * project's work, and a list of someone else's is worse than an empty one because it looks done.
 *
 * EVERY ENDPOINT IS FILED UNDER THE CHAIN ITS OWN `eth_chainId` ANSWERS, never under the chain the
 * caller believed. An earlier version took the chain from the loop it was in, and run against a single
 * endpoint with no `--chain` it filed that one endpoint under chains 1, 8453, 84532 and 11155111 --
 * four rows, four chain labels, one node, every label but at most one of them false. So the chain
 * is read first, from the endpoint, and `--chain` becomes a filter: an endpoint answering a chain
 * nobody asked for is refused by name rather than relabelled.
 *
 * A FIGURE IS NOT A FINDING WITHOUT THE COMMAND THAT PRODUCED IT, so each one is printed beside the
 * call that measured it. A reader who doubts a cell can run that line.
 *
 * THE FIRST READING OF AN ENDPOINT IS A COLD READING ONLY IF NOTHING HAS WARMED IT. A quiet gap is
 * waited before the first call and stated in the output, because a rate figure taken straight after
 * another run of this same tool measures this tool. The gap belongs to the IP, not to this process:
 * a peer's run spends it too, so `--quiet-gap` is settable and the figure says what was waited.
 */
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { writeFile } from 'node:fs/promises';

const SPANS = [50, 100, 200, 1_000, 10_000, 50_000, 100_000];
const DEPTHS = [10_000, 50_000, 200_000, 1_000_000, 5_000_000];
const ATTEMPTS = 3;
const BURST_REQUESTS = 40;
const BURST_CONCURRENCY = 4;
const TIMEOUT_MS = 20_000;
const QUIET_GAP_S = 5;

const sleep = ms => new Promise(r => setTimeout(r, ms));
const one = s => String(s).replace(/\s+/g, ' ').trim().slice(0, 120);
const n = x => (x == null ? '--' : Number(x).toLocaleString('en-US'));

/* Never a negative block. `hex(-1)` is the string `0x-1`, which an endpoint answers with
 * `-32602 invalid digit found in string` -- a refusal that looks exactly like a policy refusal and
 * is really this tool asking for a block before genesis. On a short chain, which is every dev
 * chain, that is the common case and not the rare one, so the clamp is in the encoder rather than
 * at each call site. */
const hex = v => {
  const b = BigInt(v);
  if (b < 0n) throw new RangeError(`block ${v} is before genesis; a probe must not ask for it`);
  return '0x' + b.toString(16);
};
const at = v => Math.max(0, Number(v));

/** One JSON-RPC call. `why` is the sentence the endpoint gave, trimmed to one line: that text is
 *  the finding in most of these cells. */
async function rpc(url, method, params, { origin = null } = {}) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), TIMEOUT_MS);
  try {
    const headers = { 'content-type': 'application/json' };
    if (origin) headers.origin = origin;
    const res = await fetch(url, {
      method: 'POST', headers, signal: ac.signal,
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    });
    const text = await res.text();
    let body = null;
    try { body = JSON.parse(text); } catch { /* not JSON: the status line is the answer */ }
    if (body && body.error) {
      const code = body.error.code == null ? '' : `${body.error.code} `;
      return { ok: false, why: one(`${code}${body.error.message || ''}`), http: res.status, headers: res.headers };
    }
    if (!res.ok) return { ok: false, why: one(`HTTP ${res.status} ${text}`), http: res.status, headers: res.headers };
    if (!body || !('result' in body)) return { ok: false, why: one(`no result: ${text}`), http: res.status, headers: res.headers };
    return { ok: true, result: body.result, http: res.status, headers: res.headers };
  } catch (e) {
    return { ok: false, why: one(e.name === 'AbortError' ? `no answer in ${TIMEOUT_MS / 1000}s` : (e.message || String(e))) };
  } finally {
    clearTimeout(timer);
  }
}

/* A refusal is not always about the question asked. A pooled hostname answers `eth_blockNumber`
 * from one backend and `eth_getLogs` from another, and when the second is a block behind, a window
 * ending at the head is refused for being beyond the head -- nothing to do with its width. Only a
 * policy refusal may characterise a span. */
const HEAD_SKEW = /beyond current head|requested \d+,? head \d+|header not found|unknown block/i;
const kindOf = why => (HEAD_SKEW.test(why || '') ? 'head-skew' : 'policy');

/* A per-second limit, where an endpoint states one, read out of the refusal rather than from
 * documentation: the number in the sentence is the one in force. */
export const statedRate = why => {
  const s = String(why || '');
  const per = /(\d+)\s*\/\s*second/i.exec(s) || /(\d+)\s+(?:requests?\s+)?per\s+second/i.exec(s);
  if (per) return `${per[1]}/second`;
  if (/\brate limit\b|request limit reached|HTTP 429\b/i.test(s)) return 'stated, no number';
  return null;
};
export const statedFloor = why => {
  const m = /earliest available (\d+)/i.exec(String(why || ''));
  return m ? Number(m[1]) : null;
};

/* ---- the measurements ----------------------------------------------------------------------- */

function logFilter(address, from, to) {
  const f = { fromBlock: hex(from), toBlock: hex(to) };
  /* With no --address the window asks for every log in it, which is what a span cap is actually
     about. A project whose page walks one contract's logs should pass that contract: the figure is
     then the one its own page will meet, and the response stays small. */
  if (address) f.address = address;
  return f;
}
const getLogs = (url, address, from, to) => rpc(url, 'eth_getLogs', [logFilter(address, from, to)]);
const cmdLogs = (url, address, from, to) =>
  `cast rpc eth_getLogs '${JSON.stringify(logFilter(address, from, to))}' --rpc-url ${url}`;

/** Every candidate span attempted ATTEMPTS times. `reliable` is the widest answered on EVERY
 *  attempt, which is the only width a page may count on: a public hostname is a pool and its
 *  backends do not share one span cap, so a single sample is not a property of the endpoint. */
async function spanProfile(url, address, head, spans) {
  const per = [];
  for (const span of spans) {
    /* A span wider than the chain is not a reading about the endpoint's policy. Asked anyway, but
       clamped at genesis and marked, so a 100,000-block probe on a 40-block chain is not reported
       as a 100,000-block success. */
    const from = at(head - span);
    const asked = head - from;
    let ok = 0; const whys = new Set();
    for (let i = 0; i < ATTEMPTS; i++) {
      const r = await getLogs(url, address, from, head);
      if (r.ok) ok++; else whys.add(r.why);
      await sleep(250);
    }
    const w = [...whys];
    per.push({ span, asked, truncated: asked < span, ok, of: ATTEMPTS, whys: w, kinds: w.map(kindOf), cmd: cmdLogs(url, address, from, head) });
  }
  const full = per.filter(p => !p.truncated);
  const reliable = full.filter(p => p.ok === p.of).map(p => p.span).pop()
    ?? (per.filter(p => p.ok === p.of).map(p => p.asked).pop() ?? null);
  const ever = full.filter(p => p.ok > 0).map(p => p.span).pop()
    ?? (per.filter(p => p.ok > 0).map(p => p.asked).pop() ?? null);
  const firstRefused = per.find(p => p.ok < p.of && p.kinds.includes('policy')) || null;
  return { per, reliable, ever, firstRefused, skewed: per.filter(p => p.kinds.includes('head-skew')).map(p => p.span) };
}

/** Fixed depths back from the head, each attempted ATTEMPTS times. Fixed depths rather than a
 *  bisection: bisection assumes one monotone boundary, and against a pool there is none.
 *
 *  An answer is also not proof that history is served there -- a node can answer from an index that
 *  knows an address has no logs in a range without reading pruned bodies, so an empty result means
 *  "nothing found", not "history available". Any floor the endpoint states about ITSELF is kept
 *  separately and is better evidence than anything inferred from an empty array. */
async function depthProfile(url, address, head, span, depths) {
  const per = [];
  let stated = null;
  for (const depth of depths) {
    if (depth >= head) { per.push({ depth, ok: 0, of: 0, skipped: 'deeper than the chain' }); continue; }
    const from = at(head - depth);
    let ok = 0; const whys = new Set();
    for (let i = 0; i < ATTEMPTS; i++) {
      const r = await getLogs(url, address, from, Math.min(head, from + span));
      if (r.ok) ok++;
      else { whys.add(r.why); const f = statedFloor(r.why); if (f != null) stated = Math.max(stated ?? 0, f); }
      await sleep(250);
    }
    per.push({ depth, ok, of: ATTEMPTS, whys: [...whys], cmd: cmdLogs(url, address, from, Math.min(head, from + span)) });
  }
  const all = per.filter(p => p.of > 0 && p.ok === p.of).map(p => p.depth);
  return {
    per,
    reliable: all.length ? Math.max(...all) : null,
    partial: per.filter(p => p.of > 0 && p.ok > 0 && p.ok < p.of).map(p => p.depth),
    ever: per.filter(p => p.ok > 0).map(p => p.depth).pop() ?? null,
    stated,
  };
}

/** Seconds per block, from two block timestamps rather than from a chain's documented target: a
 *  chain can be behind its own target, and the page's "as of" line is only as fresh as the real
 *  interval. On a chain with one block there is no interval to read, and that is reported as such
 *  rather than as zero. */
async function blockTime(url, head) {
  const back = Math.min(100, head);
  if (back < 1) return { seconds: null, why: `the chain is ${head + 1} block(s) long: no interval to measure`, cmd: null };
  const older = at(head - back);
  const a = await rpc(url, 'eth_getBlockByNumber', [hex(older), false]);
  const b = await rpc(url, 'eth_getBlockByNumber', [hex(head), false]);
  /* No pipe in the string: these commands are printed inside markdown table cells, and a bare `|`
     ends the cell and silently truncates the command a reader is meant to be able to run. */
  const cmd = `cast block ${head} --json --rpc-url ${url}  # timestamp, and the same for block ${older}`;
  if (!a.ok || !b.ok) return { seconds: null, why: one((a.why || '') + (b.why || '')), cmd };
  if (!a.result || !b.result) return { seconds: null, why: 'a block the endpoint reported as its own head came back null', cmd };
  const dt = Number(BigInt(b.result.timestamp) - BigInt(a.result.timestamp));
  const blocks = Number(BigInt(b.result.number) - BigInt(a.result.number));
  if (blocks <= 0) return { seconds: null, why: `the two blocks read ${blocks} apart`, cmd };
  return { seconds: dt / blocks, over: blocks, cmd };
}

/** A burst: BURST_REQUESTS requests, BURST_CONCURRENCY at a time, all inside a depth already proven
 *  answerable and each window distinct.
 *
 *  Every window is held at a depth that answers, by construction. A first draft walked
 *  backwards one span per request and reported a depth refusal as throttling: a rate measurement
 *  that can fail for a reason other than rate measures nothing. Distinct windows also stop a cache
 *  answering for the endpoint. */
async function burst(url, address, head, span, oldest) {
  const lo = at(Math.min(oldest, at(head - span)));
  const hi = at(head - span);
  /* On a chain shorter than one span, lo and hi collapse to 0 and every request asks the same
     window. Said out loud rather than passed off as 40 distinct readings. */
  const step = hi > lo ? Math.max(1, Math.floor((hi - lo) / Math.max(1, BURST_REQUESTS - 1))) : 0;
  let answered = 0, refused = 0, first = null;
  for (let i = 0; i < BURST_REQUESTS; i += BURST_CONCURRENCY) {
    const batch = [];
    for (let k = 0; k < BURST_CONCURRENCY && i + k < BURST_REQUESTS; k++) {
      const from = at(Math.min(hi, lo + (i + k) * step));
      batch.push(getLogs(url, address, from, Math.min(head, from + span)));
    }
    for (const r of await Promise.all(batch)) {
      if (r.ok) answered++; else { refused++; if (!first) first = r.why; }
    }
  }
  return {
    answered, refused, first, distinct: step > 0,
    cmd: `${BURST_REQUESTS} x eth_getLogs, ${BURST_CONCURRENCY} in flight, windows of ${span} between blocks ${lo} and ${hi + span}`,
  };
}

/** What the browser is told. An endpoint with deep history and no CORS header is useless to the
 *  page, so this is as load-bearing as the depth. */
async function corsFor(url, origin) {
  if (!origin) return { allow: '(not asked: no --origin)', ok: null, cmd: null };
  const r = await rpc(url, 'eth_blockNumber', [], { origin });
  const allow = r.headers ? (r.headers.get('access-control-allow-origin') || '') : '';
  return {
    allow: allow || '(none)',
    ok: allow === '*' || allow === origin,
    why: r.ok ? null : r.why,
    cmd: `curl -s -D- -o/dev/null -H 'origin: ${origin}' -H 'content-type: application/json' --data '{"jsonrpc":"2.0","id":1,"method":"eth_blockNumber","params":[]}' ${url}`,
  };
}

/* ---- one endpoint --------------------------------------------------------------------------- */

async function measure(cand, args) {
  const url = cand.url;
  const row = { url, role: cand.role || 'given', declaredChain: cand.chain == null ? null : String(cand.chain) };

  /* The chain first, before any figure. A reading filed under the wrong chain is worse than no
     reading, and `--chain` is a filter over this answer rather than a label applied to it. */
  const id = await rpc(url, 'eth_chainId', []);
  if (!id.ok) {
    row.chain = null; row.answersNothing = true; row.why = `eth_chainId: ${id.why}`;
    row.chainCmd = `cast chain-id --rpc-url ${url}`;
    return row;
  }
  row.chain = String(parseInt(id.result, 16));
  row.chainCmd = `cast chain-id --rpc-url ${url}`;
  if (args.chains.length && !args.chains.includes(row.chain)) {
    row.refusedChain = true;
    row.why = `answers chain ${row.chain}, which --chain did not ask for (${args.chains.join(', ')})`;
    return row;
  }
  if (row.declaredChain && row.declaredChain !== row.chain) {
    /* The list is the project's record and the node is the fact. A disagreement is reported and the
       node wins; it is usually a URL that was re-pointed under the project's feet. */
    row.declaredMismatch = true;
  }

  const bn = await rpc(url, 'eth_blockNumber', []);
  if (!bn.ok) { row.answersNothing = true; row.why = `eth_blockNumber: ${bn.why}`; return row; }
  row.head = parseInt(bn.result, 16);
  row.headCmd = `cast block-number --rpc-url ${url}`;

  const s = await spanProfile(url, args.address, row.head, args.spans);
  row.spans = s.per;
  row.span = s.reliable;
  row.spanEver = s.ever;
  row.spanCmd = (s.per.find(p => p.span === s.reliable) || s.per[0]).cmd;
  row.spanRefusedAt = s.firstRefused ? s.firstRefused.span : null;
  row.spanRefusedWhy = s.firstRefused ? s.firstRefused.whys.filter(w => kindOf(w) === 'policy').join(' / ') : null;
  row.headSkewAt = s.skewed;
  if (row.spanEver == null) {
    row.answersNothing = true;
    row.why = row.spanRefusedWhy || 'every span refused on every attempt';
    return row;
  }

  row.depthAtSpan = row.span ?? row.spanEver;
  row.depthSpanReliable = row.span != null;
  const d = await depthProfile(url, args.address, row.head, row.depthAtSpan, args.depths);
  row.depths = d.per;
  row.depth = d.reliable;
  row.depthEver = d.ever;
  row.depthPartial = d.partial;
  row.statedFloor = d.stated;
  row.oldest = row.depth == null ? at(row.head - row.depthAtSpan) : at(row.head - row.depth);
  row.depthCmd = (d.per.find(p => p.depth === d.reliable) || d.per[0] || {}).cmd || '(every depth is deeper than this chain)';

  const t = await blockTime(url, row.head);
  row.blockSeconds = t.seconds; row.blockWhy = t.why; row.blockOver = t.over; row.blockCmd = t.cmd;

  const b = await burst(url, args.address, row.head, row.depthAtSpan, row.oldest);
  row.burstAnswered = b.answered; row.burstRefused = b.refused; row.burstFirst = b.first;
  row.burstDistinct = b.distinct; row.burstCmd = b.cmd;

  const c = await corsFor(url, args.origin);
  row.cors = c.allow; row.corsUsable = c.ok; row.corsCmd = c.cmd;

  const said = [row.spanRefusedWhy, row.burstFirst, ...(row.depths || []).flatMap(x => x.whys || [])].filter(Boolean);
  row.statedRate = said.map(statedRate).find(Boolean) || null;
  row.answersNothing = false;
  return row;
}

/* ---- the table ------------------------------------------------------------------------------ */

function markdown(rows, args, when, waited) {
  const out = [];
  out.push(`Read ${when} by \`tools/rpc-depth.mjs\`.`);
  out.push('');
  out.push(`Each span and each depth was attempted **${ATTEMPTS} times**; a bold figure is the one`
    + ' answered on *every* attempt, which is the only one a page may count on. A fraction means the'
    + ' endpoint is a pool whose backends disagree.');
  out.push('');
  out.push(`**Quiet gap before the first call of each endpoint: ${waited} s.** A burst figure taken`
    + ' straight after another run of this tool measures this tool, and the gap belongs to the'
    + " address these calls come from rather than to this process -- a peer's run spends it too. If"
    + ' something else was talking to these endpoints inside that window, the burst column is'
    + ' confounded and should be re-read, not explained.');
  if (args.address) out.push('', `Logs were filtered on \`${args.address}\`.`);
  else out.push('', 'Logs were **not** filtered on an address: every window asked for all logs in it.'
    + ' Pass `--address` with the contract the page walks to measure the figure that page will meet.');
  out.push('');
  out.push('| chain | endpoint | role | span, reliable / ever | refused past it | depth, blocks back | states about itself | block time | burst | CORS |');
  out.push('|:--|:--|:--|--:|:--|--:|:--|--:|:--|:--|');
  for (const r of rows) {
    if (r.refusedChain) {
      out.push(`| ${r.chain} | \`${r.url}\` | ${r.role} | **refused** | ${r.why} | -- | -- | -- | -- | -- |`);
      continue;
    }
    if (r.answersNothing) {
      out.push(`| ${r.chain ?? '?'} | \`${r.url}\` | ${r.role} | **nothing** | ${r.why || '--'} | -- | -- | -- | -- | ${r.cors || '--'} |`);
      continue;
    }
    const span = `${r.span == null ? 'none' : '**' + n(r.span) + '**'} / ${n(r.spanEver)}`
      + (r.headSkewAt && r.headSkewAt.length ? ' - head skew seen' : '');
    const refused = r.spanRefusedAt == null ? 'nothing wider refused' : `${n(r.spanRefusedAt)}: ${r.spanRefusedWhy}`;
    const depth = (r.depth == null ? 'none' : `**${n(r.depth)}**`) + (r.depthSpanReliable ? '' : ' (at an unreliable width)');
    const stated = r.statedFloor != null ? `earliest available ${n(r.statedFloor)}` : '--';
    const bt = r.blockSeconds == null ? (r.blockWhy || '--') : `${r.blockSeconds.toFixed(2)} s over ${r.blockOver}`;
    const bu = `${r.burstAnswered}/${r.burstAnswered + r.burstRefused} answered`
      + (r.burstRefused ? ` - ${r.burstFirst}` : '')
      + (r.burstDistinct ? '' : ' - one window, this chain is shorter than a span')
      + (r.statedRate ? ` - limit ${r.statedRate}` : '');
    out.push(`| ${r.chain} | \`${r.url}\` | ${r.role} | ${span} | ${refused} | ${depth} | ${stated} | ${bt} | ${bu} | ${r.cors}${r.corsUsable === false ? ' **unusable**' : ''} |`);
  }

  /* Each figure beside the call that produced it. The table above is for comparing endpoints; this
     is for doubting one of its cells, which a reader should be able to do without reading this
     file. */
  for (const r of rows) {
    out.push('', `### ${r.url} (chain ${r.chain ?? 'unreadable'})`, '');
    out.push('| figure | reading | command |');
    out.push('|:--|:--|:--|');
    const line = (k, v, c) => out.push(`| ${k} | ${v} | ${c ? '`' + c + '`' : '--'} |`);
    line('chain id', r.chain ?? 'unreadable', r.chainCmd);
    if (r.declaredMismatch) line('declared chain', `${r.declaredChain} in tools/rpc-endpoints.json, and the node says ${r.chain}`, 'tools/rpc-endpoints.json');
    if (r.refusedChain) { line('refused', r.why, null); continue; }
    line('head', n(r.head), r.headCmd);
    if (r.answersNothing) { line('answers', r.why, null); continue; }
    line('widest reliable span', n(r.span), r.spanCmd);
    line('oldest block served', n(r.oldest), r.depthCmd);
    line('block time', r.blockSeconds == null ? (r.blockWhy || '--') : `${r.blockSeconds.toFixed(2)} s`, r.blockCmd);
    line('burst', `${r.burstAnswered}/${r.burstAnswered + r.burstRefused} answered`, r.burstCmd);
    line('CORS', r.cors, r.corsCmd);
  }
  return out.join('\n');
}

/* ---- arguments and endpoints ---------------------------------------------------------------- */

function parseArgs(argv) {
  const out = {
    chains: [], endpoints: [], origin: null, address: null, json: null, md: null,
    spans: SPANS, depths: DEPTHS, quietGap: QUIET_GAP_S,
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      const v = argv[++i];
      if (v === undefined) { console.error(`rpc-depth: ${a} is given with no value`); process.exit(2); }
      return v;
    };
    if (a === '--chain') out.chains.push(String(Number(next())));
    else if (a === '--endpoint') out.endpoints.push(next());
    else if (a === '--origin') out.origin = next();
    else if (a === '--address') out.address = next();
    else if (a === '--json') out.json = next();
    else if (a === '--md') out.md = next();
    else if (a === '--quiet-gap') out.quietGap = Number(next());
    else if (a === '--spans') out.spans = next().split(',').map(s => Number(s.trim())).filter(Boolean);
    else if (a === '--depths') out.depths = next().split(',').map(s => Number(s.trim())).filter(Boolean);
    else if (a === '--selftest') { /* handled before parsing */ }
    else { console.error(`rpc-depth: unknown argument ${a}`); process.exit(2); }
  }
  if (out.address && !/^0x[0-9a-fA-F]{40}$/.test(out.address)) {
    console.error(`rpc-depth: --address must be a 20-byte hex address, got ${JSON.stringify(out.address)}`);
    process.exit(2);
  }
  if (!Number.isFinite(out.quietGap) || out.quietGap < 0) {
    console.error('rpc-depth: --quiet-gap takes a number of seconds');
    process.exit(2);
  }
  return out;
}

/* The project's own list. Shipped with no entries on purpose: see the header. */
function fromFile() {
  const f = join(import.meta.dirname, 'rpc-endpoints.json');
  if (!existsSync(f)) return [];
  let doc;
  try {
    doc = JSON.parse(readFileSync(f, 'utf8'));
  } catch (e) {
    console.error(`rpc-depth: tools/rpc-endpoints.json is not readable JSON (${e.message})`);
    process.exit(2);
  }
  const list = doc.endpoints;
  if (!Array.isArray(list)) {
    console.error('rpc-depth: tools/rpc-endpoints.json needs an "endpoints" array');
    process.exit(2);
  }
  return list.map(e => (typeof e === 'string' ? { url: e, role: 'listed' } : { role: 'listed', ...e }));
}

/* ---- selftest ------------------------------------------------------------------------------- */

/* The readers in this file, over refusal texts measured in the field, and the block encoder's
 * clamp. A rate limit fires when an endpoint feels like it, so a run can see none and leave that
 * column empty -- which says nothing about whether the reader works. This does, with no network.
 */
function selftest() {
  let bad = 0;
  const check = (label, got, want) => {
    const ok = JSON.stringify(got) === JSON.stringify(want);
    if (!ok) bad++;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${label} = ${JSON.stringify(got)}${ok ? '' : ` want ${JSON.stringify(want)}`}`);
  };
  for (const [text, want] of [
    ['HTTP 429 {"code":-32007,"message":"25/second request limit reached"}', '25/second'],
    ['-32011 request limit reached', 'stated, no number'],
    ['-32005 rate limit exceeded', 'stated, no number'],
    ['100 requests per second allowed', '100/second'],
    ['-32701 exceed maximum block range: 50000', null],
    ['-32614 eth_getLogs is limited to a 429 range', null],
    ['4444 pruned history unavailable', null],
    ['', null],
  ]) check(`statedRate(${JSON.stringify(text.slice(0, 48))})`, statedRate(text), want);

  check('statedFloor("… earliest available 1000000")', statedFloor('4444 pruned history unavailable: requested 360085, earliest available 1000000'), 1_000_000);
  check('statedFloor("pruned history unavailable")', statedFloor('pruned history unavailable'), null);
  check('kindOf("block range extends beyond current head block")', kindOf('block range extends beyond current head block'), 'head-skew');
  check('kindOf("exceed maximum block range: 50000")', kindOf('exceed maximum block range: 50000'), 'policy');

  /* The clamp. This is the bug an earlier version had against a short chain: a negative fromBlock went out
     as the string `0x-...` and came back `-32602 invalid digit found in string`, which is
     indistinguishable from a policy refusal in a table. */
  check('at(-1)', at(-1), 0);
  check('hex(0)', hex(0), '0x0');
  let threw = null;
  try { hex(-1); } catch (e) { threw = e.constructor.name; }
  check('hex(-1) throws', threw, 'RangeError');

  console.log(bad ? `\n${bad} reading(s) wrong` : '\nevery reading correct');
  return bad ? 1 : 0;
}

/* ---- go ------------------------------------------------------------------------------------- */

if (process.argv.includes('--selftest')) process.exit(selftest());

const args = parseArgs(process.argv);
const cands = [...args.endpoints.map(url => ({ url, role: 'given' })), ...fromFile()];
if (!cands.length) {
  console.error('rpc-depth: no endpoints. Pass --endpoint <url>, or fill tools/rpc-endpoints.json,');
  console.error('  which ships with no entries because measuring this project\'s endpoints is this project\'s work.');
  process.exit(2);
}

const when = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
const rows = [];
for (const cand of cands) {
  process.stderr.write(`- ${cand.url}: waiting ${args.quietGap}s quiet, then reading\n`);
  await sleep(args.quietGap * 1000);
  const row = await measure(cand, args);
  rows.push(row);
  process.stderr.write(`  ${row.refusedChain ? `REFUSED (${row.why})`
    : row.answersNothing ? `NOTHING (${row.why})`
    : `chain ${row.chain}, span ${n(row.span)}/${n(row.spanEver)}, oldest ${n(row.oldest)}, burst ${row.burstAnswered}/${row.burstAnswered + row.burstRefused}, cors ${row.cors}`}\n`);
}

const md = markdown(rows, args, when, args.quietGap);
console.log(md);
if (args.md) await writeFile(args.md, md + '\n');
if (args.json) await writeFile(args.json, JSON.stringify({ when, origin: args.origin, address: args.address, quietGapSeconds: args.quietGap, rows }, null, 2) + '\n');

const refused = rows.filter(r => r.refusedChain);
const silent = rows.filter(r => r.answersNothing);
if (refused.length) console.error(`\n${refused.length} endpoint(s) refused: ${refused.map(r => `${r.url} ${r.why}`).join('; ')}`);
if (silent.length) console.error(`\n${silent.length} endpoint(s) answered nothing: ${silent.map(r => `${r.url} (${r.why})`).join('; ')}`);
process.exit(refused.length || silent.length ? 1 : 0);
