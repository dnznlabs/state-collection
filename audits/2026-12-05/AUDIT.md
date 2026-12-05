# Audit — 2026-12-05

## 1. Provenance

```
audit date        2026-12-05
code commit       e5217a4c35a8665107ed87447852dbdac1e912df  (dirty: no)
scope             scripts/forge/Chunks.s.sol
                  scripts/forge/Deploy.s.sol
                  scripts/forge/DeployApp.s.sol
                  src/App.sol
                  src/State.sol
                  src/WardRenderer.sol
                  src/interfaces/IWardRenderer.sol
                  src/lib/Design.sol
                  src/lib/Hand.sol
                  src/lib/Num.sol
                  src/lib/Palette.sol
skill             https://github.com/pashov/skills @ f6c7f0de9cce16f6aa9c57aaac104f0dee90582e  · solidity-auditor VERSION 4 · upstream 4.1
leg 1             codex codex-cli 0.157.1 · requested gpt-5.6-sol → observed gpt-5.6-sol · effort high · 1 pass · 549s wall
leg 2             claude 2.1.334 (Claude Code) · requested opus → observed claude-opus-5-5 · 1 pass · 273s wall
tokens            leg 1 115,589 · leg 2 1549489
agents run        leg 1 3/12 · leg 2 12/12
known answer      NOT GRADED — no known answer for this scope
sandbox           bubblewrap 0.12.0 · the legs saw this tree and nothing else of the machine
```

## 2. Findings

**Input counts, before deduplication**

| leg | `full-report.md` findings | `full-report.md` leads | total read |
|:--|--:|--:|--:|
| leg 1 (codex, gpt-5.6-sol) | 0 | 0 | 0 |
| leg 2 (claude, claude-opus-5-5) | 1 | 7 | 8 |

Both `full-report.md` files exist and are non-empty, so this audit is not void. But leg 1's report
holds no findings and no leads, and it ran 3 of 12 agents (§ 5). Its empty result is **not** a
clean bill for the code.

After deduplication there are 8 distinct issues. All 8 come from leg 2 alone. The skill separates
scored **findings** from unscored **leads**, and this document keeps that separation: the leg rated
only entry 1. For entries 2–8 the leg's severity is recorded as "none given", and this document does
not invent one. Each of those entries states its precondition so a reader can triage it.

**Citations.** Every cited line was opened and checked: `src/WardRenderer.sol:69-70`,
`src/State.sol:52-55, 106, 168, 182-184, 200-208, 219-230, 241-242, 269-284, 292-303, 315-317` and
`src/lib/Hand.sol:18-36`. Each one holds what leg 2 says it holds, so there is no "Cited and actual"
table. The rollup did not check claims that come with no line citation, such as `Design.scale(18) =
160`. Those claims are attributed to leg 2.

---

### 1. WardRenderer draws every sunken ward at scale 1.58, while State fixes it at 1.60

- **Where:** `src/WardRenderer.sol:69-70` (`WardRenderer._ctx`), against `src/State.sol:52-55` and `src/State.sol:168`
- **Found by:** leg 2 only (FINDING, confidence 75; the leg's marker says agents=8)
- **Severities:** leg 1: not reported. Leg 2: Low.
- **Adopted:** **Low**
- **Precondition:** no actor and no cost. Every sunken-ward mint hits it. It becomes permanent once the owner calls `lockRenderer()`.
- **Why Low:** nobody gains value. The cost is wrong on-chain art and metadata, and the renderer lock makes it unfixable.
- **What:** `State` accepts a sunken ward only at `SUNKEN_S_RAW = 18` (`State.sol:55`). Its own comment at `State.sol:52` reads "s 1.60 (raw 18)", and the check is enforced at `State.sol:168`. `_ctx` hard-codes `c.s = 158; c.r = 6000;` (`WardRenderer.sol:69-70`).
- **Leg 2's further claims (not checked here):**
  - `Design.scale(18) = 160`, and no raw value decodes to 158.
  - `6000` equals `38*s` for neither 158 nor 160.
  - The `placement` trait of all 10 sunken wards prints `100 135 1.58`.
- **Caveat from leg 2:** 1.58 and 6000 may be deliberate values that match the JS renderer. The spec `docs/encoding-spec.md` is not in the checkout, so the leg could not decide.

### 2. The renderer lock accepts an upgradeable proxy or a non-renderer

- **Where:** `src/State.sol:269-284` (`State.lockRenderer`), `src/State.sol:106`
- **Found by:** leg 2 only (LEAD, agents=3)
- **Severities:** leg 1: not reported. Leg 2: none given.
- **Leg 2's own split:** one of its agents raised this as a FINDING and two as LEADs. The admin-action gate demoted it to a lead.
- **Adopted:** none given; this document does not assign one.
- **Precondition:** only the owner can do this. The owner sets a proxy renderer, or one that reads owner-writable storage, then locks it and upgrades it later.
- **What:** the lock checks only `extcodesize != 0` and that the first byte is not `0xef`. It does not check the codehash. So `tokenURI` output can still change after `RendererLocked`. A contract that reverts for every id can also be locked.

### 3. A payee change sends fees earned under the old payee to the new one

- **Where:** `src/State.sol:292-297` (`State.setPayee`), `src/State.sol:315-317`
- **Found by:** leg 2 only (LEAD, agents=1)
- **Severities:** leg 1: not reported. Leg 2: none given.
- **Adopted:** none given.
- **Precondition:** only the owner can do this, and only while `payeeLocked` is false. It matters only if owner and payee are different parties. Leg 2 notes that `Deploy.s.sol` takes them as separate addresses, but it did not confirm the production setup.
- **What:** `setPayee` does not withdraw first. `withdraw` pays the whole balance to the current `payee`, so the balance that built up for the old payee goes to the new one.

### 4. `mintCount` returns 0 after one address mints all 256 wards

- **Where:** `src/State.sol:182-183`, `src/State.sol:224-226` (`State.mintCount`)
- **Found by:** leg 2 only (LEAD, agents=5)
- **Severities:** leg 1: not reported. Leg 2: none given.
- **Adopted:** none given.
- **Precondition:** a single address mints every ward in the collection. The count of 256 is leg 2's figure.
- **What:** the stored aux reaches 256, but it is read back through `uint8`, which wraps 256 to 0.
- **Cost (per leg 2):** the sold-out check blocks a 257th mint, so no salt repeats. The only effect is a wrong view value, and the leg found no loss.

### 5. A locked payee that refuses ETH blocks every withdrawal

- **Where:** `src/State.sol:299-303`, `src/State.sol:315-317` (`State.withdraw`)
- **Found by:** leg 2 only (LEAD, agents=1)
- **Severities:** leg 1: not reported. Leg 2: none given.
- **Adopted:** none given.
- **Precondition:** the owner has locked the payee, and the payee later refuses ETH (a contract, or a delegated EOA). Only the payee is harmed.
- **What:** `withdraw` only pushes ETH through `safeTransferETH`, and the contract has no rescue path. Every call reverts and the ETH stays in State.

### 6. A minter can choose wallets that give rare traits

- **Where:** `src/State.sol:184`, `src/lib/Hand.sol:18-36` (`Hand.derive`)
- **Found by:** leg 2 only (LEAD, agents=1)
- **Severities:** leg 1: not reported. Leg 2: none given.
- **Adopted:** none given.
- **Precondition:** anyone can do this. The cost is generating wallets off-chain and funding the chosen one.
- **What:** the traits are derived only from `(minter, mintIndex)`, and `preview` shows them before the mint, so a minter can grind wallets and mint only from the ones with rare traits. The rarities are leg 2's figures: watcher 1/16, double 1/16.
- **Leg 2's caveat:** this may be intended, and the leg did not prove a loss.

### 7. `record()` returns the design of a burned ward

- **Where:** `src/State.sol:219-221`, `src/State.sol:228-230`, `src/State.sol:241-242` (`State.record`)
- **Found by:** leg 2 only (LEAD, agents=1)
- **Severities:** leg 1: not reported. Leg 2: none given.
- **Adopted:** none given.
- **Precondition:** a ward has been burned, and someone reads `record(id)` or `extra(id)`.
- **What:** `burn` does not clear `_record[id]`. `dump()` checks `_exists` and returns zero for a burned id, but `record()` and `extra()` have no such check and still return the old values. The leg found no on-chain caller that is affected.

### 8. State cuts the block number to 32 bits

- **Where:** `src/State.sol:200-208` (`State._afterTokenTransfer`)
- **Found by:** leg 2 only (LEAD, agents=1)
- **Severities:** leg 1: not reported. Leg 2: none given.
- **Adopted:** none given.
- **Precondition:** the chain passes block 4,294,967,296 (leg 2's figure). No actor is needed.
- **What:** `uint96(uint32(block.number))` wraps, so the stored admission and last-transfer blocks become small numbers. Leg 2 says no logic uses these values to move value.

## 3. Agreement and disagreement

- **Overlap: none.** Leg 1 reported nothing, so there is no issue both legs found and nothing to
  reconcile in severity or wording. The two-lab independence check measured nothing in this run.
- **Leg 2 only: all 8 issues.**
- **Entry 1 looks like a miss by leg 1, not a false positive by leg 2.** The cited lines hold
  exactly what leg 2 says: a hard-coded `158` against a constant whose comment says 1.60, enforced
  at mint. Whether the mismatch is a bug or a deliberate art value depends on a spec that is not in
  the checkout. Leg 2 says so itself.
- **Leads 2–8:**
  - Each one's cited code is what leg 2 describes.
  - Each one carries the leg's own statement that no loss was proven, or that only the owner or payee can cause it.
  - Nothing in leg 1's report addresses any of them. Leg 1 neither rejects them nor mentions them, so its silence can't be read as a verdict.
- **Why the overlap means little:** leg 1's empty result came from a run with a quarter of the
  planned agents and no compiler. Read it as "not measured", not as disagreement.

## 4. Grading against the known answer

NOT GRADED

## 5. Legs

**Leg 1: codex, gpt-5.6-sol**
([`pashov/solidity-auditor/gpt-5.6-sol/`](pashov/solidity-auditor/gpt-5.6-sol/))

- **What ran:** one pass, effort high. Agents run: `leg 1 3/12`.
- **Result:** 0 findings, 0 leads.
- **Not fully staffed.** Its own words:
  > This harness could not run the skill's 12 simultaneous agents. It allowed three audit agents, so each covered four specialist lenses, while the primary reviewer independently checked all scoped files. The environment also had no `forge` executable, so compilation and tests could not run.
- **What was lost:** nine of the twelve agents never ran as separate agents. The leg says their
  lenses were folded into the three that did run. It does not say which lenses went to which agent,
  and it does not name the agents that did not run (`run-1.md` and `scope.tsv` record only
  `3/12`).
- **What it covered:** this leg did not fully measure the code. Its empty report is not evidence
  that the scope is clean.

**Leg 2: claude, claude-opus-5-5**
([`pashov/solidity-auditor/opus/`](pashov/solidity-auditor/opus/))

- **What ran:** one pass. Agents run: `leg 2 12/12`, so the leg was fully staffed.
- **Result:** 1 finding (confidence 75, Low) and 7 leads.
- **Caveat from its `run-1.md`:**
  > The periphery agent (6) reported that a safety classifier withheld part of one of its turns. It returned its full output, so it is counted as returned.
- **What it could not check:** it notes that `docs/encoding-spec.md` is not in the checkout, so it
  could not settle whether entry 1 is intended.

**Grading:** this run had no known answer and was not graded against anything.
