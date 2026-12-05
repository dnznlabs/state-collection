#!/usr/bin/env node
/* Diffs app/src/render.js against the Solidity renderer.
   forge test --match-contract Parity   (writes out/parity/*.txt)
   node test/parity.mjs                  (exit 1 on any mismatch) */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Ward from '../app/src/render.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const count = +readFileSync(join(root, 'out/parity/count'), 'utf8');
let bad = 0;
for (let i = 0; i < count; i++) {
  const [d, m, idx, ...rest] = readFileSync(join(root, `out/parity/${i}.txt`), 'utf8').split('\n');
  const expected = rest.join('\n').trim();
  const cfg = Ward.decode(BigInt(d));
  const got = Ward.svg(cfg, Ward.hand(m, +idx, cfg.wing));
  if (got !== expected) {
    bad++;
    let k = 0; while (k < got.length && got[k] === expected[k]) k++;
    console.log(`✗ fixture ${i} · wing ${Ward.WING[cfg.wing]} · first diff at ${k}\n  sol: …${expected.slice(Math.max(0, k - 40), k + 60)}\n  js : …${got.slice(Math.max(0, k - 40), k + 60)}`);
  }
}
const wings = readFileSync(join(root, 'out/parity/wings'), 'utf8').trim().split('\n');
wings.forEach((line, i) => {
  const r = Ward.RULES[i], [ax, ay] = Ward.ANCHOR[i];
  const got = [r.cap, r.minS || 0, r.maxS || 0, r.needsLight ? 1 : 0, r.fixed ? 1 : 0, ax, ay].join(' ');
  if (got !== line) { bad++; console.log(`✗ wing ${Ward.WING[i]} · sol: ${line} · js: ${got}`); }
});
console.log(bad ? `${bad} mismatches` : `parity ok · ${count} fixtures · ${wings.length} wings`);
process.exit(bad ? 1 : 0);
