/* tools/etherscan-check.mjs against an Etherscan this file plays, in a directory holding a build of one
   contract. The first case is the positive control: the same answer, undisturbed, passes. */
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const TOOL = join(import.meta.dirname, '../tools/etherscan-check.mjs');
const ADDR = '0x5FbDB2315678afecb367f032d93F642f64180aa3', KEY = 'k3y-for-the-test';
const FILES = { 'src/Thing.sol': 'contract Thing {}\n', 'lib/dep/Dep.sol': 'library Dep {}\n' };
const metadata = {
  compiler: { version: '0.8.26+commit.8a97fa7a' },
  settings: { compilationTarget: { 'src/Thing.sol': 'Thing' }, optimizer: { enabled: true, runs: 1000 }, evmVersion: 'cancun', viaIR: true },
  sources: Object.fromEntries(Object.keys(FILES).map(f => [f, {}])),
};

let dir, server, url, shown, input, refusals, asked;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'etherscan-check-'));
  for (const d of ['src', 'lib/dep', 'out/Thing.sol']) mkdirSync(join(dir, d), { recursive: true });
  for (const [f, text] of Object.entries(FILES)) writeFileSync(join(dir, f), text);
  writeFileSync(join(dir, 'out/Thing.sol/Thing.json'), JSON.stringify({ metadata }));
  server = createServer((req, res) => {
    asked.push(new URL(req.url, 'http://x').searchParams);
    const limited = refusals.shift();
    res.end(JSON.stringify(limited
      ? { status: '0', message: 'NOTOK', result: limited }
      : { status: '1', message: 'OK', result: [{ SourceCode: input && `{${JSON.stringify(input)}}`, ...shown }] }));
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  url = `http://127.0.0.1:${server.address().port}/`;
});
after(() => { server.close(); rmSync(dir, { recursive: true, force: true }); });
beforeEach(() => {
  refusals = []; asked = [];
  input = { sources: Object.fromEntries(Object.entries(FILES).map(([f, content]) => [f, { content }])), settings: { viaIR: true } };
  shown = { ContractName: 'Thing', ContractFileName: 'src/Thing.sol', CompilerVersion: 'v0.8.26+commit.8a97fa7a', OptimizationUsed: '1', Runs: '1000', EVMVersion: 'cancun', ConstructorArguments: '' };
});

const run = (args = ['--chain', '11155111', `Thing=${ADDR}`], env = { ETHERSCAN_API_KEY: KEY }) => new Promise(done => {
  execFile(process.execPath, [TOOL, ...args], { cwd: dir, env: { PATH: process.env.PATH, ETHERSCAN_API: url, ...env } },
    (e, stdout, stderr) => done({ code: e ? e.code : 0, stdout, stderr }));
});
const refuses = async re => {
  const r = await run();
  assert.equal(r.code, 1, r.stdout + r.stderr);
  assert.match(r.stderr, re);
  assert.doesNotMatch(r.stdout, /show this tree's source/);
};

test('the same files under the same settings pass, read at the address and chain given', async () => {
  const r = await run();
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /Thing .* 2 files, each this tree's/);
  assert.match(r.stdout, /1 address\(es\) on chain 11155111 show this tree's source/);
  assert.deepEqual([asked[0].get('address'), asked[0].get('chainid')], [ADDR, '11155111']);
});

test('an address with no source is refused', async () => { input = ''; await refuses(/it is not verified/); });
test('one changed byte in one file is refused, by name', async () => {
  input.sources['lib/dep/Dep.sol'].content += ' ';
  await refuses(/lib\/dep\/Dep\.sol is not the file in this tree/);
});
test('a file missing there is refused', async () => { delete input.sources['lib/dep/Dep.sol']; await refuses(/Dep\.sol is not there/); });
test('a file this build does not have is refused', async () => {
  input.sources['src/More.sol'] = { content: '' };
  await refuses(/src\/More\.sol is there and not in this build/);
});
for (const [what, field, value, re] of [
  ['another contract', 'ContractName', 'Other', /the contract is src\/Thing\.sol:Other there/],
  ['another compiler', 'CompilerVersion', 'v0.8.25+commit.b61c2a91', /the compiler is v0\.8\.25/],
  ['no optimizer', 'OptimizationUsed', '0', /the optimizer is false, 1000 runs there/],
  ['other optimizer runs', 'Runs', '200', /the optimizer is true, 200 runs there/],
  ['another EVM version', 'EVMVersion', 'paris', /the EVM version is paris there/],
]) test(`${what} is refused`, async () => { shown[field] = value; await refuses(re); });
test('another pipeline is refused', async () => { input.settings.viaIR = false; await refuses(/viaIR is false there and true here/); });
test('a flattened source is refused, not guessed at', async () => { shown.SourceCode = 'contract Thing {}'; await refuses(/not a standard JSON input/); });

test('a rate limit is waited out', async () => {
  refusals = ['Max calls per sec rate limit reached (3/sec)'];
  assert.equal((await run()).code, 0);
  assert.equal(asked.length, 2);
});
test('any other refusal is a failure, and the key is not printed', async () => {
  refusals = [`Invalid API Key ${KEY}`];
  await refuses(/Etherscan did not answer: Invalid API Key <key>/);
  assert.equal(asked.length, 1);
});
test('no key, no chain and no contract each stop before a request', async () => {
  for (const [args, env, re] of [
    [undefined, {}, /ETHERSCAN_API_KEY is not set/],
    [[`Thing=${ADDR}`], undefined, /need --chain/],
    [['--chain', '1'], undefined, /name at least one contract/],
    [['--chain', '1', 'Thing='], undefined, /is not Name=0x/],
  ]) {
    const r = await run(args, env);
    assert.equal(r.code, 1);
    assert.match(r.stderr, re);
  }
  assert.equal(asked.length, 0);
});
