/* The gallery headline: what W.census reads out of dump() and admitted(), and the line
   W.headline makes of it, which the page writes as it is. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import W from '../app/src/render.js';

const rec = 0x1234n << 72n | 1n; // any non-zero record
const none = Array(10).fill(0);

test('no wards: nothing minted, nothing burned, no wings', () => {
  assert.deepEqual(W.census([], none), { minted: 0, burned: [], wings: 0 });
});

test('a burned id is still counted as minted, and is named by its id', () => {
  const c = W.census([rec, 0n, rec], [2, 1, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.equal(c.minted, 3, 'the numerator is totalMinted, which a burn does not lower');
  assert.deepEqual(c.burned, [2]);
});

test('the wings figure comes from admitted(), so burning the only ward of a wing keeps the wing', () => {
  /* Ward 2 was the hair wing's only ward and is burned: the existing tokens span one wing, admitted() two. */
  const c = W.census([rec, 0n], [1, 0, 1, 0, 0, 0, 0, 0, 0, 0]);
  assert.equal(c.wings, 2);
});

test('every id burned: minted unchanged, all of them burned', () => {
  const c = W.census([0n, 0n], [2, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(c, { minted: 2, burned: [1, 2], wings: 1 });
});

test('records arrive as bigints from the decoder and as strings from anywhere else', () => {
  assert.deepEqual(W.census(['0', String(rec)], ['1', '0', '0', '0', '0', '0', '0', '0', '0', '0']).burned, [1]);
});

test('the headline always reads of 256, and carries the burn clause only when something burned', () => {
  assert.equal(W.headline(W.census([rec, rec], [2, 0, 0, 0, 0, 0, 0, 0, 0, 0])), '2 of 256 wards · 1 wings');
  assert.equal(W.headline(W.census([rec, 0n, rec], [1, 1, 1, 0, 0, 0, 0, 0, 0, 0])), '3 of 256 wards · 1 burned · 3 wings');
  assert.ok(!W.headline(W.census([], none)).includes('burned'), 'no burns, and the line says "0 burned"');
});
