/* The codec against cast. Every expected byte string here comes from test/fixtures/abi/, which
   tools/abi-vectors.sh writes with `cast calldata`, `cast abi-encode` and `cast sig`, so these are
   assertions against an oracle and not against Eth itself. Fixtures are never hand-edited. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Eth from '../app/src/eth.js';

const dir = join(dirname(fileURLToPath(import.meta.url)), 'fixtures/abi');
/* A fixture that is missing or empty would make every comparison below pass on nothing. */
function fixture(name) {
  const hex = readFileSync(join(dir, `${name}.hex`), 'utf8').trim();
  assert.match(hex, /^0x[0-9a-f]+$/, `${name}.hex is not lowercase hex: regenerate it`);
  return hex;
}
const A1 = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const A2 = '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC';
const CHUNK = '0x00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff0011';
const word = n => BigInt(n).toString(16).padStart(64, '0');

test('calldata for every shape is byte-equal to cast', () => {
  assert.equal(Eth.enc('increment()', []), fixture('increment.calldata'));
  assert.equal(Eth.enc('setChunks(address[],bool)', [[A1, A2], true]), fixture('setChunks.calldata'));
  assert.equal(Eth.enc('addChunk(bytes)', [CHUNK]), fixture('addChunk.calldata'));
  assert.equal(Eth.enc('setVersion(string)', ['v0.2']), fixture('setVersion.calldata'));
  assert.equal(Eth.enc('request(string[],(string,string)[])', [['a', 'index.html'], [['k', 'v']]]), fixture('request.calldata'));
});

test('returns decode to their fields', () => {
  assert.deepEqual(Eth.dec(['uint256'], fixture('number.return')), [7n]);
  assert.deepEqual(Eth.dec(['uint16', 'string', '(string,string)[]'], fixture('request.return')),
    [200n, '<p>hi</p>', [['Content-Type', 'text/html']]]);
  assert.deepEqual(Eth.dec(['int256', 'bytes32', 'address'], fixture('neg.return')), [-2n, '0x' + '11'.repeat(32), A1]);
});

test('calldata decodes through its selector, and another call is null', () => {
  assert.deepEqual(Eth.decCall('setChunks(address[],bool)', fixture('setChunks.calldata')), [[A1, A2], true]);
  assert.equal(Eth.decCall('setVersion(string)', fixture('setChunks.calldata')), null);
});

test('every selector cast recorded matches Eth.sel', () => {
  const lines = readFileSync(join(dir, 'selectors.txt'), 'utf8').trim().split('\n');
  assert.ok(lines.length >= 9, `selectors.txt has ${lines.length} lines: regenerate it`);
  for (const line of lines) {
    const i = line.lastIndexOf(' ');
    assert.equal('0x' + Eth.sel(line.slice(0, i)), line.slice(i + 1), line.slice(0, i));
  }
});

test('enc throws on an argument count mismatch rather than padding', () => {
  assert.throws(() => Eth.enc('setVersion(string)', []), /takes 1 arguments, got 0/);
  assert.throws(() => Eth.enc('request(string[],(string,string)[])', [['a'], [['k']]]), /takes 2 members, got 1/);
});

test('every fixture the script writes is covered by a case above', () => {
  assert.deepEqual(readdirSync(dir).filter(f => f.endsWith('.hex')).sort(), [
    'addChunk.calldata.hex', 'increment.calldata.hex', 'neg.return.hex', 'number.return.hex',
    'request.calldata.hex', 'request.return.hex', 'setChunks.calldata.hex', 'setVersion.calldata.hex',
  ]);
});

test('a dynamic array length larger than the data is refused, not allocated', () => {
  assert.throws(() => Eth.dec(['uint256[]'], '0x' + word(32) + word(100000)), /exceeds the data/);
});

test('a dynamic array whose length matches its body still decodes', () => {
  assert.deepEqual(Eth.dec(['uint256[]'], '0x' + word(32) + word(2) + word(0x11) + word(0x22))[0], [0x11n, 0x22n]);
});

test('a return shorter than its types need is a failure, not a zero', () => {
  assert.throws(() => Eth.dec(['uint8'], '0x'), /return of 0 bytes is shorter than the 32/);
  assert.throws(() => Eth.dec(['uint256', 'address'], '0x' + word(1)), /return of 32 bytes is shorter than the 64/);
  assert.deepEqual(Eth.dec(['uint8'], '0x' + word(18)), [18n]);
});

test('one invalid UTF-8 byte in a string decodes to U+FFFD and does not throw', () => {
  const hex = '0x' + word(32) + word(3) + '61ff62'.padEnd(64, '0');
  assert.equal(Eth.dec(['string'], hex)[0], 'a\uFFFDb');
});
