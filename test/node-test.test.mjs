/* tools/node-test.sh, driven on four one-test files written to a temp directory: a pass, a skip, a
   todo whose body throws, and a failure. Run under LC_ALL=C as well, which is where a guard
   anchored on node's glyph stopped guarding. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const script = join(dirname(fileURLToPath(import.meta.url)), '..', 'tools/node-test.sh');
const HEAD = "import { test } from 'node:test';\n";
const CASES = {
  pass: `${HEAD}test('a', () => {});\n`,
  skip: `${HEAD}test('a', { skip: true }, () => {});\n`,
  /* The body throws on purpose: node runs it, discards the failure and exits 0, so a todo is a
     silent pass that can also be hiding a broken test. */
  todo: `${HEAD}test('a', { todo: true }, () => { throw new Error('boom'); });\n`,
  fail: `${HEAD}test('a', () => { throw new Error('boom'); });\n`,
};
function run(kind, env = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'node-test-'));
  try {
    const file = join(dir, `${kind}.test.mjs`);
    writeFileSync(file, CASES[kind]);
    /* NODE_TEST_CONTEXT is how node tells a child it runs under a test runner, and a child that
       sees it reports nothing on stdout. */
    const { NODE_TEST_CONTEXT, ...clean } = process.env;
    return spawnSync('bash', [script, file], { encoding: 'utf8', env: { ...clean, ...env } });
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

for (const locale of ['C.UTF-8', 'C']) {
  test(`a passing file exits 0 under LC_ALL=${locale}`, () => {
    const r = run('pass', { LC_ALL: locale });
    assert.equal(r.status, 0, r.stdout);
    assert.match(r.stdout, /pass 1/);
  });
  test(`a skipped test exits 1 and says so under LC_ALL=${locale}`, () => {
    const r = run('skip', { LC_ALL: locale });
    assert.equal(r.status, 1, r.stdout);
    assert.match(r.stdout, /make test: 1 test\(s\) skipped/);
  });
  test(`a todo test exits 1 and says so under LC_ALL=${locale}`, () => {
    const r = run('todo', { LC_ALL: locale });
    assert.equal(r.status, 1, r.stdout);
    assert.match(r.stdout, /make test: 1 test\(s\) marked todo/);
    /* node's own reading of the same run, for the reader who wonders what this gate is for. */
    assert.match(r.stdout, /todo 1/);
    assert.doesNotMatch(r.stdout, /fail 1/);
  });
  test(`a failing test keeps node's exit status under LC_ALL=${locale}`, () => {
    const r = run('fail', { LC_ALL: locale });
    assert.equal(r.status, 1, r.stdout);
    assert.match(r.stdout, /fail 1/);
    assert.doesNotMatch(r.stdout, /skipped\. A skip/);
    assert.doesNotMatch(r.stdout, /marked todo/);
  });
}
