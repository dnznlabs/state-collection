# Security

## Reporting a vulnerability

Use GitHub's private reporting: the repository's **Security** tab → **Report a vulnerability**. The
report reaches the maintainers only, as a draft advisory. Please don't open a public issue for
anything that could put a holder's ward or the collection's fees at risk.

What is in scope is what is deployed: `src/`, and the scripts in `scripts/forge/` that deploy and
upload it. The dapp is served from the chain, so a defect in `app/` is in scope where it could make
a holder sign something other than what the page shows.

## How the contracts were reviewed

**[`audits/2026-12-05/`](audits/2026-12-05/AUDIT.md)**, at the reviewed commit tagged
`audit-2026-12-05`. Two independent adversarial reviews were run, one by Codex and one by Claude, each
with the pinned `pashov/skills` `solidity-auditor` skill, and reconciled into one document. **Only the
Claude review was fully staffed**; the Codex review ran 3 of its 12 agents with no compiler and found
nothing, which measures nothing (§ What the review did not cover). The method is
[`audits/README.md`](audits/README.md). Both reviewers ran **blind**:

- They read a tree holding only the scoped files, built from committed bytes.
- No tests, specification, documentation or earlier audits were in it.
- Each ran in a sandbox that hid the rest of the machine.

The scope was every file in `src/` plus the three deploy and upload scripts, listed with their
hashes in the record's `SCOPE.sha256`.

**A deployment is tied to that review by a script, not by a promise.** `RUNBOOK.md` step 1b refuses
to deploy unless an audit record exists, and `make audit-check` fails if any scoped file at the
deploying commit differs from what the newest record reviewed. A change to `src/` after the review
needs a new review before it can be deployed.

**After deployment, three commissioned external reviews** read the verified mainnet source, one per
contract: § Commissioned external review below.

## What the tests hold

The properties below each have a test that fails if the property breaks.

- **Fees go to the payee, by anyone's hand, and only there.** `withdraw()` is permissionless and
  sends the whole balance to `payee`: `test_withdrawToPayeeAnyoneCanCall`. Re-entering during the
  transfer moves nothing and leaves the accounting intact:
  `test_withdrawReentrancyMovesNothing`, `test_withdrawReentrancyIntoMintKeepsAccounting`. Ether
  forced in without a `receive()` is swept the same way: `test_noReceiveAndWithdrawSweepsForcedEther`.
- **The payee is never `address(0)` or the contract itself**, at construction or later:
  `test_constructorRejectsUnpayablePayee`, `test_setPayeeRejectsUnpayablePayee`.
- **A mint pays the exact fee and passes validation**, with the fee checked first and every refusal
  carrying its spec §5 reason code: `test_feeExact`, `test_feeCheckPrecedesValidate`,
  `test_mintRevertsWithCode`, `test_reasonCodeNumbers`.
- **Supply is capped at 256 and per wing**, and sold-out takes precedence over a full wing:
  `test_soldOut`, `test_wingFull`, `test_wingFullIsScopedToItsOwnCounter`,
  `test_soldOutTakesPrecedenceOverWingFull`. A burn never frees a slot: `test_burnDoesNotFreeSlot`.
- **The renderer lock refuses what it would freeze wrongly**: a missing renderer, an empty collection
  URI, or an EIP-7702 delegation whose key could re-point it afterwards.
  `test_lockRendererRefusesWhatItWouldFreeze`, `test_lockRendererRefusesARealDelegation`.
- **The hosted page can't be blanked or swapped for something that isn't a page.** `setChunks` and
  `lock()` refuse codeless pointers, non-chunk contracts, delegations and empty chunks, and a
  re-upload serves the old document until its single `setChunks`:
  `test_setChunksRejectsNonChunkContract`, `test_setChunksRejectsRealDelegation`,
  `test_bothDoorsRejectAnEmptyChunk`, `test_lockRejectsPointerReEtchedAfterSetChunks`,
  `test_aReuploadServesTheOldDocumentUntilSetChunks`.
- **On-chain art and its preview agree byte for byte**, and the Solidity and JavaScript renderers
  agree over 31 fixtures: `test_tokenURIImageEqualsPreview`, and the parity gate (`make parity`).

## What the review did not cover

- **The Codex review was not fully staffed.** It ran 3 of the skill's 12 agents and had no `forge`
  to compile with, and it reported nothing. Its silence is "not measured", not "clean"; the Claude
  review ran all 12.
- **No human auditor and no formal verification.** Both reviews are language models with overlapping
  training data, so their blind spots are likely correlated.
- **Coverage is not measured.** `forge coverage` cannot compile `WardRenderer` (issue #2).
- **The front-end pass was not run.** `audits/prompts/frontend-leg.md` exists for it; this review
  read the contracts and deploy scripts only.
- **Nothing outside this repository**: the payee contract, the wallets, the gateway, or the chains.

## Findings

The review raised one finding and seven leads, all from the Claude review. None needed a change to
`src/`. Each was checked against the code and the specification:

| | Raised as | Disposition |
|:--|:--|:--|
| 1. Sunken wards drawn at scale 1.58, while `State` fixes them at 1.60 | Finding, Low | **Intended.** Spec §4: the renderer draws a sunken ward at a fixed radius of 60, a scale of 60 ÷ 38 ≈ 1.58, and `placement` reports the drawn 1.58. The JS renderer does the same, and the parity gate pins it. The reviewer was blind to the spec by design. |
| 2. `lockRenderer()` would accept an upgradeable renderer | Lead | **Accepted.** Owner-only, before the lock. The deployed `WardRenderer` has no upgrade path, which `tools/etherscan-check.mjs` proves against this source. |
| 3. `setPayee` sends fees earned under the old payee to the new one | Lead | **Accepted.** Owner-only. Before any `setPayee`, call `withdraw()` (anyone can), so the old payee receives what it earned. |
| 4. `mintCount` reads 0 after one address mints all 256 | Lead | **Known and pinned:** `test_mintIndexCannotWrapAndMintCountTruncatesOnlyWhenSoldOut`. A view value only; no salt can repeat. |
| 5. A locked payee that refuses ether blocks every withdrawal | Lead | **Known and pinned:** `test_withdrawStrandsBalanceWhenPayeeRejectsEther`. This is why the payee is proved by a real transfer before it is locked (`RUNBOOK.md` § The payee proof). |
| 6. A minter can grind wallets for rare traits | Lead | **By design.** The minting wallet salts the hand (spec §3), and `preview` shows it before the mint. |
| 7. `record()` returns the design of a burned ward | Lead | **By design.** The page draws a burned ward's tombstone from `record()` and `extra()`; `dump()` reports it as burned. |
| 8. Block numbers are stored in 32 bits | Lead | **Accepted and pinned:** `test_admittedBlockSurvivesTheUint32WrapAndTheStampDoesNot`. Spec §2's field width; it wraps after about 1,600 years of 12-second blocks and moves no value. |

## Commissioned external review

**[`audits/external/2026-12-05/`](audits/external/2026-12-05/INDEX.md)**: three $1 engagements with
One Dollar Audit (LeftClaw Services), an AI auditor that calls its own work "an AI first-pass, not a
Big-4 replacement". There is one job per mainnet contract: 1287 `State`, 1288 `WardRenderer` and
1289 `App`, at the addresses in [`deployments/1.json`](deployments/1.json). Each auditor read the
verified source at the address, with **no tests, spec, `RUNBOOK.md` or roadmap**, so a finding may
already be answered here. Each report is filed untouched beside its callout.

**Result: no Critical or High.** 1287 raised 2 Medium, 7 Low and 12 Informational; 1288 raised 7 Low
and 11 Informational; 1289 raised 1 Medium, 6 Low and 6 Informational. None needs a change to `src/`
at these addresses. Every Medium is bounded by a door that is still open, and the plan either closes
that door only after a check or never closes it. The one open question is the renderer's traits
([#30](https://github.com/dnznlabs/state-collection/issues/30)), which must be settled before
`lockRenderer()`.

Live state cited below was read at mainnet block 26,567,757: `rendererLocked`, `payeeLocked` and
`App.locked` are all `false`. Both contracts are owned by the Ops vault
`0x00c0e88778E3e3d17AcaaBC7550deC7Ab61F3790`, which reads `threshold()` 2 and `ownerCount()` 4.

### `State` — job 1287

| | Raised as | Disposition |
|:--|:--|:--|
| M-1. `lockPayee()` can make a payee that cannot receive permanent; `withdraw()` has no second route | Medium | **Before the lock, already planned.** This is lead 5 of § Findings, pinned by `test_withdrawStrandsBalanceWhenPayeeRejectsEther`. `docs/ROADMAP.md` § Locks and renounce step 2 proves the final payee again with `RUNBOOK.md` § The payee proof before `lockPayee()`. That proof judges a real third-party `withdraw()` by the payee's balance delta. It shows the ether arrives; it does not show the payee can move it on (the report's second class). See the go/no-go checks below. |
| M-2. `lockRenderer()` freezes the renderer's address, not its behaviour | Medium | **Accepted for the live renderer.** This is lead 2 of § Findings. `WardRenderer` cannot change its behaviour: both entry points are `pure` (`src/WardRenderer.sol:38`, `:42`) and it has no `owner()`. It was created in its own transaction (`deployments/1.md` row 1), so the create-lock-destroy path cannot reach it. The finding applies only to a replacement renderer, which would need its own review. |
| L-1. `lockRenderer()` does not check that the renderer answers `tokenURI` | Low | **Accepted.** The live renderer answers: 1287 read `tokenURI(1)` through `State`. For any replacement, see the go/no-go checks below. |
| L-2. The owner can set and lock with no delay | Low | **Accepted, by custody.** The owner is the Ops vault (2 of 4, read above), and every `setRenderer`, `setContractURI` and `setPayee` is a vault proposal (`docs/ROADMAP.md` § Mainnet criterion 8). |
| L-3. Ownership can be given up while the locks are open | Low | **Ordered by the plan.** § Locks and renounce steps 4–5 read both locks `true` before `renounceOwnership()`. Ownership already moved to the vault and was read back (`deployments/1.md` rows 11–12). |
| L-4. EIP-4906 is not emitted when a transfer changes a renderer input | Low | **Does not apply to the live renderer, by construction.** `WardRenderer.tokenURI(uint256, uint256, uint96)` leaves the third parameter unnamed and is `pure` (`src/WardRenderer.sol:42`), so `lastTransferBlock` cannot reach the output. It would apply to a replacement renderer that reads it. |
| L-5. Mint ordering: a wing's last slot can be raced, a design copied, a wing bought out and burned shut | Low | **By design.** A burn never frees a slot (`test_burnDoesNotFreeSlot`). Designs are not unique, and the spec never says they are: the same design from another wallet or `mintIndex` is another ward (spec §3). The page checks `validate()` before signing and says a mint can still fail if the wing fills first (`app/src/index.html:966`). |
| L-6. Anyone can push the balance to the old payee just before `setPayee` | Low | **Accepted.** This is lead 3 of § Findings: before any `setPayee`, call `withdraw()` so the old payee receives what it earned. |
| L-7. `mintCount()` reads 0 for an address that mints all 256 | Low | **Known and pinned.** This is lead 4 of § Findings (`test_mintIndexCannotWrapAndMintCountTruncatesOnlyWhenSoldOut`). The page does not read `mintCount`. |
| I-1 to I-12 | Informational | **No change.** I-1 is lead 7, I-7 is lead 8 and I-11 is lead 6. The rest are notes on views, comments and conventions that move no value. |

### `WardRenderer` — job 1288

| | Raised as | Disposition |
|:--|:--|:--|
| L-1, L-2, L-4, L-5 and I-1. Traits that do not describe the image: `horizon: high` with no floor, a plate's `leak tone`, hidden leak cells, a covered watcher or slit | Low / Informational | **Open: [#30](https://github.com/dnznlabs/state-collection/issues/30).** L-1 and L-2 were reproduced against the mainnet renderer while filing. The spec does not say what these traits should report, so the choice is between fixing them in a new renderer before `lockRenderer()` and documenting them. |
| L-3. Sunken wards drawn at 1.58 and r 60, while `State` stores 1.60 | Low | **Intended.** This is finding 1 of § Findings: spec §4, the sunken row, and `make parity` pins it. |
| L-6. `tokenURI` panics on enum values that `preview` renders | Low | **Accepted.** It cannot be reached through `State`, because `validate` refuses every such value: reason code 1 for the wing and 9 for the other enums (spec §5). The page treats `validate()`, not `preview`, as the test of a design (`app/src/index.html:966`). |
| L-7. A full-grid `tokenURI` costs about 1.05M gas | Low | **Accepted.** Bounded by fixed loops, and paid only by readers of that token. The report's byte-identical rewrite of `_leak` belongs to any redeploy #30 decides on. |
| I-2 to I-11 | Informational | **No change.** I-3 is lead 6 of § Findings. I-11 restates that `lockRenderer()` freezes all of the above, which is why #30 comes first. |

### `App` — job 1289

| | Raised as | Disposition |
|:--|:--|:--|
| M-1. A chunk that self-destructs in its creation transaction passes `_requireChunk`, so `lock()` can freeze a pointer that is later emptied or swapped | Medium | **Does not apply: `App` is never locked** (`docs/ROADMAP.md` § Locks and renounce, ruled 2026-12-05). While unlocked, the vault can replace the page anyway, so a vanishing pointer gives no power it lacks. The two live chunks were created in blocks 26,567,012 and 26,567,013, two blocks before `setChunks` (26,567,015), and the auditor found both permanent. This is the same-transaction variant of the re-etching `test_lockRejectsPointerReEtchedAfterSetChunks` covers, and that test does not close it. Reopen it if a lock is ever proposed. |
| L-1. The owner replaces the page in one call, and `ChunksSet` does not name the pointers | Low | **Accepted.** The vault keeping the page is the plan. Before signing, each signer compares the proposal with the build (`RUNBOOK.md` § Updating the page once the vault owns `App`, `make upload-calldata`). |
| L-2. `_raw()` copies quadratically, and nothing bounds the document's size | Low | **Accepted.** The live document is 30,748 gzip bytes, and a root request costs about 1.85M gas (1289's reading). The report puts the servable ceiling at roughly 260–330 KB. Nothing is frozen, so an oversized upload is fixed by another `setChunks`. |
| L-3. `gzipped` is never checked against the bytes | Low | **Accepted.** It is fixed by another `setChunks`, and `App` is never locked. |
| L-4 and L-5. Renouncing before `lock()`, and `lock()` not bound to a reviewed document | Low | **Do not apply.** `App` is neither locked nor renounced (same ruling). |
| L-6. Inherited payable ownership functions trap ether | Low | **Accepted.** Only the sender's own mistaken ether is lost, and `App` holds none. |
| I-1 to I-6 | Informational | **No change.** I-5 (the bootstrap's handling of `<noscript>`, late load events and errors) was checked by the auditor against the live document and is latent: it bears only on a future upload. |

### Checks this review suggests for the locks go/no-go

`docs/ROADMAP.md` § Locks and renounce does not yet name these. They are listed here so the go/no-go
can adopt or reject each one:

1. **The payee moves the ether on**, not just receives it: one call to the payee's own payout after
   the payee proof (1287 M-1).
2. **`State.tokenURI` for a live id**, read through `State` immediately before `lockRenderer()`, and
   the renderer's `extcodehash` published with the lock transaction (1287 M-2 and L-1).
3. **#30 settled**, since `lockRenderer()` freezes every trait (1288 I-11).
