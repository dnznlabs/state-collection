/* build.mjs run as a visitor of the command line would run it, in a copy of app/ and the log reader
   it imports under a temp directory with a broadcast log this file writes. Nothing here reads the
   project's own broadcast/, app/dist or devbox.lock, so the result is the same on a fresh clone and
   in CI. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, SHAPES, shapeOf } from '../app/values.mjs';
import { marked, MARKER } from '../app/version.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const COUNTER = '0x5fbdb2315678afecb367f032d93f642f64180aa3', COUNTER_SUM = '0x5FbDB2315678afecb367f032d93F642f64180aa3';
const APP = '0xe7f1725e7734ce288f8367e1bb143e90bb3f0512', APP_SUM = '0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512';
/* This project's page takes the contracts Deploy.s.sol creates, by these names. Counter stays where
   a test's subject is the reader itself: a name the page does not take, two scripts, CREATE2. */
const RENDERER = '0x9fe46736679d2d9a65f0992f2272de9f3c7fa6e0', RENDERER_SUM = '0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0', STATE = '0xcf7ed3acca5a467e9e704c703e8d87f634fb0fc9', STATE_SUM = '0xCf7Ed3AccA5a467e9e704C703E8D87F634fB0Fc9';
const deployed = () => [create('WardRenderer', RENDERER), create('State', STATE)];
const PROJECT = () => ({ 'Deploy.s.sol': deployed(), 'DeployApp.s.sol': [create('App', APP, ['0x00', 'v0.1'])] });
/** The project's logs with `t` added to Deploy.s.sol's, and `more` beside them. */
const withDeploy = (t, more = {}) => ({ ...PROJECT(), 'Deploy.s.sol': [...deployed(), ...t], ...more });
const create = (name, address, args) => ({ transactionType: 'CREATE', contractName: name, contractAddress: address, arguments: args || null });
/* The second EIP-1014 example tools/broadcast.test.mjs pins `create2` with: this deployer, a zero
   salt, the one byte of init code `00`. A test that reads it needs foundry's `cast` on PATH, because
   the reader recomputes the address with `cast keccak`; none needs a chain. */
const DEPLOYER = '0xdeadbeef00000000000000000000000000000000';
const SALTED = '0xb928f69bb1d91cd65274e3c79d8986362984fda3', SALTED_SUM = '0xB928f69Bb1D91Cd65274e3c79d8986362984fDA3';
/* Through a deterministic deployer, so its receipt names no address. */
const create2 = (name, address) => ({ transactionType: 'CREATE2', contractName: name, contractAddress: address, arguments: null,
  transaction: { to: DEPLOYER, input: '0x' + '00'.repeat(32) + '00' }, receipt: { contractAddress: null } });
/** A `create` whose receipt carries `receipt` as well: its block, or what it says instead. */
const received = (receipt, t) => ({ ...t, receipt: { ...t.receipt, ...receipt } });
const LOG = 'broadcast/Deploy.s.sol/31337/run-latest.json', APP_LOG = 'broadcast/DeployApp.s.sol/31337/run-latest.json';
const literal = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** The whole of stderr as one line, led by `build: <file>: ` and then `said`. */
const oneLine = (file, said) => new RegExp(`^build: ${literal(file)}: ${said}\\n$`);
/** The line the build prints for a token, whole. */
const printed = (stdout, k) => stdout.split('\n').filter(l => l.startsWith(`dapp: __${k}__ = `));
const blockLine = (k, v, log, name) => `dapp: __${k}__ = ${v}  (${log} (the block ${name} was created in))`;
/** Puts a token on the page. This project's page inlines no layout.html, so it goes on index.html. */
const take = (p, k) => appendFileSync(join(p.dir, 'app/src/index.html'), `\n<i>__${k}__</i>\n`);

/** A log as forge writes one and the reader trusts it: each transaction under its own hash, and a
    receipt for every one of them. A transaction's `receipt` is laid over its own receipt, for the
    test that needs one of them to say something else. */
function logOf(list) {
  const hashes = list.map((_, i) => '0x' + String(i + 1).padStart(64, '0'));
  return {
    transactions: list.map(({ receipt, ...t }, i) => ({ hash: hashes[i], ...t })),
    receipts: list.map((t, i) => ({ transactionHash: hashes[i], to: t.transaction?.to ?? null, contractAddress: t.contractAddress, status: '0x1', blockNumber: '0x' + (i + 1).toString(16), ...t.receipt })),
  };
}

/** A project in a temp directory: app/ and the log reader copied, the logs given, a lock naming
    `node`. A log given as a string is written as it stands; a list is written through `logOf`. */
function project({ chain = '31337', logs = PROJECT(), node = process.versions.node, record } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'build-'));
  cpSync(join(root, 'app'), join(dir, 'app'), { recursive: true, filter: s => !s.includes('/app/dist') });
  cpSync(join(root, 'tools/broadcast.mjs'), join(dir, 'tools/broadcast.mjs'));
  for (const [script, transactions] of Object.entries(logs)) {
    mkdirSync(join(dir, 'broadcast', script, chain), { recursive: true });
    writeFileSync(join(dir, 'broadcast', script, chain, 'run-latest.json'), typeof transactions === 'string' ? transactions : JSON.stringify(logOf(transactions)));
  }
  if (node) writeFileSync(join(dir, 'devbox.lock'), JSON.stringify({ packages: { 'nodejs@24': { version: node } } }));
  if (record) { mkdirSync(join(dir, 'deployments')); writeFileSync(join(dir, 'deployments', `${chain}.json`), JSON.stringify(record)); }
  /* RENOUNCED and COMMIT are the two tokens the build takes from no log; the Makefile passes both on
     every build, and so does this. */
  const buildIn = (env, ...args) => spawnSync(process.execPath, [join(dir, 'app/build.mjs'), '--chain', chain, '--set', 'RENOUNCED=__RENOUNCED__', '--set', 'COMMIT=9bc73b7', ...args], { encoding: 'utf8', env });
  return { dir, buildIn, build: (...args) => buildIn(process.env, ...args), dist: f => join(dir, 'app/dist', f), done: () => rmSync(dir, { recursive: true, force: true }) };
}
/** Asserts a refusal: exit 1, the sentence, and nothing written. */
function refused(p, r, re) {
  try {
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stderr, re);
    assert.ok(!existsSync(p.dist('index.html')) && !existsSync(p.dist('index.html.gz')), 'a refused build wrote an artifact');
  } finally { p.done(); }
}

test('a build prints every value it substituted, with its source, and writes both artifacts', () => {
  const p = project();
  try {
    const r = p.build();
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, new RegExp(`__STATE__ = ${STATE_SUM}  \\(broadcast/Deploy.s.sol/31337/run-latest.json\\)`));
    assert.match(r.stdout, /__VERSION__ = 0\.1alpha  \(broadcast\/DeployApp\.s\.sol\/31337\/run-latest\.json \(App's version argument v0\.1\)\)/);
    /* Two chunks (mk/20-dapp.mk says why), pinned exactly rather than loosened to `\d+ chunks`: a page that drops back to one
       chunk fails this row on purpose, and the fix is to put GZIP_BUDGET back to MAX_CHUNK. */
    assert.match(r.stdout, /raw \d+ bytes · gzip \d+ bytes · 2 chunks of 24000 · \d+ bytes to the next · chain 31337 · node [\d.]+ · zlib /);
    const html = readFileSync(p.dist('index.html'));
    assert.deepEqual(gunzipSync(readFileSync(p.dist('index.html.gz'))), html);
    assert.ok(html.includes(STATE_SUM) && !html.includes(STATE));
  } finally { p.done(); }
});

for (const [name, set, re] of [
  ['a quote in a --set value', "VERSION=0.1alpha'", /__VERSION__ is "0\.1alpha'" from --set, which is not/],
  ['markup in a --set value', 'VERSION=<img src=x>', /__VERSION__ is "<img src=x>" from --set/],
  ['a token with no declared shape', 'FOO=bar', /no shape declared for __FOO__/],
  ['a --set key outside the token grammar', 'foo=bar', /--set foo=bar is not NAME=value/],
  ['an address that is not its checksum', `COUNTER=${COUNTER}`, /__COUNTER__ is .* from --set, which is not an address/],
]) {
  test(`${name} is refused and nothing is written`, () => { const p = project(); refused(p, p.build('--set', set), re); });
}

/* A size gate that silently stops gating is worse than none: each of these used to exit 0 and
   write both artifacts, the two `--budget` ones with no budget in force at all. The second is what
   an empty make variable expands to. */
for (const [name, args, re] of [
  ['a --budget that is not a number', ['--budget', 'abc'], /--budget "abc" is not a positive integer\. Nothing was written/],
  ['a --budget with no value at all', ['--budget'], /--budget is given with no value; it takes a positive integer\. Nothing was written/],
  ['a --max-chunk that is not a number', ['--max-chunk', 'abc'], /--max-chunk "abc" is not a positive integer\. Nothing was written/],
  ['a --max-chunk of zero', ['--max-chunk', '0'], /--max-chunk "0" is not a positive integer\. Nothing was written/],
]) {
  test(`${name} is refused and nothing is written`, () => { const p = project(); refused(p, p.build(...args), re); });
}

test('an override of a logged value is printed', () => {
  const p = project();
  try {
    /* WardRenderer, because the page takes no block of it: moving State would drop __STATE_BLOCK__. */
    const r = p.build('--set', `WARDRENDERER=${APP_SUM}`);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stderr, new RegExp(`--set WARDRENDERER overrides the log's ${RENDERER_SUM} with ${APP_SUM}`));
  } finally { p.done(); }
});

test('one contract name created by two scripts is refused by both file names', () => {
  const p = project({ logs: { 'Deploy.s.sol': [create('Counter', COUNTER)], 'Zeta.s.sol': [create('Counter', APP)] } });
  refused(p, p.build('--set', 'VERSION=0.1'), /Counter is created by broadcast\/Deploy\.s\.sol\/31337\/run-latest\.json and broadcast\/Zeta\.s\.sol\/31337\/run-latest\.json/);
});

test('the flag the duplicate refusal recommends is the flag that resolves it', () => {
  const p = project({ logs: withDeploy([create('Counter', COUNTER)], { 'Zeta.s.sol': [create('Counter', APP)] }) });
  take(p, 'COUNTER');
  try {
    const r = p.build('--set', `COUNTER=${APP_SUM}`, '--set', 'VERSION=0.1');
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stderr, /Counter is created by broadcast\/Deploy\.s\.sol\/31337\/run-latest\.json and broadcast\/Zeta\.s\.sol\/31337\/run-latest\.json; --set COUNTER decides which address __COUNTER__ takes/);
    assert.match(r.stdout, new RegExp(`__COUNTER__ = ${APP_SUM}  \\(--set\\)`));
    assert.ok(readFileSync(p.dist('index.html'), 'utf8').includes(APP_SUM), 'the overridden address is not in the bundle');
  } finally { p.done(); }
});

test('a logged address that is not 20 hex bytes is refused by the reader, in its own words', () => {
  const p = project({ logs: { 'Deploy.s.sol': [create('Counter', '0x5fbd"><img>')] } });
  refused(p, p.build('--set', 'VERSION=0.1'), oneLine(LOG, literal(`broadcast: ${LOG} logs Counter at "0x5fbd\\"><img>", which is not an address of 20 hex bytes`)));
});

test('a CREATE2 creation fills its token with its address', () => {
  const p = project({ logs: withDeploy([create2('Counter', SALTED)]) });
  take(p, 'COUNTER');
  try {
    const r = p.build('--set', 'VERSION=0.1');
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(printed(r.stdout, 'COUNTER'), [`dapp: __COUNTER__ = ${SALTED_SUM}  (${LOG})`]);
    assert.ok(readFileSync(p.dist('index.html'), 'utf8').includes(SALTED_SUM), 'the CREATE2 address is not in the bundle');
  } finally { p.done(); }
});

test('a CREATE2 address its salt and init code do not compute stops the build', () => {
  const p = project({ logs: { 'Deploy.s.sol': [create2('Counter', COUNTER)] } });
  refused(p, p.build('--set', 'VERSION=0.1'), oneLine(LOG, literal(`broadcast: ${LOG} logs Counter at ${COUNTER}, but its own salt and init code through ${DEPLOYER} compute ${SALTED}`)));
});

test('a log whose receipt names another address stops the build', () => {
  const p = project({ logs: { 'Deploy.s.sol': [received({ contractAddress: APP }, create('Counter', COUNTER))] } });
  refused(p, p.build('--set', 'VERSION=0.1'), oneLine(LOG, literal(`broadcast: ${LOG} cannot be trusted: the receipt of Counter names ${APP} and the transaction ${COUNTER}`)));
});

/* Node's parse error quotes a short file back with its newlines in it, and neither it nor what
   reading `null` throws names a file. */
const whole = JSON.stringify(logOf([create('Counter', COUNTER)]));
for (const [name, text, said] of [
  ['a truncated log', whole.slice(0, Math.floor(whole.length / 2)), 'cannot be read: [^\\n]*JSON[^\\n]*'],
  ['a log that is not JSON over several lines', '{\n"a": nope\n}\n', 'cannot be read: [^\\n]*is not valid JSON'],
  ['a log that is JSON null', 'null', 'holds null, not a broadcast log'],
]) {
  test(`${name} stops the build in one line that names the file`, () => {
    const p = project({ logs: { 'Deploy.s.sol': text } });
    refused(p, p.build('--set', 'VERSION=0.1'), oneLine(LOG, said));
  });
}

test('a CREATE2 log with no cast on PATH stops the build in one line that names the file', () => {
  const p = project({ logs: { 'Deploy.s.sol': [create2('Counter', SALTED)] } });
  refused(p, p.buildIn({ ...process.env, PATH: join(p.dir, 'no-such-directory') }, '--set', 'VERSION=0.1'), oneLine(LOG, 'spawnSync cast ENOENT'));
});

/* The blocks here carry letters, so a build that converted one would print another string. */
const twoBlocks = () => withDeploy([received({ blockNumber: '0xa1' }, create('Counter', COUNTER))], {
  'DeployApp.s.sol': [received({ blockNumber: '0xb2' }, create('App', APP, ['0x00', 'v0.1']))],
});
/** The keys a build of this project's page writes to build.json: the eight tokens it takes. */
const TAKEN = ['APP', 'CHAIN_ID', 'COMMIT', 'RENOUNCED', 'STATE', 'STATE_BLOCK', 'VERSION', 'WARDRENDERER'];

test('each creation gives its block as the log spells it, printed with its source though the page takes none', () => {
  const p = project({ logs: twoBlocks() });
  try {
    const r = p.build();
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(printed(r.stdout, 'COUNTER_BLOCK'), [blockLine('COUNTER_BLOCK', '0xa1', LOG, 'Counter')]);
    assert.deepEqual(printed(r.stdout, 'APP_BLOCK'), [blockLine('APP_BLOCK', '0xb2', APP_LOG, 'App')]);
    assert.deepEqual(printed(r.stdout, 'COUNTER'), [], 'a value the page does not take, and that is no block, was printed');
    assert.deepEqual(Object.keys(JSON.parse(readFileSync(p.dist('build.json'), 'utf8')).values), TAKEN);
    take(p, 'COUNTER_BLOCK');
    const taken = p.build();
    assert.equal(taken.status, 0, taken.stderr);
    assert.deepEqual(printed(taken.stdout, 'COUNTER_BLOCK'), [blockLine('COUNTER_BLOCK', '0xa1', LOG, 'Counter')]);
    assert.ok(readFileSync(p.dist('index.html'), 'utf8').includes('<i>0xa1</i>'), 'the block is not in the bundle');
    assert.equal(JSON.parse(readFileSync(p.dist('build.json'), 'utf8')).values.COUNTER_BLOCK, '0xa1');
  } finally { p.done(); }
});

test('a padded block quantity stops the build with the message of its shape', () => {
  const p = project({ logs: { 'Deploy.s.sol': [received({ blockNumber: '0x05' }, create('Counter', COUNTER))] } });
  refused(p, p.build('--set', 'VERSION=0.1'), new RegExp(`__COUNTER_BLOCK__ is "0x05" from ${literal(`${LOG} (the block Counter was created in)`)}, which is not a block as a minimal lowercase hex quantity`));
});

test('a creation with no block gives no block value and no error', () => {
  const logs = { ...twoBlocks(), 'Deploy.s.sol': [...deployed(), received({ blockNumber: null }, create('Counter', COUNTER))] };
  const p = project({ logs });
  try {
    const r = p.build();
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(printed(r.stdout, 'COUNTER_BLOCK'), []);
    assert.deepEqual(printed(r.stdout, 'APP_BLOCK'), [blockLine('APP_BLOCK', '0xb2', APP_LOG, 'App')]);
  } finally { p.done(); }
});

/* `--set` names the first log's address here as well as the second's: at the first, nothing but the
   second creation says the block is in doubt. */
test('a name two scripts create gets no block from either log, whichever address --set names', () => {
  const logs = { ...twoBlocks(), 'Zeta.s.sol': [received({ blockNumber: '0xc3' }, create('Counter', APP))] };
  for (const address of [COUNTER_SUM, APP_SUM]) {
    const p = project({ logs });
    try {
      const r = p.build('--set', `COUNTER=${address}`);
      assert.equal(r.status, 0, r.stderr);
      assert.deepEqual(printed(r.stdout, 'COUNTER_BLOCK'), [], `--set COUNTER=${address}`);
      assert.equal(printed(r.stdout, 'APP_BLOCK').length, 1);
      rmSync(join(p.dir, 'app/dist'), { recursive: true });
      take(p, 'COUNTER_BLOCK');
      const without = p.build('--set', `COUNTER=${address}`);
      assert.equal(without.status, 1, without.stdout);
      assert.match(without.stderr, /nothing to substitute for __COUNTER_BLOCK__ on chain 31337/);
      assert.ok(!existsSync(p.dist('index.html')));
      const given = p.build('--set', `COUNTER=${address}`, '--set', 'COUNTER_BLOCK=0xd4');
      assert.equal(given.status, 0, given.stderr);
      assert.deepEqual(printed(given.stdout, 'COUNTER_BLOCK'), ['dapp: __COUNTER_BLOCK__ = 0xd4  (--set)']);
      assert.ok(readFileSync(p.dist('index.html'), 'utf8').includes('<i>0xd4</i>'));
    } finally { p.done(); }
  }
});

test('a --set that moves a name off its logged address drops that block, and one naming that address keeps it', () => {
  const p = project({ logs: twoBlocks() });
  try {
    const kept = p.build('--set', `COUNTER=${COUNTER_SUM}`);
    assert.equal(kept.status, 0, kept.stderr);
    assert.deepEqual(printed(kept.stdout, 'COUNTER_BLOCK'), [blockLine('COUNTER_BLOCK', '0xa1', LOG, 'Counter')]);
    const moved = p.build('--set', `COUNTER=${APP_SUM}`);
    assert.equal(moved.status, 0, moved.stderr);
    assert.deepEqual(printed(moved.stdout, 'COUNTER_BLOCK'), []);
    assert.equal(printed(moved.stdout, 'APP_BLOCK').length, 1);
    /* A --set block the page does not take is neither on the page nor from a log. */
    const unused = p.build('--set', 'COUNTER_BLOCK=0xd4');
    assert.equal(unused.status, 0, unused.stderr);
    assert.match(unused.stderr, /--set COUNTER_BLOCK overrides the log's 0xa1 with 0xd4/);
    assert.deepEqual(printed(unused.stdout, 'COUNTER_BLOCK'), []);
    take(p, 'COUNTER_BLOCK');
    const given = p.build('--set', `COUNTER=${APP_SUM}`, '--set', 'COUNTER_BLOCK=0xd4');
    assert.equal(given.status, 0, given.stderr);
    assert.deepEqual(printed(given.stdout, 'COUNTER_BLOCK'), ['dapp: __COUNTER_BLOCK__ = 0xd4  (--set)']);
    const misshapen = p.build('--set', `COUNTER=${APP_SUM}`, '--set', 'COUNTER_BLOCK=212');
    assert.equal(misshapen.status, 1, misshapen.stdout);
    assert.match(misshapen.stderr, /__COUNTER_BLOCK__ is "212" from --set, which is not a block/);
  } finally { p.done(); }
});

test('with no App in the log and no --set there is no version, and the build says which token', () => {
  const p = project({ logs: { 'Deploy.s.sol': deployed() } });
  refused(p, p.build('--set', `APP=${APP_SUM}`), /nothing to substitute for __VERSION__ on chain 31337/);
});

test("an App version argument nobody recognises stops the build", () => {
  const p = project({ logs: { 'Deploy.s.sol': [create('Counter', COUNTER)], 'DeployApp.s.sol': [create('App', APP, ['0x00', 'release-candidate'])] } });
  refused(p, p.build(), new RegExp(`^build: ${literal(APP_LOG)}: App's version argument is "release-candidate", which is not v<major>\\.<minor>`));
});

test('the budget refuses one byte over and passes at the figure itself', () => {
  const p = project();
  try {
    const gz = Number(/gzip (\d+) bytes/.exec(p.build().stdout)[1]);
    rmSync(join(p.dir, 'app/dist'), { recursive: true });
    const over = p.build('--budget', String(gz - 1));
    assert.equal(over.status, 1);
    assert.match(over.stderr, new RegExp(`the gzip is 1 bytes over the ${gz - 1}-byte budget; nothing was written`));
    assert.ok(!existsSync(p.dist('index.html')));
    assert.equal(p.build('--budget', String(gz)).status, 0);
  } finally { p.done(); }
});

test('a build that ships refuses a node that is not the pinned one; a dev build does not', () => {
  const p = project({ node: '0.0.1' });
  try {
    assert.equal(p.build('--dev').status, 0);
    rmSync(join(p.dir, 'app/dist'), { recursive: true });
  } catch (e) { p.done(); throw e; }
  refused(p, p.build(), /is not the pinned 0\.0\.1; run this through 'devbox run --'/);
});

test('off a dev chain the build needs the log and the deployment record, and agrees with it', () => {
  const rec = (app = APP_SUM) => ({ chainId: 11155111, contracts: { WardRenderer: { address: RENDERER_SUM }, State: { address: STATE_SUM }, App: { address: app } } });
  let p = project({ chain: '11155111', logs: {} });
  refused(p, p.build(), /the tracked deploy log for chain 11155111 is absent/);
  p = project({ chain: '11155111' });
  refused(p, p.build(), /deployments\/11155111\.json is absent/);
  p = project({ chain: '11155111', record: { contracts: { WardRenderer: { address: RENDERER_SUM }, State: { address: STATE_SUM } } } });
  refused(p, p.build(), /deployments\/11155111\.json has no record of __APP__/);
  p = project({ chain: '11155111', record: rec('0x' + '00'.repeat(19) + '01') });
  refused(p, p.build(), /__APP__ is .* and deployments\/11155111\.json records App at 0x0{39}1/);
  p = project({ chain: '11155111', record: rec() });
  refused(p, p.build('--set', `STATE=${APP_SUM}`), /__STATE__ is .* from --set, and deployments\/11155111\.json records State/);
  p = project({ chain: '11155111', record: rec() });
  try { assert.equal(p.build().status, 0); } finally { p.done(); }
});

test('every shape refuses a quote, a backslash, markup and a newline', () => {
  for (const [k, shape] of [...Object.entries(SHAPES), ['X_BLOCK', shapeOf('X_BLOCK')]]) {
    for (const bad of ["'", '\\', '<', '&', '\n', '"']) {
      assert.ok(!shape.re.test('1' + bad) && !shape.re.test(bad + '1') && !shape.re.test('0x1' + bad), `${k} admits ${JSON.stringify(bad)}`);
    }
  }
});

test('a dev-only value is refused on any other chain, and passes on the dev chain', () => {
  const devOnly = { COUNTER: COUNTER_SUM };
  assert.doesNotThrow(() => check({ CHAIN_ID: '31337', COUNTER: COUNTER_SUM }, {}, devOnly));
  assert.throws(() => check({ CHAIN_ID: '11155111', COUNTER: COUNTER_SUM }, {}, devOnly), /__COUNTER__ is still its dev-chain value .* on chain 11155111/);
  assert.doesNotThrow(() => check({ CHAIN_ID: '11155111', COUNTER: APP_SUM }, {}, devOnly));
});

test('the page version is the argument less one v, plus the marker', () => {
  assert.equal(MARKER, 'alpha');
  assert.equal(marked('v0.1'), '0.1alpha');
  assert.equal(marked('1.12'), '1.12alpha');
  assert.equal(marked(''), null);
  assert.equal(marked(undefined), null);
  assert.throws(() => marked('v0.1alpha'), /not v<major>\.<minor>/);
  assert.match(marked('v0.1'), SHAPES.VERSION.re);
});

/* Through the build and not the guard alone: a build that stopped calling it would still pass the
   guard's own tests. */
test('two scripts that declare the same name are refused and nothing is written', () => {
  const p = project();
  appendFileSync(join(p.dir, 'app/src/index.html'), '\n<script>const twice = 1;</script>\n<script>const twice = 2;</script>\n');
  refused(p, p.build(), /scripts together does not parse: SyntaxError: Identifier 'twice' has already been declared/);
});
