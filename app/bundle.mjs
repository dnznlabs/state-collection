/* The pure steps of the build, importable: build.mjs runs at import, so nothing in it can be read
   by a test. Each step takes text and returns text. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

/** index.html with every `inline` marker replaced by its file. An inlined file is a module for
    node and a plain script for the page, so a trailing `export default` goes. */
export function inline(srcDir) {
  return readFileSync(join(srcDir, 'index.html'), 'utf8').replace(/\/\*@inline ([\w./-]+)@\*\//g, (_, f) =>
    readFileSync(join(srcDir, f), 'utf8').replace(/export default \w+;\s*$/, ''));
}
/** The DEV-fenced blocks removed: what a build without --dev ships. */
export const stripDev = html => html.replace(/\/\*DEV\*\/[\s\S]*?\/\*DEV\*\//g, '');
/** Every `__NAME__` resolved from `values`. `missing` lists the tokens that had no value. */
export function substitute(text, values) {
  const missing = new Set(), used = new Set();
  const out = text.replace(/__([A-Z][A-Z0-9_]*)__/g, (m, k) => {
    if (k in values) { used.add(k); return values[k]; }
    missing.add(k); return m;
  });
  return { out, missing: [...missing], used: [...used].sort() };
}
/** Conservative: block comments, HTML comments, whole-line comments, leading whitespace, blank
    lines. The HTML comment goes because the shipped sources hold none, and the first one anybody
    adds to layout.html would otherwise ship to every visitor. */
export const minify = text => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/<!--[\s\S]*?-->/g, '')
  .split('\n').map(l => l.replace(/^\s+/, '')).filter(l => l && !l.startsWith('//')).join('\n');
/** `{ gz, chunks, headroom }`: the gzip, the SSTORE2 chunks it needs at `maxChunk` bytes each, and
    the bytes left before one more chunk is needed. */
export function size(html, maxChunk) {
  const gz = gzipSync(Buffer.from(html), { level: 9 });
  const chunks = Math.max(1, Math.ceil(gz.length / maxChunk));
  return { gz, chunks, headroom: chunks * maxChunk - gz.length };
}
