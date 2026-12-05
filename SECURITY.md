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
