# Design decisions

What the deploy depends on and why. [`encoding-spec.md`](encoding-spec.md) is what a ward *is*;
this file is how the collection goes live. [`RUNBOOK.md`](../RUNBOOK.md) carries the commands and
defers to this file where a step's reason is longer than the step.

## One-way doors

**Nothing locks at launch, and ownership is not renounced at launch.** A lock or a renounce sent
before mainnet has been watched under real use buys nothing that waiting does not also buy, and it
forecloses every fix. Deferring costs a window in which the owner can still change the art and the
payee — which is exactly the capability wanted while the launch is being verified. The trade is worth
taking only once there is nothing left to learn from watching.

The order the doors close in is a fact about the contracts, whenever it happens:

1. **`setContractURI`, before `lockRenderer()`.** It reverts once the renderer is locked, and
   `lockRenderer()` refuses while the URI is empty, so the collection cannot be frozen with no name,
   description or image. This one is sent at launch: it is not a lock, and leaving the renderer
   unlocked keeps the URI correctable through verification.
2. **`lockRenderer()`**, after parity has passed on the final path tables and the URI is set. The art
   is then fixed forever. It also refuses a renderer that is an EIP-7702 delegation, whose key could
   re-point it after the lock.
3. **`lockPayee()`**, after the payee is final.
4. **`App.lock()`** — optional, and not recommended without a reason to claim the document is
   immutable. A separate contract with a separate owner; leaving it unlocked freezes nothing else.
   If sent, it waits for the re-upload below: a locked `App` refuses `setChunks`, so it goes after
   `State`'s renounce and the rebuilt page, and before `App`'s renounce.

**Renouncing** (`renounceOwnership()`, Solady `Ownable`) comes after the locks and freezes whatever is
still open: `State` first, then rebuild the dapp with `RENOUNCED=<that tx hash>` and re-upload it so
the docs page links the renounce without a wallet, then `App` last. `App`'s own renounce freezes the
page, so that link can only ever be found live — the docs page queries the `OwnershipTransferred` log.

## The gas window

| `cast base-fee` | do |
|:--|:--|
| **≤ 10 gwei** | **go** |
| 10 – 30 gwei | **hold** — wait, or take the runbook's Branch B |
| **> 30 gwei** | **stop**, and wait |

The measure of "worth it" is the most the collection can ever gross: **`MAX × FEE` = 256 × 0.005 =
1.28 ETH**. 10 gwei caps the launch at about a tenth of that, a defensible cost of going live; 30 gwei
is where it passes a third and stops being defensible. Both are round numbers chosen against the
ceiling, and neither moves.

**The never-above crossover is computed, never quoted:**

```
ceiling_gwei = 1.28e18 / launch_total_gas / 1e9
```

with `launch_total_gas` measured for the launch actually being sent (runbook step 1d). It moves with
every byte of the dapp bundle, with any change to `src/`, and with ward #1's design (below). During
development it moved six times — 95.9, 88.4, 88.9, a 94.0–72.4 band, 87.5, 79.6 gwei — and each
published value was wrong by the time anyone read it, twice in the unsafe direction. The fixed
thresholds sit far below every one of them, which is why they are the part that needs no recomputing.

**What the launch is made of.** Five rows, each measured in runbook step 1d rather than quoted here:
`Deploy.s.sol` (`WardRenderer`, `State`, `setRenderer`), `DeployApp.s.sol` (`App`), ward #1's mint,
`setContractURI`, and `Chunks.s.sol`. Deploy gas does not depend on the chain's state, so a local
rehearsal is a valid source — **but it does depend on the chain's gas schedule**, and Sepolia has
priced contract creation at about 7× mainnet since a 2026-10 fork. A Sepolia total is not a mainnet
forecast. The `Deploy.s.sol` row is faintly payee-dependent (a zero calldata byte costs 4 gas
against 16), so it is measured with the real `PAYEE`.

**The collection image is a variable.** `setContractURI` is linear in the stored URI's length, about
`72,050 + 704 × bytes`, and the URI carries ward #1's SVG, which runs 845 to 5,184 bytes across the
31 parity fixtures — a 6.1× spread. So the design chosen for ward #1 is also a cost choice. It needs
no forecast: the URI's length is known the instant the call is built, and the runbook computes the
cost from the actual bytes.

**Raw JSON, not base64, for the contract URI.** `tokenURI` base64-encodes its JSON for free because
`WardRenderer.tokenURI` is `pure`. `_contractURI` is a stored `string` and pays per byte once,
forever: measured on the same state, base64 cost 32.8 % more. Same question, opposite answer.

**If gas is high anyway, the launch divides.** `Chunks.s.sol` is the largest divisible item, about a
third of the launch, and already runs separately. With no door closing at launch, `setPayee` and
`setContractURI` stay live, so a partial launch is not a half-finished one-way door. `WardRenderer`
is the next largest item and is not compressible without changing the art, so the optimisation target
is the bundle.

## The bundle is a build, not a file

`app/build.mjs` gzips with `gzipSync(…, { level: 9 })` and no timestamp, so the artifact is
deterministic **per compressor** and not across compressors. Measured on one tree:

| node | zlib | gzip bytes |
|:--|:--|--:|
| 24.12.0 (devbox) | 1.3.1 | 19,568 |
| 24.21.0 (a host) | 1.3.2.1-motley | 19,770 |

The raw `index.html` was byte-identical; only the compressor differed. Four facts identify "the
bundle": the node and zlib versions, the address set substituted into it, the commit it was built
from (the page prints it), and the resulting hash. Any one alone is ambiguous.

- **The devbox-pinned node is the canonical builder.** Unlike a lint finding, a different compressor
  writes different bytes to an immutable contract and charges different gas for them: 202 bytes of
  SSTORE2 is about 43,600 gas.
- **Build once and verify against the bytes that were uploaded. Never rebuild to verify.** A rebuild
  puts the compressor inside the trust chain and can fail a correct deployment, and a false red on
  launch day gets resolved by aborting a good deploy or by waving the check through.
- **The recorded hash carries its node and zlib versions**, so that a rebuild, if one is ever needed,
  can be made to match instead of merely disagreeing.

## The payee

**`PAYEE` is a launch parameter, not a design decision.** `scripts/forge/Deploy.s.sol` reads it from
`vm.envAddress("PAYEE")`. The value is a fee-distribution contract at
`0xB611Ff193DA8Fa9391C0A3DAa29C3c9a0F4D5199`, **the same address on Sepolia and on mainnet**, which
makes `PAYEE` one constant with no per-network branch and removes the likeliest way to deploy mainnet
carrying a Sepolia value.

Its properties, checked on both chains:

- **It accepts a bare ETH transfer.** `eth_call` carrying `value` with empty calldata returns
  empty-success, against a negative control that reverts. `withdraw()` is
  `SafeTransferLib.safeTransferETH`, forwarding all gas and reverting on failure, so a contract payee
  with accounting works where a 2,300-gas stipend would not. A payee that rejected ether would make
  every `withdraw()` revert; `test_withdrawStrandsBalanceWhenPayeeRejectsEther` pins that behaviour.
- **One address on both networks, with the same beneficiary table.** It is a 45-byte clone on both.
- **Its payout is permissionless.** `distribute(address)` is external and ungated, so the fee path can
  be exercised end to end by any account, with no multisig.
- **Its table changes only through its own delayed self-call** (`propose`, then `applyQueued`), and the
  delay differs by chain: 86,400 s on Sepolia and 604,800 s on mainnet when last read.

**The proof of control is the runbook's job, not the contract's.** `_checkPayee` rejects
`address(0)` and `address(this)` in the constructor, `setPayee` and `lockPayee`. No on-chain check
can tell a checksummed wrong address from a right one, and `vm.envAddress` rejects an unset variable
but not a wrong one. So the runbook's § The payee proof sends a real `withdraw()` from a third
account and follows the money to the payee and out of it. A wrong payee, or one whose `receive()`
reverts, would otherwise lock fine and strand up to 1.28 ETH.

**No model of the downstream split is kept here.** How fees are divided is a property of whatever
receives them; nothing in this collection depends on it.
