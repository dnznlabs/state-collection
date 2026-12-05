import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { create2, creations, deployed, joinFault } from './broadcast.mjs';

const PROXY = '0x4e59b44847b379578588920ca78fbf26c0b4956c';
const h = n => '0x' + String(n).padStart(64, '0');
const SALT = '00'.repeat(32), INIT = '6000';

/* One CREATE, one CREATE2 through the keyless deployer, one plain call. The CREATE2 address is
   computed, never typed: the vector below is what pins `create2` itself. */
function log() {
  const salted = create2(PROXY, SALT, INIT);
  return {
    transactions: [
      { hash: h(1), transactionType: 'CREATE', contractName: 'Counter', contractAddress: '0x5fbdb2315678afecb367f032d93f642f64180aa3', transaction: { to: null, input: '0x' + INIT } },
      { hash: h(2), transactionType: 'CREATE2', contractName: 'Salted', contractAddress: salted, transaction: { to: PROXY, input: '0x' + SALT + INIT } },
      { hash: h(3), transactionType: 'CALL', contractName: 'Counter', contractAddress: '0x5fbdb2315678afecb367f032d93f642f64180aa3', transaction: { to: '0x5fbdb2315678afecb367f032d93f642f64180aa3', input: '0xd09de08a' } },
    ],
    receipts: [
      { transactionHash: h(3), to: '0x5fbdb2315678afecb367f032d93f642f64180aa3', contractAddress: null, status: '0x1', blockNumber: '0x3' },
      { transactionHash: h(1), to: null, contractAddress: '0x5fbdb2315678afecb367f032d93f642f64180aa3', status: '0x1', blockNumber: '0x1' },
      { transactionHash: h(2), to: PROXY, contractAddress: null, status: '0x1', blockNumber: '0x2' },
    ],
  };
}

test('create2 matches the two EIP-1014 examples that fit on a line', () => {
  assert.equal(create2('0x' + '00'.repeat(20), '00'.repeat(32), '00'), '0x4d1a2e2bb4f88f0250f26ffff098b0b30b26bf38');
  assert.equal(create2('0xdeadbeef00000000000000000000000000000000', '00'.repeat(32), '00'), '0xb928f69bb1d91cd65274e3c79d8986362984fda3');
});

test('a CREATE and a CREATE2 are both read, each with its own block', () => {
  const made = creations(log(), 'log');
  assert.deepEqual(made.map(c => [c.name, c.type, c.block]), [['Counter', 'CREATE', '0x1'], ['Salted', 'CREATE2', '0x2']]);
  assert.equal(made[1].address, create2(PROXY, SALT, INIT));
});

test('a log that created nothing reads as empty, whatever its receipts', () => {
  const l = log();
  l.transactions = [l.transactions[2]];
  l.receipts = [];
  assert.deepEqual(creations(l, 'log'), []);
});

test('two transactions under one hash are refused', () => {
  const l = log();
  l.transactions[2].hash = h(1);
  l.receipts[0].transactionHash = h(1);
  assert.match(joinFault(l), /two transactions share hash/);
  assert.throws(() => creations(l, 'log'), /log cannot be trusted: two transactions share hash/);
});

test('a missing receipt is refused', () => {
  const l = log();
  l.receipts.pop();
  assert.throws(() => creations(l, 'log'), /2 receipts for 3 transactions/);
});

test('a receipt filed under another transaction is refused', () => {
  const l = log();
  l.receipts[0].transactionHash = h(2);
  assert.throws(() => creations(l, 'log'), /has no receipt/);
});

/* `joinFault` has no "two receipts share hash" clause, because with the counts equal and the
   transaction hashes distinct a repeated receipt hash always leaves some transaction without one.
   This pins which refusal arrives instead — the one naming the transaction the duplicate
   displaced — so dropping the orphan check does not leave the case silently unread. */
test('two receipts under one hash are refused, as the transaction that lost its receipt', () => {
  const l = log();
  l.receipts[2].transactionHash = h(1);
  assert.equal(l.receipts.filter(r => r.transactionHash === h(1)).length, 2);
  assert.equal(joinFault(l), `transaction ${h(2)} has no receipt`);
  assert.throws(() => creations(l, 'log'), /log cannot be trusted: transaction 0x0+2 has no receipt/);
});

/* The misfiling forge writes when it sends without waiting: every hash present and distinct, two of
   them under each other's transaction. */
const swap = (l, a, b) => { [l.transactions[a].hash, l.transactions[b].hash] = [l.transactions[b].hash, l.transactions[a].hash]; };

test('a CREATE that traded hashes with a call is refused', () => {
  const l = log();
  swap(l, 0, 2);
  assert.equal(joinFault(l), `transaction ${h(3)} was sent to no address and its receipt to 0x5fbdb2315678afecb367f032d93f642f64180aa3`);
});

test('a CREATE2 that traded hashes with a call is refused', () => {
  const l = log();
  swap(l, 1, 2);
  assert.match(joinFault(l), /was sent to 0x4e59b44847b379578588920ca78fbf26c0b4956c and its receipt to 0x5fbd/);
});

test('a CREATE whose receipt names no address is refused', () => {
  const l = log();
  l.receipts[1].contractAddress = null;
  assert.match(joinFault(l), /the receipt of Counter names null/);
});

test('a creation whose receipt names another address is refused', () => {
  const l = log();
  l.receipts[1].contractAddress = '0xe7f1725e7734ce288f8367e1bb143e90bb3f0512';
  assert.throws(() => creations(l, 'log'), /the receipt of Counter names/);
});

test('a creation whose receipt is not status 0x1 is refused', () => {
  const l = log();
  l.receipts[2].status = '0x0';
  assert.throws(() => creations(l, 'log'), /the receipt of Salted has status 0x0/);
});

test('a CREATE2 address its own salt and init code do not compute is refused', () => {
  const l = log();
  l.transactions[1].contractAddress = '0x5fbdb2315678afecb367f032d93f642f64180aa3';
  assert.throws(() => creations(l, 'log'), /its own salt and init code through .* compute/);
});

test('an address that is not 20 hex bytes is refused', () => {
  const l = log();
  l.transactions[0].contractAddress = '0x5fbd';
  l.receipts[1].contractAddress = '0x5fbd';
  assert.throws(() => creations(l, 'log'), /not an address of 20 hex bytes/);
});

// A substitute `keccak` is the one input to create2 that is code rather than data: it may spell its
// return with or without `0x` and in either case, and anything that is not a 32-byte digest is
// refused rather than folded into an address. Both calls in create2 are positional.
const STUB_ADDR = '0xabababababababababababababababababababab';

// This one is the baseline, not a guard test: a bare-hex return behaves the same with the length
// check and without it, so it holds the happy path rather than discriminating on the refusal.
test('baseline: a keccak that returns bare hex gives the address its digest ends in', () => {
  assert.equal(create2(PROXY, SALT, INIT, () => 'ab'.repeat(32)), STUB_ADDR);
});

test('the same digest spelled with 0x and in upper case gives the same address', () => {
  assert.equal(create2(PROXY, SALT, INIT, () => '0X' + 'AB'.repeat(32)), STUB_ADDR);
});

test('a keccak return too short to be a digest is refused', () => {
  assert.throws(
    () => create2(PROXY, SALT, INIT, () => 'abcd'),
    /^Error: broadcast: the keccak function cannot be trusted: it returned "abcd", 4 characters, not a 32-byte digest$/,
  );
});

test('an empty keccak return is refused', () => {
  assert.throws(
    () => create2(PROXY, SALT, INIT, () => ''),
    /^Error: broadcast: the keccak function cannot be trusted: it returned "", 0 characters, not a 32-byte digest$/,
  );
});

test('a keccak return of the right length that is not hex is refused', () => {
  assert.throws(
    () => create2(PROXY, SALT, INIT, () => 'z'.repeat(64)),
    /^Error: broadcast: the keccak function cannot be trusted: it returned "z{20}…", 64 characters, not a 32-byte digest$/,
  );
});

/* A deploy killed mid-write is the likeliest unreadable log there is, and node's own parse error
   names neither the file nor this tool. Both halves are measured in one test: the truncated file
   is refused by name, and the whole file in the same directory reads, so the refusal belongs to
   the truncation and not to the fixture. */
test('a log truncated mid-write is refused by name, as the other faults are', () => {
  const dir = mkdtempSync(join(tmpdir(), 'broadcast-truncated-'));
  try {
    mkdirSync(join(dir, 'Deploy.s.sol', '31337'), { recursive: true });
    const file = join(dir, 'Deploy.s.sol', '31337', 'run-latest.json');
    const whole = JSON.stringify(log());
    writeFileSync(file, whole.slice(0, Math.floor(whole.length / 2)));
    assert.throws(() => deployed('31337', dir), e =>
      e.message.startsWith(`broadcast: ${file} cannot be read: `) && /JSON/.test(e.message));
    writeFileSync(file, whole);
    assert.deepEqual(deployed('31337', dir).map(c => c.name), ['Counter', 'Salted']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
