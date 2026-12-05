#!/usr/bin/env node
/* A forge broadcast log, read for the contracts it created.

   node tools/broadcast.mjs [--chain 31337] [--dir broadcast]

   Prints "Name address" for every contract any deploy script created on that chain, and exits 1
   with one line naming the fault when a log cannot be trusted. The make targets read addresses
   through `creations`, so a creation type one of them does not know cannot go missing in another.
   A fragment with its own reader — the page build and the chain-doc tool each still filter on
   `CREATE` alone — imports `creations` from here when it moves.

   `run-latest.json` carries `transactions` and `receipts` as two lists joined only by hash, and
   forge has filed a hash under the wrong transaction object. So nothing is read off a receipt
   unless the join holds: equal counts, the transaction hashes distinct, a receipt for every one of
   them — which leaves the receipt hashes distinct as a consequence rather than a fourth check —
   every receipt sent where its transaction was, and each creation's receipt agreeing with it.

   Three differences from the reader this was ported from, each on purpose. It refuses any log that
   does not hold exactly one creation; this one checks every creation instead, because a project
   is told to put all of its contracts in `Deploy.s.sol`. The deployer of a `CREATE2` is read from
   the transaction rather than pinned to a constant. And that reader's `additionalContracts` reading is
   its own product's and is not carried here.

   What that leaves: a `CREATE2` receipt carries no `contractAddress`, so two of them through one
   deployer can trade receipts unseen, and each then reports the other's `block`. Their addresses
   are not trusted at all but recomputed from the transaction's own salt and init code. Two calls to
   one contract can trade receipts too, which no reading here uses. `--slow` is what keeps forge from
   writing either. Neither can arise in a project where no one broadcast sends two `CREATE2`s through one
   deployer or two calls to one contract, so read the deploy scripts for those before budgeting for this. */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

/** A `CREATE` or a `CREATE2`. A salted `new` inside a broadcast is routed through the keyless
   deployer and logged `CREATE2`; a `CREATE`-only filter resolves nothing for it. */
export const isCreate = t => t.transactionType === 'CREATE' || t.transactionType === 'CREATE2';

const hex = v => String(v).replace(/^0x/i, '').toLowerCase();
const isAddr = v => /^0x[0-9a-fA-F]{40}$/.test(v);

/** keccak-256 of hex bytes, as bare hex. Through `cast` on stdin: this fragment ships no hash of
   its own, and init code is too long for an argument. A caller that has one passes it instead. */
export const castKeccak = h =>
  hex(execFileSync('cast', ['keccak'], { input: '0x' + hex(h), encoding: 'utf8' }).trim());

/** keccak-256 of `preimage` through `keccak`, as 64 bare hex digits. A substitute may return
   either spelling and any case; anything that is not a 32-byte digest is refused here rather than
   folded into an address, because both uses below are positional and a wrong length moves them. */
const digest = (keccak, preimage) => {
  const out = hex(keccak(preimage));
  if (/^[0-9a-f]{64}$/.test(out)) return out;
  const seen = out.length > 20 ? out.slice(0, 20) + '…' : out;
  throw new Error(`broadcast: the keccak function cannot be trusted: it returned ${JSON.stringify(seen)}, ${out.length} characters, not a 32-byte digest`);
};

/** The CREATE2 address of `initCode` placed by `deployer` under `salt`, lowercase:
   keccak(0xff ‖ deployer ‖ salt ‖ keccak(initCode)), low 20 bytes. */
export function create2(deployer, salt, initCode, keccak = castKeccak) {
  const inner = digest(keccak, hex(initCode));
  return '0x' + digest(keccak, 'ff' + hex(deployer) + hex(salt) + inner).slice(24);
}

/** The one test of the join `log` fails, as a clause, or `null` where it fails none. */
export function joinFault(log) {
  const txs = log.transactions || [], receipts = log.receipts || [];
  if (receipts.length !== txs.length) return `it has ${receipts.length} receipts for ${txs.length} transactions`;
  const repeated = list => list.find((h, i) => list.indexOf(h) !== i);
  const txHashes = txs.map(t => t.hash);
  if (new Set(txHashes).size !== txHashes.length) return `two transactions share hash ${repeated(txHashes)}`;
  const receiptHashes = receipts.map(r => r.transactionHash);
  const byReceipt = new Set(receiptHashes);
  const orphan = txs.find(t => !byReceipt.has(t.hash));
  if (orphan) return `transaction ${orphan.hash} has no receipt`;
  /* There is deliberately no "two receipts share hash" clause: the three checks above leave it
     unreachable. The counts are equal, the transaction hashes are distinct, and every one of them
     is in `byReceipt` — so that set holds at least `txs.length` values and at most
     `receipts.length`, which are the same number, and a repeated receipt hash would have to make
     it smaller. A log with one is refused above instead, by the transaction whose hash the
     duplicate displaced; the test named for that clause pins which message arrives. */
  /* A creation holding a call's hash meets a receipt that names no address. `to` is what tells them
     apart: null on a plain `CREATE`, the deployer on a `CREATE2`, the contract on a call. */
  const to = v => v == null ? 'no address' : '0x' + hex(v);
  for (const t of txs) {
    const r = receipts.find(x => x.transactionHash === t.hash);
    const sent = to(t.transaction && t.transaction.to);
    if (to(r.to) !== sent) return `transaction ${t.hash} was sent to ${sent} and its receipt to ${to(r.to)}`;
  }
  for (const c of txs.filter(isCreate)) {
    const r = receipts.find(x => x.transactionHash === c.hash);
    /* Only a receipt through the keyless deployer may carry no contractAddress. */
    if ((c.transactionType === 'CREATE' || r.contractAddress != null) && hex(r.contractAddress) !== hex(c.contractAddress)) {
      return `the receipt of ${c.contractName} names ${r.contractAddress} and the transaction ${c.contractAddress}`;
    }
    if (r.status !== '0x1') return `the receipt of ${c.contractName} has status ${r.status}`;
  }
  return null;
}

/** Every contract `log` created, as `{ name, address, block, args, type }`, and for a `CREATE2`
   also `{ deployer, salt, initCode }`. Throws, naming `file`, when the join does not hold, when an
   address is not 20 hex bytes, or when a `CREATE2` address is not the one its own salt and init
   code compute. A plain `CREATE` follows a nonce the log does not record, so its address is
   checked against its receipt and otherwise left as logged. */
export function creations(log, file = 'the log', keccak = castKeccak) {
  const made = (log.transactions || []).filter(t => isCreate(t) && t.contractName);
  if (!made.length) return [];
  const fault = joinFault(log);
  if (fault) throw new Error(`broadcast: ${file} cannot be trusted: ${fault}`);
  const blocks = new Map(log.receipts.map(r => [r.transactionHash, r.blockNumber]));
  return made.map((t) => {
    const made2 = {};
    if (!isAddr(t.contractAddress)) {
      throw new Error(`broadcast: ${file} logs ${t.contractName} at ${JSON.stringify(t.contractAddress)}, which is not an address of 20 hex bytes`);
    }
    if (t.transactionType === 'CREATE2') {
      const input = t.transaction && t.transaction.input, to = t.transaction && t.transaction.to;
      if (typeof input !== 'string' || !isAddr(to)) {
        throw new Error(`broadcast: ${file} logs ${t.contractName} as CREATE2 with no deployer or input to recompute it from`);
      }
      const computed = create2(to, input.slice(2, 66), input.slice(66), keccak);
      if (computed !== t.contractAddress.toLowerCase()) {
        throw new Error(`broadcast: ${file} logs ${t.contractName} at ${t.contractAddress}, but its own salt and init code through ${to} compute ${computed}`);
      }
      Object.assign(made2, { deployer: to, salt: '0x' + input.slice(2, 66), initCode: '0x' + input.slice(66) });
    }
    return { name: t.contractName, address: t.contractAddress, block: blocks.get(t.hash) ?? null, args: t.arguments || null, type: t.transactionType, ...made2 };
  });
}

/** `creations` over every script's `run-latest.json` for `chain`, scripts in name order. */
export function deployed(chain, dir = 'broadcast', keccak = castKeccak) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const script of readdirSync(dir).sort()) {
    const file = join(dir, script, String(chain), 'run-latest.json');
    if (!existsSync(file)) continue;
    /* A deploy killed mid-write leaves a log that is valid JSON up to the byte it stopped at, and
       that is the likeliest refusal of the lot. Node's own parse error names neither the file nor
       this tool, so it is wrapped to read like the refusals above: a reader who sees it knows
       which file to delete. */
    let log;
    try {
      log = JSON.parse(readFileSync(file, 'utf8'));
    } catch (e) {
      throw new Error(`broadcast: ${file} cannot be read: ${e.message}`);
    }
    out.push(...creations(log, file, keccak));
  }
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const argv = process.argv.slice(2);
  const arg = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
  try {
    for (const c of deployed(arg('chain', '31337'), arg('dir', 'broadcast'))) console.log(`${c.name} ${c.address}`);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
