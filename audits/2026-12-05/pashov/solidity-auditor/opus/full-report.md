# 🔐 Security Review — state-collection-9238a8458917

---

## Scope

|  |  |
| --- | --- |
| **Mode** | filename |
| **Files reviewed** | `scripts/forge/Chunks.s.sol` · `scripts/forge/Deploy.s.sol` · `scripts/forge/DeployApp.s.sol`<br>`src/App.sol` · `src/State.sol` · `src/WardRenderer.sol`<br>`src/interfaces/IWardRenderer.sol` · `src/lib/Design.sol` · `src/lib/Hand.sol`<br>`src/lib/Num.sol` · `src/lib/Palette.sol` |
| **Confidence threshold (1-100)** | 75 |

---

## Findings

[75] **1. WardRenderer draws every sunken ward at scale 1.58, not 1.60**

`WardRenderer._ctx` · Confidence: 75

**Description**
State accepts a sunken ward only at raw scale 18, which is 1.60, but WardRenderer draws the ward and writes its metadata at 1.58.

File: `src/WardRenderer.sol:69-70` (`c.s = 158; c.r = 6000;`), against `src/State.sol:52-55` (`SUNKEN_S_RAW = 18`, comment "s 1.60 (raw 18)") and `src/State.sol:168` (the `E_FIXED` check). `Design.scale(18)` is `70 + 5*18 = 160`. The radius `6000` is not `38 * s` for either value: `38*158 = 6004`, `38*160 = 6080`. The `placement` trait of all 10 sunken wards prints `100 135 1.58`, and the record of each decodes to scale 1.60. No raw scale value decodes to 1.58, because the steps are 5 hundredths (155, 160). After `lockRenderer()` the owner cannot correct the mismatch. Proof: wing=6, x=100, yRaw=80, scaleRaw=18, horizon=0 → `validate` returns `OK` → `record.design().scale() == 160` → `tokenURI` placement `100 135 1.58`.

Severity: Low. Nobody can get value from this, and no attacker is needed. It is a correctness defect in on-chain art and metadata that the renderer lock makes permanent. If 1.58 and 6000 are deliberate art values that the dapp's JS renderer matches for parity, the fix is a comment and a correction to the `State.sol:52` comment, not a code change. The spec (`docs/encoding-spec.md`) is not in this checkout, so we could not decide.

**Fix**

```diff
         if (c.sunk) {
             c.cx = 10000;
             c.cy = 13500;
-            c.s = 158;
-            c.r = 6000;
+            c.s = 160; // Design.scale(State.SUNKEN_S_RAW = 18)
+            c.r = 38 * c.s; // 6080, the same rule as every other wing
         } else {
```

---

Findings List

| # | Confidence | Title |
|---|---|---|
| 1 | [75] | WardRenderer draws every sunken ward at scale 1.58, not 1.60 |

---

## Leads

_Vulnerability trails with concrete code smells where the full exploit path could not be completed in one analysis pass. These are not false positives — they are high-signal leads for manual review. Not scored._

- **State cuts the block number to 32 bits** — `State._afterTokenTransfer` — `src/State.sol:200-208`. Code smells: `uint96(uint32(block.number))` wraps after block 4,294,967,296. — On a chain with fast blocks, the stored admission and transfer blocks wrap to small numbers. No logic uses these values to move value.
- **The renderer lock accepts a proxy that the owner can upgrade later** — `State.lockRenderer` — `src/State.sol:269-284`, `src/State.sol:106`. Code smells: the lock checks only `extcodesize != 0` and first byte `!= 0xef`, with no codehash check. An ERC1967 or beacon proxy, or a renderer that reads storage the owner can write, passes. A contract with code that is not a renderer passes too, so the lock can freeze a `tokenURI` that reverts for every id. — The owner can lock a proxy renderer and then upgrade it, so `tokenURI` output still changes after `RendererLocked`. Only the owner can do this, so the admin-action gate rejects it as a FINDING (one agent raised it as a FINDING, two as LEADs). It stays because the NatSpec says the check guards what the lock makes permanent.
- **mintCount returns 0 after one address mints all 256 wards** — `State.mintCount` — `src/State.sol:182-183`, `src/State.sol:224-226`. Code smells: `mint` stores `uint224(idx) + 1` in aux, which reaches 256, and `mint` and `mintCount` read it back through `uint8(_getAux(...))`. — An address that mints all 256 wards makes `mintCount` return 0. The sold-out check blocks a 257th mint, so no salt repeats, and we found no loss.
- **A minter can choose wallets that give rare traits** — `State.mint` — `src/State.sol:184`, `src/lib/Hand.sol:18-36`. Code smells: `Hand.derive` takes the rare traits (watcher 1/16, double pull 1/16, tint, tilt) only from `(minter, mintIndex)`, and `preview` shows them before the mint. — A minter can test new wallets off-chain and mint only from wallets that give rare traits. The design may intend this, and we did not prove a loss.
- **record() returns the design of a burned ward** — `State.record` — `src/State.sol:219-221`, `src/State.sol:228-230`, `src/State.sol:241-242`. Code smells: `burn` does not delete `_record[id]`, `dump()` returns zero for a burned id after an `_exists` check, and `record(id)` and `extra(id)` have no such check. — `record()` returns the old design of a burned ward, but `dump()` returns zero for it. We found no on-chain caller that the difference affects.
- **A payee change sends fees earned under the old payee to the new one** — `State.setPayee` — `src/State.sol:292-297`, `src/State.sol:315-317`. Code smells: `withdraw()` pays the whole balance to the current `payee`, `setPayee` does not withdraw first, and `Deploy.s.sol` takes PAYEE and OWNER as separate addresses. — The owner can call `setPayee` and then `withdraw` in one transaction and take fees that built up for the old payee. We did not confirm that the owner and the payee are different parties in production.
- **A locked payee that refuses ETH blocks every withdrawal** — `State.withdraw` — `src/State.sol:299-303`, `src/State.sol:315-317`. Code smells: `lockPayee` makes `payee` permanent, `withdraw` only pushes ETH through `safeTransferETH`, and the contract has no rescue path. — If the locked payee contract or delegated EOA later refuses ETH, every call to `withdraw` reverts and the ETH stays in State. Only the payee can cause this, so the harm falls on the payee.

---

> ⚠️ This review was performed by an AI assistant. AI analysis can never verify the complete absence of vulnerabilities and no guarantee of security is given. Team security reviews, bug bounty programs, and on-chain monitoring are strongly recommended. For a consultation regarding your projects' security, visit [https://www.pashov.com](https://www.pashov.com)
