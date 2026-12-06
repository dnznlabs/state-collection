# Security Review — FApp (`App`), web3:// front-end contract

**Job:** leftclaw #1289 · **Date:** 2026-12-06 · **Method:** two-phase audit v3 (x-ray pre-scan → context map → 6 checklist agents → 12 blind attack agents → reconciliation)

## Target (pinned)

- `App` — `0xf0543Be66EcDA90F698e7Fb8290aEB25F6D4DE5C` — chain id 1 (Ethereum mainnet)

| | |
|---|---|
| Source | Etherscan verified source, contract name `App`, solc v0.8.26+commit.8a97fa7a, optimizer 1000 runs, viaIR, EVM `cancun`. Sourcify had no match. |
| In scope | `src/App.sol` — 160 lines, 108 nSLOC — sha256 `8fb4848822e5f0b164074536d8b3620f6c8f977fd77ea125371fb34240bfe795` |
| Read as context | Solady `auth/Ownable.sol`, `utils/SSTORE2.sol`, `utils/Base64.sol` (as verified with the contract) |
| Out of scope | The owner multisig, the two chunk contracts' content (the HTML/JS application itself), web3:// gateways |
| Chain state read at | block 26567591 |

Live state at that block: `locked = false`, `gzipped = true`, `version = "v1.0"`, 2 chunks (`0x79A56143500Cf756Add1C85270282C190642818F`, 24,001 code bytes; `0x84B9eEbCBaBE19aAcd822544E85020c42A72d1C4`, 6,749 code bytes). `owner()` = `0x00c0e88778E3e3d17AcaaBC7550deC7Ab61F3790`, a minimal proxy to a verified `Multisig` implementation (2-of-4, with `batch` and `delegateCall` self-call functions). `html()` returns a 41,677-character bootstrap page whose payload is 30,748 bytes of valid gzip that inflate to a 96,526-character document. A root `request` costs about 1.85M gas.

## Summary

`App` stores a list of SSTORE2 chunk addresses, joins them on read, and serves the result through ERC-5219 `request()` / `html()`. The owner can replace the list until `lock()`, which is meant to freeze the document forever. The contract holds no funds and makes no state-changing external calls; the value at risk is the integrity and availability of the front end that visitors load and then use with their wallets.

The code is small and careful, and most paths hold. The one material issue is that the "locked means frozen" guarantee rests on an assumption the contract does not enforce: that code at a `0x00`-prefixed address can never change. That is false for a contract that self-destructs in its own creation transaction (EIP-6780), and we reproduced a document swap after `lock()` against the deployed bytecode. The live chunks are not affected — they already hold permanent code — but any future `setChunks` + `lock` is.

**Severity counts:** 0 Critical · 0 High · 1 Medium · 6 Low · 6 Informational

| ID | Severity | Title |
|---|---|---|
| M-1 | Medium | A chunk that self-destructs in its creation transaction passes `_requireChunk`; the document can be emptied or swapped after `lock()` |
| L-1 | Low | While unlocked, the owner replaces the whole front end in one call, and `ChunksSet` does not say with what |
| L-2 | Low | `_raw()` re-copies the document for every chunk; no size bound; `lock()` can freeze a document no node will serve |
| L-3 | Low | `gzipped` is never compared with the stored bytes and is frozen by `lock()` |
| L-4 | Low | Renouncing or mis-transferring ownership before `lock()` freezes the document while `locked` stays false |
| L-5 | Low | `lock()` is not bound to the document the signers reviewed, and can be called again |
| L-6 | Low | Inherited payable ownership functions accept ETH that can never leave |
| I-1 | Informational | Constructor accepts a zero owner |
| I-2 | Informational | Ownership stays live after `lock()` |
| I-3 | Informational | Comments overstate what `_requireChunk` and `lock()` guarantee |
| I-4 | Informational | An unpublished app answers 200 with an empty body |
| I-5 | Informational | Bootstrap robustness: no error handler, late load events, `<noscript>` content activated |
| I-6 | Informational | Source is specific to mainnet / Cancun |

Severity is impact × likelihood. Confidence (0–100) is how sure we are that the behaviour exists as described; it is reported separately.

---

## Findings

### M-1 — A chunk that self-destructs in its creation transaction passes `_requireChunk`; the document can be emptied or swapped after `lock()`

**Severity:** Medium
**Confidence:** 95 (reproduced against the deployed runtime bytecode)
**Origin:** [phase1: general GEN-1, chain-specific CHAIN-1] — phase 2 did not report it; most phase-2 agents assumed the opposite
**Location:** `src/App.sol:136-148` (`_requireChunk`), `src/App.sol:119-127` (`lock`), `src/App.sol:153` (`_raw`)

`_requireChunk` looks at code size and byte 0 at the moment of the call:

```solidity
141            n := extcodesize(ptr)
142            extcodecopy(ptr, 0x00, 0x00, 0x01)
143            first := mload(0x00)
...
145        if (n == 0) revert CodelessChunk(ptr);
146        if (first[0] != 0x00) revert ForeignChunk(ptr);
147        if (n == 1) revert EmptyChunk(ptr);
```

The design reasons that a contract whose runtime code starts with `0x00` (`STOP`) can never execute, so it can never self-destruct, so its bytes are permanent. That covers runtime code only. A contract's **init code** can run `SELFDESTRUCT` (directly or through `DELEGATECALL`) and still return `0x00‖data` as runtime code. Under EIP-6780, a contract that self-destructs in the transaction that created it is deleted at the end of that transaction — but until then its code is in place and `EXTCODESIZE`/`EXTCODECOPY` see it. If the chunk is created with `CREATE2`, the same address can be deployed again later with different bytes.

So when chunk creation and `setChunks` (and optionally `lock`) run in one transaction, both checks pass on a pointer that will hold no code a moment later:

```solidity
122        for (uint256 i; i < n; ++i) {
123            _requireChunk(chunks[i]);
124        }
125        locked = true;
```

and the read path trusts the pointer with no re-check:

```solidity
153            out = bytes.concat(out, SSTORE2.read(chunks[i]));
```

**Exploit path walked (local anvil, the deployed `App` runtime bytecode copied in, owner slot set to a batching contract; our own helper contracts):**

1. Pointer `P` (CREATE2-predicted) has code size 0.
2. One transaction: factory deploys `P` — the init code delegatecalls a `SELFDESTRUCT` helper, then returns `0x00‖"<html>benign reviewed page</html>"` → `App.setChunks([P], false)` → `App.lock()`. Succeeds; code size seen inside the transaction is 34.
3. After the transaction: `locked = true`, `chunks(0) = P`, code size of `P` is 0. `html()` fails with out-of-gas for every caller (the case the `CodelessChunk` comment at `src/App.sol:31-32` describes).
4. Factory deploys `P` again with the same salt and a different payload. `html()` now returns `"<html>DIFFERENT page chosen after lock</html>"` while `locked()` is `true` and `setChunks` reverts `Locked()`.

Step 4 can be repeated only if the re-deployed chunk again self-destructs in its creation transaction; a re-deploy without it is final. Either way the party who controls the chunk factory, not `lock()`, decides the final document.

**Who can do it.** (a) The owner. The live owner is a multisig with a `batch` function, so "deploy chunks, `setChunks`, `lock`" in one transaction is a natural flow, and it lets the owner keep control of a front end that the chain reports as locked. (b) A chunk supplier other than the owner — the NatSpec at `src/App.sol:94-95` says chunks are written "by anyone" — when the owner's batch creates the chunks through that supplier's deployer in the same transaction. A chunk that already exists in an earlier transaction cannot be used this way, so an owner who lists pre-existing chunks from an EOA-style single call is safe.

**Why Medium.** The property that fails is the contract's main promise (invariants I-6 and E-1 below): after `lock()`, a visitor or marketplace reading `locked() == true` cannot rely on the page being fixed, and the page is what asks users to sign transactions. Likelihood is limited: it needs the owner's cooperation or a same-transaction deploy flow, the App holds no funds, and the two chunks live today are permanent.

**Fix.** The contract cannot tell, from inside a call, whether a pointer was created earlier in the same transaction. Two robust options:

- Have `App` write the chunks itself (`addChunk(bytes calldata data) onlyOwner` → `SSTORE2.write(data)`), so the init code is always Solady's and can never self-destruct. This also removes L-1's "address, not content" gap and I-3.
- Or store `ptr.codehash` for each chunk in `setChunks`, compare it in `lock()` and in `_raw()`, and revert on mismatch. A swap then becomes a visible failure instead of a silent change (it does not stop the document being emptied).

---

### L-1 — While unlocked, the owner replaces the whole front end in one call, and `ChunksSet` does not say with what

**Severity:** Low
**Confidence:** 90
**Origin:** [phase1: access-control AC-1] — phase 2 raised the event/identity part as a lead (`setChunks` weak-chunk-identity)
**Location:** `src/App.sol:97-107`, `src/App.sol:26`

```solidity
97     function setChunks(address[] calldata ptrs, bool gzipped_) external onlyOwner {
98         if (locked) revert Locked();
...
105        gzipped = gzipped_;
106        emit ChunksSet(ptrs.length, gzipped_);
```

`locked` is `false` on mainnet today. Until `lock()`, whoever controls the owner seat can point every visitor at a different page in one transaction — for a collection front end, that is a page that asks for signatures. That is the intended design, so this is a trust note, not a defect, but two details make it worse than it needs to be:

- `ChunksSet(uint256 count, bool gzipped)` carries neither the pointers nor a content hash. A monitor has to re-read `chunks(i)` and each chunk's code to learn what changed; a swap to a list of the same length looks identical in the log.
- An attacker who takes the owner seat can call `setChunks` and then `lock()`, making the malicious page permanent with no recovery path.

The owner is a 2-of-4 multisig, which is the right mitigation; we did not review the multisig.

**Fix.** Emit the pointer list or `keccak256` of the document in `ChunksSet`. Publish the intended time of `lock()`, and consider a delay between the last `setChunks` and `lock()` (see L-5) so a hostile set-and-lock cannot be done in one step.

---

### L-2 — `_raw()` re-copies the document for every chunk; no size bound; `lock()` can freeze a document no node will serve

**Severity:** Low
**Confidence:** 90 (measured)
**Origin:** [phase1: precision-math MATH-1, dos DOS-1/DOS-2, assembly ASM-1, general GEN-2] + [phase2: `_raw` quadratic-memory-read, `lock` unvalidated-freeze-state]
**Location:** `src/App.sol:150-155`, `src/App.sol:119-127`

```solidity
152        for (uint256 i; i < n; ++i) {
153            out = bytes.concat(out, SSTORE2.read(chunks[i]));
154        }
```

Each iteration allocates a new array holding everything read so far plus the next chunk, and the old copies are never freed. Memory use grows with the square of the chunk count, and EVM memory cost is itself quadratic. `html()` then adds a Base64 copy, a `string.concat` copy and the ABI return copy. Measured on a local copy of the deployed bytecode, `request([], [])` with *k* full 24,575-byte chunks:

| Chunks | Document | Gas, `gzipped = true` | Gas, `gzipped = false` |
|---|---|---|---|
| 2 | 49 KB | 2.98M | 0.13M |
| 8 | 197 KB | 17.8M | 3.4M |
| 12 | 295 KB | 38.8M | 12.5M |
| 14 | 344 KB | 55.0M | 21.1M |
| 16 | 393 KB | 76.3M | 33.4M |
| 24 | 590 KB | 238M | 141M |

Common RPC providers cap `eth_call` at 30M–50M gas, so a gzipped document stops being servable at roughly 260–330 KB of stored bytes. The write side has no matching limit: `setChunks` with 40 pointers costs about 0.6M gas and `lock()` with 24 chunks about 0.12M. The NatSpec admits the gap —

```solidity
117    ///      should not depend on a guarantee stated in another function. Not an `html()` call, which
118    ///      is unbounded gas and would fail for size rather than correctness.
```

— so an owner can publish, and then lock, a document that passes every check and that no gateway can read. Before lock this is recoverable with another `setChunks`; after lock it is permanent. The live document (30.7 KB, 1.85M gas) is far from the limit.

**Fix.** Build the document in one allocation:

```solidity
function _raw() internal view returns (bytes memory out) {
    uint256 n = chunks.length;
    uint256 total;
    for (uint256 i; i < n; ++i) total += chunks[i].code.length - 1;
    out = new bytes(total);
    uint256 off;
    for (uint256 i; i < n; ++i) {
        address p = chunks[i];
        uint256 len = p.code.length - 1;
        assembly { extcodecopy(p, add(add(out, 0x20), off), 1, len) }
        off += len;
    }
}
```

and add a `MAX_DOCUMENT_BYTES` check in `setChunks` and `lock()` sized to the gas ceiling you want to support.

---

### L-3 — `gzipped` is never compared with the stored bytes and is frozen by `lock()`

**Severity:** Low
**Confidence:** 90
**Origin:** [phase1: general GEN-3] + [phase2: `lock` unvalidated-freeze-state, 8 agents]
**Location:** `src/App.sol:105`, `src/App.sol:60`, `src/App.sol:119-127`

```solidity
60         if (!gzipped) return string(doc);
```

`gzipped_` is taken from calldata and stored. If it is `true` for plain HTML, the bootstrap's `DecompressionStream` rejects and the visitor sees a blank page titled "app". If it is `false` for gzip bytes, `request` returns binary with `Content-Type: text/html`. `lock()` re-checks the pointers but not the flag, so the mistake becomes permanent. Owner error is required; before lock it is fixed by another `setChunks`.

**Fix.** In `setChunks` and `lock()`, read the first two data bytes of chunk 0 (`extcodecopy(p, 0, 1, 2)`) and require `gzipped == (bytes2 == 0x1f8b)`.

---

### L-4 — Renouncing or mis-transferring ownership before `lock()` freezes the document while `locked` stays false

**Severity:** Low
**Confidence:** 90
**Origin:** [phase1: access-control AC-2, AC-3] + [phase2: `lock` renounce-leaves-unlocked-flag, `renounceOwnership` ownership-outlives-lock]
**Location:** `lib/solady/src/auth/Ownable.sol:174`, `lib/solady/src/auth/Ownable.sol:186`, inherited at `src/App.sol:15`

```solidity
174    function transferOwnership(address newOwner) public payable virtual onlyOwner {
186    function renounceOwnership() public payable virtual onlyOwner {
```

`App` inherits both unchanged. If the owner renounces, or transfers to an address nobody controls, while `locked == false`: nobody can call `setChunks` or `lock()` again, so the document can no longer be replaced by the owner, yet `locked()` returns `false` forever and no `AppLocked` event exists. Readers who use `locked()` as the signal get the wrong answer in the safe direction, and the document is left exposed to M-1 without the `lock()` re-check ever running. A one-step `transferOwnership` to a wrong address also loses the ability to fix L-2/L-3 mistakes. Solady's two-step handover (`requestOwnershipHandover` / `completeOwnershipHandover`) is available but not enforced.

**Fix.** Override `renounceOwnership` to revert unless `locked`, and either disable one-step `transferOwnership` or document that the handover flow must be used.

---

### L-5 — `lock()` is not bound to the document the signers reviewed, and can be called again

**Severity:** Low
**Confidence:** 85
**Origin:** [phase1: access-control AC-4, general GEN-4] + [phase2: `lock` missing-locked-guard, 3 agents]
**Location:** `src/App.sol:119-127`

```solidity
119    function lock() external onlyOwner {
120        uint256 n = chunks.length;
121        if (n == 0) revert EmptyDocument();
```

`lock()` takes no argument and freezes whatever `chunks`/`gzipped`/`version` hold when it executes. With a multisig owner, signatures for `lock()` and for a `setChunks` can be collected in parallel; if the `setChunks` executes first, the signers of `lock()` freeze a document they did not review. This is the same seam M-1 uses, without needing any trick.

Separately, `setChunks` and `setVersion` begin with `if (locked) revert Locked();` (`src/App.sol:98`, `src/App.sol:110`) and `lock()` does not. A second call succeeds and emits `AppLocked` again; no state changes, but indexers see a duplicate one-way event.

**Fix.** `function lock(bytes32 expectedHash)` that requires `keccak256(_raw()) == expectedHash` (or a hash of the pointer list, `gzipped` and `version`), and `if (locked) revert Locked();` as the first line.

---

### L-6 — Inherited payable ownership functions accept ETH that can never leave

**Severity:** Low
**Confidence:** 95
**Origin:** [phase1: access-control AC-6, general GEN-5] + [phase2: `requestOwnershipHandover` payable-eth-trapped]
**Location:** `lib/solady/src/auth/Ownable.sol:192`, `lib/solady/src/auth/Ownable.sol:208`, `lib/solady/src/auth/Ownable.sol:222` (also 174, 186)

```solidity
192    function requestOwnershipHandover() public payable virtual {
208    function cancelOwnershipHandover() public payable virtual {
```

Solady marks its ownership functions `payable` to save gas. `App` has no `receive`, no withdraw and no self-destruct, so ETH attached to any of the five calls is locked for good. Two of them are callable by anyone. Only the sender loses, and only by mistake. The App's balance is currently 0.

**Fix.** Override the five functions as non-payable, or add an owner-only sweep.

---

### I-1 — Constructor accepts a zero owner

**Severity:** Informational
**Confidence:** 95
**Origin:** [phase1: access-control AC-5]
**Location:** `src/App.sol:48-51`

```solidity
48     constructor(address owner_, string memory version_) {
49         _initializeOwner(owner_);
```

`owner_ == address(0)` deploys a contract that can never be published. Deploy-time only; the live contract is owned. Add a zero check.

### I-2 — Ownership stays live after `lock()`

**Severity:** Informational
**Confidence:** 95
**Origin:** [phase1: access-control AC-7] + [phase2: `renounceOwnership` ownership-outlives-lock]
**Location:** `src/App.sol:119-127`

After `lock()` every owner-gated function in `App` reverts or is a no-op, but the seat can still be transferred or handed over, and `lock()` can still emit (L-5). A changing `owner()` on a frozen contract can mislead observers into thinking control still exists. Consider renouncing inside `lock()`.

### I-3 — Comments overstate what `_requireChunk` and `lock()` guarantee

**Severity:** Informational
**Confidence:** 90
**Origin:** [phase1: assembly ASM-2, chain-specific CHAIN-2] + [phase2: `setChunks` weak-chunk-identity]
**Location:** `src/App.sol:34-39`, `src/App.sol:45`, `src/App.sol:115-118`

- `src/App.sol:45` says `lock()` checks again "because a pointer can be re-etched after it was accepted". The re-check only tests shape (size ≥ 2, byte 0 = `0x00`). It does not detect a pointer whose bytes changed, which is the case the comment names (M-1).
- `src/App.sol:38-39`: "a pointer that fails this check could never have been read correctly" — `SSTORE2.read` drops byte 0 whatever it is, so such a pointer reads without error; the check is a policy, not a necessity. The EIP-3541 sentence is also not retroactive (contracts deployed before London may begin with `0xef`); the check still rejects them.
- `src/App.sol:116`: "Re-checks that the document is readable" — it checks that each chunk is non-empty; size is deliberately not checked (L-2).
- The owner approves addresses, not bytes. A chunk deployed with CREATE3-style tooling has an address that does not depend on its data; verify chunk content, not only the address, before signing.

### I-4 — An unpublished app answers 200 with an empty body

**Severity:** Informational
**Confidence:** 95
**Origin:** [phase1: general GEN-6] + [phase2: `request` empty-document-200, 4 agents]
**Location:** `src/App.sol:86-91`

```solidity
91         return (200, html(), headers);
```

`setChunks` and `lock()` refuse an empty list, but the constructor leaves one. From deployment to the first `setChunks`, a root request returns `200` with an empty `text/html` body (and `gzipped` is `false`, so no wrapper). Not reachable on the live contract. Return 404 (or 503) when `chunks.length == 0`.

### I-5 — Bootstrap robustness: no error handler, late load events, `<noscript>` content activated

**Severity:** Informational
**Confidence:** 80
**Origin:** [phase2-only: `html` unhandled-bootstrap-rejection, missed-load-events, domparser-noscript-activation] — re-examined against the live document
**Location:** `src/App.sol:61-74`

```solidity
67             "const t=await new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'))).text();",
68             "const d=new DOMParser().parseFromString(t,'text/html');",
```

- The async function has no `catch`. A browser without `DecompressionStream`, or invalid gzip (L-3), yields a blank page and only a console error.
- The inflated scripts are inserted after an `await`, so `DOMContentLoaded` (and possibly `load`) of the outer page has already fired. A document script that waits for those events never runs.
- `DOMParser` parses with scripting disabled, so `<noscript>` content becomes real elements, and the loop at `src/App.sol:70-72` then turns any `<script>` inside it into a live one.

We checked the document currently served: it contains six inline, attribute-free scripts, no `<noscript>`, and no use of `DOMContentLoaded`, `load` or `readyState`. All three points are latent and matter only for future documents. Keep them in the publishing checklist, or add a `.catch` that writes a visible message.

### I-6 — Source is specific to mainnet / Cancun

**Severity:** Informational
**Confidence:** 85
**Origin:** [phase1: chain-specific CHAIN-3]
**Location:** `src/App.sol:140-144`

Compiled for `cancun` (PUSH0, MCOPY) and reliant on mainnet `EXTCODESIZE`/`EXTCODECOPY` semantics. Correct where it is deployed. If the same source is reused on another chain, re-check opcode support and code-size semantics first (zkSync-style chains differ), and note that M-1's mechanics depend on the chain's `SELFDESTRUCT` rules.

---

## Leads (below reporting confidence)

None. Every phase-2 lead was either confirmed and merged into a finding above or resolved against the live contract.

---

## Reconciliation

Phase 1: 6 checklist agents, 14 deduplicated findings. Phase 2: 12/12 attack agents returned (blind to phase 1), 0 findings above the 75 threshold, 11 leads.

**Overlap: 8 · Phase-1-only: 4 · Phase-2-only: 1 · Re-examined: 5 kept, 0 dropped (1 demoted in severity) · Coverage holes closed: 0 · Invariants: 9 answered (4 hold, 5 violated, 0 unverified)**

- Overlap (8): L-2, L-3, L-4, L-5, L-6, I-2, I-3, I-4.
- Phase-1-only (4): M-1, L-1, I-1, I-6. Re-examined: M-1 kept and reproduced; L-1 kept, demoted from Medium to Low (intended design, multisig owner); I-1 and I-6 kept.
- Phase-2-only (1): I-5, kept as Informational after checking the live document.
- Disagreement resolved: most phase-2 agents stated that a `0x00`-prefixed chunk cannot change "even in its creation transaction under EIP-6780". The reproduction in M-1 shows that statement is wrong; phase 1 was right.
- Phase-1 P1-5 and P1-6 are merged into L-4; P1-11 and P1-12 into I-3.

`Completeness: 7 unique (Contract, function) pairs raised, 7 covered.`
`Coverage: 8 entrypoints, 8 addressed. 14 threat rows, 14 answered. 9 inferred invariants, 9 answered. Holes closed this pass: 0.`

**Limits of this review.** The verified source ships without tests, and the pipeline does not execute target build or test tooling, so no coverage figure exists. The M-1 reproduction and the L-2 gas table were produced on a local node with the deployed runtime bytecode and our own helper contracts. The owner multisig, the served HTML/JS application and gateway behaviour were not audited.

---

## Access-Control Inventory

| Function | Caller | Guard | Effect | Result |
|---|---|---|---|---|
| `setChunks(address[],bool)` | owner | `onlyOwner`, `!locked`, non-empty, `_requireChunk` each | replaces `chunks`, sets `gzipped` | M-1, L-1, L-2, L-3 |
| `setVersion(string)` | owner | `onlyOwner`, `!locked` | sets `version` | examined, no issue |
| `lock()` | owner | `onlyOwner`, non-empty, `_requireChunk` each | sets `locked` | M-1, L-2, L-3, L-5 |
| `transferOwnership(address)` | owner | `onlyOwner`, non-zero | changes owner | L-4, L-6 |
| `renounceOwnership()` | owner | `onlyOwner` | owner → 0 | L-4, L-6 |
| `completeOwnershipHandover(address)` | owner | `onlyOwner`, live request | changes owner | examined, no issue (L-6 for ETH) |
| `requestOwnershipHandover()` | anyone | none | writes caller-keyed expiry (48h) | L-6; cannot take the seat without the owner |
| `cancelOwnershipHandover()` | anyone | none | clears caller-keyed expiry | L-6 |
| `html()`, `request()`, `resolveMode()`, `chunkCount()`, getters | anyone | view | none | L-2, I-4, I-5 |

No function is missing a guard, no guard can be bypassed, and there are no state-changing external calls, so there is no reentrancy surface. `ownershipHandoverExpiresAt` for the constructor-time owner is 0 on-chain.

## Threat Model

| # | Threat | Answer |
|---|---|---|
| T1 | Compromised or malicious owner replaces the front end while unlocked | L-1 |
| T2 | Chunk supplier changes bytes after acceptance or after lock | M-1 |
| T3 | `0x00`-prefixed contract that is not an SSTORE2 chunk gets listed | I-3 — owner must list it; reads as its code minus byte 0 |
| T4 | Reader makes reads fail for others | Holds — reads are views; no caller input reaches storage |
| T5 | Owner locks a wrong flag, wrong list or oversize document | L-2, L-3, L-5 |
| T6 | Handover request used to take the seat / ETH trapped | Seat: holds — completion is `onlyOwner`, slots are caller-keyed. ETH: L-6 |
| T7 | Zero owner at deployment | I-1 |
| T8 | Payload breaks out of the bootstrap's JS string | Holds — Base64 output is `A-Za-z0-9+/=` only; none of those ends a `"` string or a `<script>` |
| T9 | Gateway routing / header variance | Holds — `[]`, `[""]`, `["index.html"]` → 200, everything else → 404 (checked on-chain); only `Content-Type` is set |
| T10 | Reader before first publish | I-4 |
| T11 | Owner acts after lock | L-5 (repeat event), I-2 |
| T12 | Owner renounces before lock | L-4 |
| T13 | Gas ceiling on `setChunks` / `lock` loops | Holds — about 15k gas per pointer on write, 5k on lock; the read side binds first (L-2) |
| T14 | `_requireChunk` scratch-space read tests the wrong byte | Holds — one byte copied to `0x00`, `first[0]` is that byte; a codeless pointer is rejected by the size test first |

## Invariant Verification

| ID | Property | Enforced on-chain | Verdict |
|---|---|---|---|
| I-1 | `locked` only moves false → true | Yes | Holds — single write at `src/App.sol:125` |
| I-2 | No write to `chunks`, `gzipped`, `version` while locked | Yes | Holds — guards at `src/App.sol:98` and `src/App.sol:110` |
| I-3 | `chunks.length ≥ 1` after any `setChunks` or `lock` | Yes | Holds — `src/App.sol:99`, `src/App.sol:121` |
| I-4 | `chunks.length ≥ 1` at all times | No | Violated → I-4 (empty between constructor and first `setChunks`) |
| I-5 | Every pointer had size ≥ 2 and byte 0 = `0x00` when accepted and when locked | Yes | Holds — at check time only |
| I-6 | Code at every stored pointer is unchanged at read time | No | Violated → M-1 |
| I-7 | `gzipped` matches the stored bytes | No | Violated → L-3 |
| I-8 | The stored document is small enough to serve | No | Violated → L-2 |
| E-1 | After `lock`, `html()` returns the same bytes forever | No | Violated → M-1 (depends on I-6) |

---

*This review was performed by an AI pipeline. It cannot prove the absence of vulnerabilities and gives no guarantee of security. Independent review, monitoring of `ChunksSet` / `AppLocked` / ownership events, and a bug bounty are recommended.*
