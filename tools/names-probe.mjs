#!/usr/bin/env node
/* Reverse-resolve one address across the three name services the identity pill will read.

   node tools/names-probe.mjs [address] [--rpc https://…] [--json]

   Not a test and not in CI: it hits public mainnet RPC, so it would make CI flaky. It exists so the
   next person can confirm the addresses still answer without re-deriving them — run it, read the table.

   Two code paths, which is the whole finding this tool encodes:
     · GNS and WNS are one path. Same read surface — reverseResolve(address) returns the name as a
       string in one call — differing only by contract address, so they are a loop over a table.
     · ENS is the other. No reverseResolve: an address's primary name lives at a namehashed reverse
       node, read through the registry's resolver, and the name it gives back is only a claim until
       the forward record agrees.

   keccak comes from app/src/render.js, the same implementation the dapp inlines. That is deliberate:
   a namehash computed here by some other library would not prove the dapp's own keccak can do it.
   eth_call over fetch rather than `cast`, following tools/chain-doc.mjs — no dependency, and the
   return values are decoded here so the tool reports the raw word on anything it cannot read. */
import Ward from '../app/src/render.js';

const { keccak, utf8, hexBytes } = Ward;

/* The registries the library @1001-digital/ethereum-names resolves against out of the box, read from
   its src/name-service.ts (DEFAULT_GNS_CONTRACT, DEFAULT_WNS_CONTRACT) rather than from its README,
   which prints neither. Both confirmed on mainnet: each answers name() with its own service name.

   Array order is load-bearing: ENS first, then this table, is the pill's priority order, and the
   first verified name wins: ENS → WNS → GNS. Reordering this array
   changes which name a colliding address shows, so it is a product decision and not a style edit. */
const REGISTRIES = [
  { id: 'wns', label: 'Wei Name Service', suffix: '.wei', at: '0x0000000000696760E15f265e828DB644A0c242EB' },
  { id: 'gns', label: 'Gwei Name Service', suffix: '.gwei', at: '0x9D51D507BC7264d4fE8Ad1cf7Fe191933A0a81d6' },
];
/* The ENS registry, the same address on every chain ENS is deployed to. */
const ENS_REGISTRY = '0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e';
const ZERO = '0x' + '0'.repeat(40);

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : (process.env[k.toUpperCase()] || d); };
const json = argv.includes('--json');
const rpc = arg('rpc', 'https://ethereum-rpc.publicnode.com');
const address = (argv.find(a => /^0x[0-9a-fA-F]{40}$/.test(a)) || arg('address', ''));

if (!address) {
  console.error('names-probe: need an address — node tools/names-probe.mjs 0x… [--rpc https://…]');
  process.exit(2);
}

let calls = 0;
async function rpcCall(method, params) {
  const res = await fetch(rpc, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++calls, method, params }),
  }).catch((e) => { throw new Error(`no RPC at ${rpc} (${e.message})`); });
  const { result, error } = await res.json();
  if (error) throw new Error(`${method}: ${error.message}`);
  return result;
}

const ethCall = (to, data) => rpcCall('eth_call', [{ to, data }, 'latest']);
const sel = sig => keccak(utf8(sig)).slice(0, 8);
const padHex = h => h.replace(/^0x/, '').toLowerCase().padStart(64, '0');

/* A single returned string: a 32-byte offset, a 32-byte length at that offset, then the bytes.
   Decoded by hand, like tools/chain-doc.mjs — one return value and no dependency to decode it. */
function decodeString(hex) {
  const d = (hex || '0x').replace(/^0x/, '');
  if (d.length < 128) return '';
  const off = Number(BigInt('0x' + d.slice(0, 64))) * 2;
  const len = Number(BigInt('0x' + d.slice(off, off + 64)));
  if (!len) return '';
  return new TextDecoder().decode(hexBytes(d.substr(off + 64, len * 2)));
}
const decodeAddress = hex => '0x' + (hex || '').replace(/^0x/, '').slice(24, 64);

/* EIP-137 namehash, over the dapp's own keccak. */
function namehash(name) {
  let node = '0'.repeat(64);
  if (name) for (const label of name.split('.').reverse()) node = keccak(hexBytes(node + keccak(utf8(label))));
  return '0x' + node;
}

/* One registry, one call: reverseResolve(address) hands back the name itself, so a name costs a
   single round trip. Forward-confirmed through computeId + resolve, because a reverse record is a
   claim by whoever set it until the registry's own forward record agrees. */
async function probeRegistry(reg, who) {
  const name = decodeString(await ethCall(reg.at, '0x' + sel('reverseResolve(address)') + padHex(who)));
  if (!name) return { name: null, verified: false };
  const enc = utf8(name);
  const body = [...enc].map(b => b.toString(16).padStart(2, '0')).join('');
  const data = '0x' + sel('computeId(string)') + padHex('20') + padHex(enc.length.toString(16))
    + body.padEnd(Math.ceil(enc.length / 32) * 64, '0');
  const id = BigInt(await ethCall(reg.at, data) || '0x0');
  const owner = decodeAddress(await ethCall(reg.at, '0x' + sel('resolve(uint256)') + padHex(id.toString(16))));
  return { name, verified: owner.toLowerCase() === who.toLowerCase(), owner };
}

/* ENS: the reverse node is namehash('<address without 0x, lowercased>.addr.reverse'). The registry
   names a resolver for it; that resolver's name() is the claim; the forward pair confirms it. */
async function probeEns(who) {
  const node = namehash(who.slice(2).toLowerCase() + '.addr.reverse');
  const resolver = decodeAddress(await ethCall(ENS_REGISTRY, '0x' + sel('resolver(bytes32)') + padHex(node)));
  if (resolver === ZERO) return { name: null, verified: false };
  const name = decodeString(await ethCall(resolver, '0x' + sel('name(bytes32)') + padHex(node)));
  if (!name) return { name: null, verified: false };
  const fnode = namehash(name);
  const fwd = decodeAddress(await ethCall(ENS_REGISTRY, '0x' + sel('resolver(bytes32)') + padHex(fnode)));
  if (fwd === ZERO) return { name, verified: false };
  const owner = decodeAddress(await ethCall(fwd, '0x' + sel('addr(bytes32)') + padHex(fnode)));
  return { name, verified: owner.toLowerCase() === who.toLowerCase(), owner };
}

/* A registry with no code answers every call with 0x, which decodes to "no name" — indistinguishable
   from a deployed registry that simply has no record. Check for code so the two read differently. */
const deployed = async at => ((await rpcCall('eth_getCode', [at, 'latest'])) || '0x') !== '0x';

/* An unreachable or unhappy RPC is the common failure and says nothing useful as a stack trace. */
const fatal = (e) => { console.error(`names-probe: ${e.message}`); process.exit(1); };
const chainId = await rpcCall('eth_chainId', []).then(v => Number(BigInt(v))).catch(fatal);
const block = await rpcCall('eth_blockNumber', []).then(v => Number(BigInt(v))).catch(fatal);

const results = [];
for (const service of [{ id: 'ens', label: 'Ethereum Name Service', suffix: '.eth', at: ENS_REGISTRY }, ...REGISTRIES]) {
  try {
    if (!(await deployed(service.at))) {
      results.push({ ...service, status: 'not-deployed', name: null, verified: false });
      continue;
    }
    const got = service.id === 'ens' ? await probeEns(address) : await probeRegistry(service, address);
    results.push({ ...service, status: got.name ? (got.verified ? 'verified' : 'unverified') : 'no-name', ...got });
  } catch (e) {
    results.push({ ...service, status: 'error', name: null, verified: false, error: e.message });
  }
}

/* The pill's rule: first verified name in priority order, otherwise the short address. */
const winner = results.find(r => r.status === 'verified') || null;
const short = a => a.slice(0, 6) + '…' + a.slice(-4);
const pill = winner ? winner.name : short(address);
const collision = results.filter(r => r.status === 'verified');

if (json) {
  console.log(JSON.stringify({ address, chainId, block, rpc, calls, pill, results }, null, 2));
} else {
  console.log(`address  ${address}`);
  console.log(`chain    ${chainId} at block ${block} via ${rpc}`);
  console.log('');
  for (const r of results) {
    const note = r.status === 'not-deployed' ? `no code at ${r.at}`
      : r.status === 'error' ? r.error
      : r.status === 'no-name' ? `no ${r.suffix} name for this address`
      : r.status === 'unverified' ? `${r.name} — claimed, but the forward record does not agree`
      : r.name;
    console.log(`${r.id.padEnd(4)} ${r.status.padEnd(13)} ${note}`);
  }
  console.log('');
  if (collision.length > 1) console.log(`collision  ${collision.length} services name this address: ${collision.map(r => r.name).join(', ')}`);
  console.log(`pill     ${pill}${winner ? ` (from ${winner.id})` : ' (no verified name — short address)'}`);
  console.log(`calls    ${calls} eth_ round trips`);
}
