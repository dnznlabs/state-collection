import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertScriptsParse, scriptBodies } from '../app/parse-scripts.mjs';

const page = (...bodies) => bodies.map(b => `<p>x</p><script>${b}</script>`).join('\n');

test('scripts that parse alone and together pass', () => {
  const html = page('const a = 1;', 'const b = a;');

  assert.deepEqual(scriptBodies(html), ['const a = 1;', 'const b = a;']);
  assert.doesNotThrow(() => assertScriptsParse(html));
});
test('a script with a syntax error is refused, and named by its place', () => {
  const html = page('const a = 1;', 'const b = ;');

  assert.throws(() => assertScriptsParse(html, 'fixture'), /^Error: fixture: script 2 of 2 does not parse: SyntaxError/);
});
test('two scripts that each parse but declare the same name are refused', () => {
  const html = page('const gate = 1;', 'const gate = 2;');

  assert.throws(() => assertScriptsParse(html, 'fixture'), /the 2 scripts together does not parse: SyntaxError: Identifier 'gate' has already been declared/);
});
test('a document with no script is refused, not passed', () => {
  assert.throws(() => assertScriptsParse('<p>x</p>'), /nothing was checked/);
});
