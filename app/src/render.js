/* State · ward renderer — JS mirror of src/WardRenderer.sol.
   Every string here must match the Solidity output byte-for-byte (test/parity.mjs).
   No dependencies. Inlined into index.html by build.mjs; imported by test/parity.mjs. */
const Ward = (() => {
  // ---- keccak-256 (compact BigInt implementation; only used for salt + selectors) --------------
  const M64 = (1n << 64n) - 1n;
  const RC = [0x1n,0x8082n,0x800000000000808an,0x8000000080008000n,0x808bn,0x80000001n,0x8000000080008081n,0x8000000000008009n,0x8an,0x88n,0x80008009n,0x8000000an,0x8000808bn,0x800000000000008bn,0x8000000000008089n,0x8000000000008003n,0x8000000000008002n,0x8000000000000080n,0x800an,0x800000008000000an,0x8000000080008081n,0x8000000000008080n,0x80000001n,0x8000000080008008n];
  const RO = [[0,36,3,41,18],[1,44,10,45,2],[62,6,43,15,61],[28,55,25,21,56],[27,20,39,8,14]];
  const rot = (v, n) => n === 0 ? v : (((v << BigInt(n)) | (v >> BigInt(64 - n))) & M64);
  function keccakF(st) {
    for (let r = 0; r < 24; r++) {
      const C = [];
      for (let x = 0; x < 5; x++) C[x] = st[x] ^ st[x + 5] ^ st[x + 10] ^ st[x + 15] ^ st[x + 20];
      for (let x = 0; x < 5; x++) { const D = C[(x + 4) % 5] ^ rot(C[(x + 1) % 5], 1); for (let y = 0; y < 25; y += 5) st[x + y] ^= D; }
      const B = new Array(25);
      for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) B[y + 5 * ((2 * x + 3 * y) % 5)] = rot(st[x + 5 * y], RO[x][y]);
      for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) st[x + 5 * y] = B[x + 5 * y] ^ ((~B[(x + 1) % 5 + 5 * y] & M64) & B[(x + 2) % 5 + 5 * y]);
      st[0] ^= RC[r];
    }
  }
  /** keccak256 of a Uint8Array → 32-byte hex without 0x */
  function keccak(bytes) {
    const rate = 136, st = new Array(25).fill(0n);
    const padded = new Uint8Array(Math.ceil((bytes.length + 1) / rate) * rate);
    padded.set(bytes); padded[bytes.length] |= 0x01; padded[padded.length - 1] |= 0x80;
    for (let off = 0; off < padded.length; off += rate) {
      for (let i = 0; i < 17; i++) { let l = 0n; for (let b = 7; b >= 0; b--) l = (l << 8n) | BigInt(padded[off + i * 8 + b]); st[i] ^= l; }
      keccakF(st);
    }
    let out = '';
    for (let i = 0; i < 4; i++) { let l = st[i]; for (let b = 0; b < 8; b++) { out += (Number(l & 0xffn)).toString(16).padStart(2, '0'); l >>= 8n; } }
    return out;
  }
  const utf8 = s => new TextEncoder().encode(s);
  const hexBytes = h => { h = h.replace(/^0x/, ''); const u = new Uint8Array(h.length / 2); for (let i = 0; i < u.length; i++) u[i] = parseInt(h.substr(i * 2, 2), 16); return u; };

  // ---- tables (Palette.sol) ----------------------------------------------------------------------
  const GROUNDS = [[0x34363c,0x2a2c31],[0x26272b,0x1e1f23],[0x262a22,0x1e2119],[0x3a1f22,0x2d181a],[0x1f2833,0x171d26],[0x2b2620,0x211d18],[0x23302a,0x1a241f],[0x2e2331,0x231b26],[0x2c2f33,0x222528],[0x3a3630,0x2e2b26]];
  const TONES = [0xc9c2a6,0x9fb7a0,0xd46a5a,0xa9a5b3,0xd9b46a,0x8a8a85];
  const TINTS = [0x5b4638,0x5a5c3a,0x7a3b3d,0x3b5a5a,0x6a4a2a,0x4a4460];
  const INK = 0x0d0e10, PLATE = 0xc9bfa8;
  const WING = ['veil','wrap','hair','hood','bars','plate','sunken','rim','ink','doubled'];
  const GROUND = ['ash','graphite','olive','oxblood','slate','tobacco','moss','plum','iron','bone'];
  const TONE = ['bone','green','rust','lilac','sodium','ash'];
  const HORIZON = ['high','low','none'];
  const LIGHT = ['none','slit','cone','glow'];
  const TEX = ['h45','h135','dots','none'];
  const ANCHOR = [[0,8],[0,15],[0,12],[0,3],[0,8],[0,0],[0,-18],[0,0],[0,4],[0,0]];
  /* mirror of State.wing()'s constants; the dapp reads only admitted counts from the chain, so
     test/parity.mjs diffs these and ANCHOR against wing() */
  const RULES = [
    {cap:40},{cap:32},{cap:36},{cap:40},{cap:18,minS:16},{cap:18,minS:16},
    {cap:10,fixed:true},{cap:10,needsLight:true},{cap:28},{cap:24,maxS:10}];
  const SUNKEN = {x:100,yRaw:80,sRaw:18};
  const REASON = ['ok','wing out of range','wing full','scale below wing minimum','scale above wing maximum',
    'wing needs a light','wing placement is fixed','x out of range','y out of range','enum out of range',
    'reserved bit set','wrong fee','sold out'];

  // ---- Num.fmt ------------------------------------------------------------------------------------
  function fmt(h) {
    const neg = h < 0, a = Math.abs(h), ip = Math.floor(a / 100), fp = a % 100;
    let s = String(ip);
    if (fp !== 0) s += fp % 10 === 0 ? '.' + (fp / 10) : '.' + (fp < 10 ? '0' : '') + fp;
    return neg ? '-' + s : s;
  }
  const hex6 = c => '#' + c.toString(16).padStart(6, '0');
  const clamp = v => Math.max(0, Math.min(255, v));
  const lighten = (c, amt) => (clamp((c >> 16) + amt) << 16) | (clamp(((c >> 8) & 255) + amt) << 8) | clamp((c & 255) + amt);

  // ---- Design.sol -------------------------------------------------------------------------------
  const M28 = 0x0fffffffn;
  function decode(w) {
    w = BigInt(w);
    return { grid: Number(w & M28), x: Number((w >> 28n) & 0xffn), yRaw: Number((w >> 36n) & 0x7fn), sRaw: Number((w >> 43n) & 0x1fn),
      ground: Number((w >> 48n) & 0xfn), horizon: Number((w >> 52n) & 3n), light: Number((w >> 54n) & 3n),
      tone: Number((w >> 56n) & 7n), wing: Number((w >> 59n) & 0xfn), reserved: (w >> 63n) !== 0n };
  }
  function encode(c) {
    return (BigInt(c.grid) & M28) | (BigInt(c.x) << 28n) | (BigInt(c.yRaw) << 36n) | (BigInt(c.sRaw) << 43n)
      | (BigInt(c.ground) << 48n) | (BigInt(c.horizon) << 52n) | (BigInt(c.light) << 54n) | (BigInt(c.tone) << 56n) | (BigInt(c.wing) << 59n);
  }
  function record(r) {
    r = BigInt(r);
    return { design: r & ((1n << 63n) - 1n), mintIndex: Number((r >> 64n) & 0xffn),
      minter: '0x' + ((r >> 72n) & ((1n << 160n) - 1n)).toString(16).padStart(40, '0') };
  }
  const extra = e => { e = BigInt(e); return { admittedBlock: Number(e & 0xffffffffn), lastTransferBlock: Number((e >> 32n) & 0xffffffffn) }; };
  /** The collection's counts from State's own reads, not parity output. `records` is dump()'s first
      array, which is totalMinted long and holds a zero for exactly the burned ids (src/State.sol
      dump()); `admitted` is admitted()'s ten wing counters, which never decrease. A burned id stays
      consumed, so `minted` never goes down, and a wing whose only ward burned is still a wing. */
  function census(records, admitted) {
    const burned = [];
    records.forEach((r, i) => { if (BigInt(r) === 0n) burned.push(i + 1); });
    return { minted: records.length, burned, wings: admitted.filter(n => Number(n) > 0).length };
  }
  /** The gallery's headline from a census: always "of 256", the burn clause only when there is a burn. */
  const headline = c => `${c.minted} of 256 wards${c.burned.length ? ` · ${c.burned.length} burned` : ''} · ${c.wings} wings`;

  // ---- Hand.sol ---------------------------------------------------------------------------------
  function salt(minter, idx) {
    const b = new Uint8Array(21); b.set(hexBytes(minter), 0); b[20] = idx & 255;
    return hexBytes(keccak(b));
  }
  const TILT = [0,0,0,0,0,0,3,-3,3,-3,5,-5,3,-3,0,0];
  function hand(minter, idx, wing) {
    const a = BigInt(minter), s = salt(minter, idx);
    const sx = (a & 1n) === 1n ? 1 : -1, sy = ((a >> 4n) & 1n) === 1n ? 1 : -1;
    const h = { tint: Number((a >> 8n) % 6n) };
    h.mx = sx * ((s[0] & 1) === 1 ? 2 : 3);
    h.my = sy * ((s[1] & 1) === 1 ? 2 : 3);
    h.tilt = TILT[s[2] & 15];
    if (wing === 5 && h.tilt === 0) h.tilt = -3;
    if (wing === 9) h.tilt = 0;
    const t = s[3] % 10; h.tex = t < 4 ? 0 : t < 7 ? 1 : t === 7 ? 2 : 3;
    h.watcher = (s[4] & 15) === 0;
    h.dbl = (s[5] & 15) === 1 && wing !== 9;
    h.dir = (h.mx > 0 ? (h.my > 0 ? 'down-right' : 'up-right') : (h.my > 0 ? 'down-left' : 'up-left'));
    h.salt = Array.from(s.slice(0, 4)).map(x => x.toString(16).padStart(2, '0')).join('');
    return h;
  }

  // ---- WardRenderer.sol --------------------------------------------------------------------------
  function ctx(c, h) {
    const k = { c, h, wing: c.wing, sunk: c.wing === 6 };
    [k.wall, k.floor] = GROUNDS[c.ground]; k.tone = TONES[c.tone];
    if (k.sunk) { k.cx = 10000; k.cy = 13500; k.s = 158; k.r = 6000; }
    else { k.cx = c.x * 100; k.cy = (55 + c.yRaw) * 100; k.s = 70 + 5 * c.sRaw; k.r = 38 * k.s; }
    k.side = k.cx <= 10000 ? 1 : -1;
    k.body = k.sunk ? '' : `M${fmt(k.cx - 54 * k.s)} 200 L${fmt(k.cx - 46 * k.s)} ${fmt(k.cy + 42 * k.s)} Q${fmt(k.cx)} ${fmt(k.cy + 18 * k.s)} ${fmt(k.cx + 46 * k.s)} ${fmt(k.cy + 42 * k.s)} L${fmt(k.cx + 54 * k.s)} 200 Z`;
    return k;
  }
  const fig = (k, fill, op, dx, dy) =>
    `<g transform="translate(${dx},${dy})" fill="${hex6(fill)}${op ? `" fill-opacity="${op}` : ''}">${k.sunk ? '' : `<path d="${k.body}"/>`}<circle cx="${fmt(k.cx)}" cy="${fmt(k.cy)}" r="${fmt(k.r)}"/></g>`;

  function under(k) {
    const ink = hex6(INK), w = k.wing;
    if (w === 0) return `<path d="M-38 -8 Q0 -46 38 -8 L42 90 L-42 90 Z" fill="${hex6(lighten(INK, 8))}"/><g stroke="${ink}" stroke-opacity=".6" stroke-width="1" fill="none"><path d="M-24 -12 L-26 90"/><path d="M0 -38 L0 90"/><path d="M24 -12 L26 90"/></g>`;
    if (w === 2) return `<ellipse cx="0" cy="14" rx="11" ry="19" fill="${hex6(lighten(k.wall, -6))}"/>`;
    if (w === 3) return `<path d="M-40 3 Q-33 -41 0 -41 Q33 -41 40 3 L42 60 L-42 60 Z" fill="${hex6(lighten(INK, 8))}"/><ellipse cx="0" cy="4" rx="22" ry="30" fill="${ink}"/>`;
    if (w === 5) return `<path d="M-27 -25 Q0 -36 27 -25 L29 24 Q0 35 -29 24 Z" fill="${hex6(PLATE)}"/>`;
    if (w === 7) return `<path d="M0 -38 A38 38 0 0 ${k.side > 0 ? '1' : '0'} 0 38" fill="none" stroke="${hex6(k.tone)}" stroke-width="2" stroke-opacity=".9"/>`;
    return '';
  }
  function over(k) {
    const w = k.wing;
    if (w === 1) return `<g fill="${hex6(lighten(INK, 12))}"><rect x="-36" y="-30" width="72" height="8" rx="4"/><rect x="-38" y="-16" width="76" height="8" rx="4"/><rect x="-38" y="-2" width="76" height="8" rx="4"/><rect x="-36" y="26" width="72" height="8" rx="4"/></g>`;
    if (w === 2) { const ink = hex6(INK); return `<path d="M-40 -28 Q-34 -50 0 -46 L-5 18 L-10 100 Q-30 106 -48 98 Z" fill="${ink}"/><path d="M0 -46 Q34 -50 40 -28 L48 98 Q30 106 10 100 L5 18 Z" fill="${ink}"/>`; }
    if (w === 4) return `<g fill="${hex6(k.wall)}"><rect x="-45" y="-30" width="90" height="5"/><rect x="-45" y="-18" width="90" height="5"/><rect x="-45" y="-6" width="90" height="5"/><rect x="-45" y="18" width="90" height="5"/><rect x="-45" y="30" width="90" height="5"/></g>`;
    if (w === 8) return `<g fill="${hex6(lighten(INK, 14))}" fill-opacity=".75"><rect x="-13" y="-5" width="3" height="35" rx="1.5"/><rect x="-1" y="-8" width="2" height="47" rx="1"/><rect x="13" y="-2" width="3" height="28" rx="1.5"/></g>`;
    return '';
  }
  function leak(k) {
    const g = k.c.grid; if (g === 0) return '';
    const [ax, ay] = ANCHOR[k.wing], fill = hex6(k.wing === 5 ? INK : k.tone);
    let out = '';
    for (let rw = 0; rw < 7; rw++) for (let col = 0; col < 7; col++) {
      const src = col < 4 ? col : 6 - col;
      if (((g >> (rw * 4 + src)) & 1) === 0) continue;
      out += `<rect x="${fmt(ax * 100 + (2 * col - 7) * 130)}" y="${fmt(ay * 100 + (2 * rw - 7) * 130)}" width="2.6" height="2.6" fill="${fill}" fill-opacity=".9"/>`;
    }
    return out;
  }

  /** Ordered layers. Concatenating .v reproduces WardRenderer.preview() exactly. */
  function layers(c, h) {
    const k = ctx(c, h), L = [], add = (n, v) => { if (v) L.push({ n, v }); };
    add('open', `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="ward">`);
    if (h.tex !== 3) {
      const pat = h.tex === 2 ? `<circle cx="2.5" cy="2.5" r=".7" fill="#fff" fill-opacity=".06"/>` : `<path d="${h.tex === 0 ? 'M0 5L5 0' : 'M0 0L5 5'}" stroke="#fff" stroke-opacity=".05"/>`;
      add('open', `<defs><pattern id="p" width="5" height="5" patternUnits="userSpaceOnUse">${pat}</pattern></defs>`);
    }
    add('open', `<clipPath id="c"><rect width="200" height="200"/></clipPath><g clip-path="url(#c)">`);
    add('wall', `<rect width="200" height="200" fill="${hex6(k.wall)}"/>`);
    if (!k.sunk && c.horizon !== 2) {
      const y = c.horizon === 0 ? Math.floor((k.cy + k.r + 850) / 100) * 100 : 18500;
      if (y < 20000) add('floor', `<rect y="${fmt(y)}" width="200" height="${fmt(20000 - y)}" fill="${hex6(k.floor)}"/>`);
    }
    if (c.light === 1) {
      let x; if (k.side > 0) { x = k.cx - 40 * k.s; if (x < 600) x = 600; x -= 1000; } else { x = k.cx + 40 * k.s; if (x > 19400) x = 19400; }
      add('light', `<rect x="${fmt(x)}" y="0" width="10" height="200" fill="${hex6(lighten(k.wall, 14))}"/>`);
    } else if (c.light === 2) add('light', `<path d="M${fmt(k.cx - 1200)} 0 L${fmt(k.cx - 8000)} 200 L${fmt(k.cx + 8000)} 200 L${fmt(k.cx + 1200)} 0 Z" fill="${hex6(k.tone)}" fill-opacity="0.12"/>`);
    else if (c.light === 3) add('light', `<circle cx="${k.side > 0 ? '225' : '-25'}" cy="100" r="95" fill="${hex6(k.tone)}" fill-opacity="0.08"/>`);
    if (h.tex !== 3) add('texture', `<rect width="200" height="200" fill="url(#p)"/>`);
    if (h.watcher) { const t = hex6(k.tone); add('watcher', `<circle cx="18" cy="40" r="2.5" fill="${t}" fill-opacity=".7"/><circle cx="29" cy="40" r="2.5" fill="${t}" fill-opacity=".7"/>`); }
    if (k.wing === 9) add('echo', fig(k, lighten(k.wall, 18), '', 14, -4));
    if (h.dbl) add('double pull', fig(k, TINTS[(h.tint + 3) % 6], '.45', -h.mx, -h.my));
    add('pull', fig(k, TINTS[h.tint], '.55', h.mx, h.my));
    add('figure', fig(k, INK, '', 0, 0));
    add('head', `<g transform="translate(${fmt(k.cx)},${fmt(k.cy)}) rotate(${h.tilt}) scale(${fmt(k.s)})">`);
    add(WING[k.wing], under(k));
    add('leak', leak(k));
    add(WING[k.wing], over(k));
    add('head', `</g>`);
    if (k.sunk) add('floor', `<rect y="120" width="200" height="80" fill="${hex6(k.floor)}"/><rect y="119" width="200" height="2" fill="${hex6(lighten(k.floor, 10))}"/>`);
    add('close', `</g></svg>`);
    return L;
  }
  const svg = (c, h) => layers(c, h).map(l => l.v).join('');

  /** Same content with every drawable layer wrapped for the mint-page reveal. Not parity output. */
  function staged(c, h) {
    let i = 0;
    return layers(c, h).map(l => (l.n === 'open' || l.n === 'close' || l.n === 'head') ? l.v : `<g class="L" data-i="${i++}" style="opacity:0">${l.v}</g>`).join('');
  }
  const cells = g => { let n = 0; for (let rw = 0; rw < 7; rw++) for (let col = 0; col < 4; col++) if ((g >> (rw * 4 + col)) & 1) n += col === 3 ? 1 : 2; return n; };

  return { keccak, utf8, hexBytes, fmt, hex6, lighten, decode, encode, record, extra, census, headline, salt, hand, layers, svg, staged, cells,
    GROUNDS, TONES, TINTS, WING, GROUND, TONE, HORIZON, LIGHT, TEX, ANCHOR, RULES, SUNKEN, REASON };
})();
export default Ward;
