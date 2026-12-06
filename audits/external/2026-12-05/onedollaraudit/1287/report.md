# Security Audit — State (ERC-721 core of the state-collection NFT)

**Job:** LeftClaw #1287 · **Date:** 2026-12-06 · **Method:** deep-audit v3 (x-ray pre-scan → context → ethskills breadth → pashov V4 depth, blind → reconciliation + coverage gate)

## Audit target

- **On-chain source:** `State` at `0xF5F6a788a50D74BE48adc76102Cd63F5581Cf289`, Ethereum mainnet (chain id 1). Source taken from Sourcify, **exact match** (`src/State.sol:State`, solc 0.8.26+commit.8a97fa7a, via-IR, optimizer 1000 runs, evm `cancun`). Deployed in tx `0xc335594010635dd58c1ebcf157f37cb6a79beeefee46255283eea84002be974b`, block 26566969.
- **In scope:** `src/State.sol` (323 lines) and `src/lib/Design.sol` (104 lines) — 292 nSLOC.
- **Read as context, not audited:** Solady 0.1.26 `ERC721.sol`, `Ownable.sol`, `SafeTransferLib.sol` (compiled in), `src/interfaces/IWardRenderer.sol`. The renderer `0x6263A9276Ce0477b4b47c225C876a70De620d376` is a separate job and is not audited here.
- **No git repository** was supplied; there is no commit to pin. All `State.sol:N` / `Design.sol:N` citations refer to the Sourcify files for the address above.
- **Policy notes:** the target code was not compiled or executed (audit policy); coverage metrics are therefore unavailable. The source comments cite `docs/encoding-spec.md` and `RUNBOOK.md`; neither is part of the verified source, so claims that rest on them could not be checked.

**Live state read at block 26567449** (`cast call`, public RPC):

| Item | Value |
|---|---|
| `owner()` | `0x00c0e88778E3e3d17AcaaBC7550deC7Ab61F3790` — 45-byte minimal-proxy clone of `0xd54c…4fb0` (Sourcify: `src/Multisig.sol:Multisig`) |
| `payee()` | `0xB611Ff193DA8Fa9391C0A3DAa29C3c9a0F4D5199` — 45-byte minimal-proxy clone of `0xc4ed…cb0a` (Sourcify exact match: `src/Distribution.sol:Distribution`) |
| `renderer()` | `0x6263A9276Ce0477b4b47c225C876a70De620d376` (20,902 bytes of code) |
| `rendererLocked` / `payeeLocked` | **false / false** |
| `totalMinted` / `burned` | 2 / 0 |
| ETH balance | 0.005 ETH |
| `withdraw()` simulation | succeeds (37,459 gas) |
| `tokenURI(1)` | returns (≈449k gas) |

## Summary

`State` is a small, carefully written, non-upgradeable ERC-721. No path was found that lets an unprivileged caller take ETH, mint without paying, exceed the 256 supply or a wing cap, move or burn another holder's token, or corrupt the packed storage. The bit packing (design word, record, 9-bit wing counters, Solady aux and extraData) was checked by eight independent agents and holds for every reachable state.

The findings are about what the two one-way locks do and do not guarantee, and about the push-only withdrawal:

- `lockPayee()` makes the payee permanent without proving it can receive ETH, and `withdraw()` has no second route.
- `lockRenderer()` freezes the renderer *address*; its two code checks do not freeze the renderer's *behaviour*.

**Both locks are still open on the live contract**, so the two Medium findings can be fully mitigated by procedure before the locks are called (see "Before you lock" at the end of the findings).

**Severity counts:** 0 Critical · 0 High · 2 Medium · 7 Low · 12 Informational

**Reconciliation:** Overlap: 7 · Phase-1-only: 14 · Phase-2-only: 0 · Re-examined leads kept: 14, demoted: 1 · Coverage holes closed: 0 · Invariants: 20 answered (15 hold, 5 violated, 0 unverified). Reporting floor: Low and above are findings; anything below confidence 50 would be listed as a lead (none remained).

`Completeness: 21 unique (Contract, function) across both phases, 21 covered.`
`Coverage: 18 entrypoints, 18 addressed. 19 threat rows, 19 answered. 20 inferred invariants, 20 answered. Holes closed this pass: 0.`

**Pipeline:** phase 0a x-ray (in orchestrator); phase 0 — 3 context agents; phase 1 — 6 checklist agents (general, precision-math, erc721, dos, access-control, assembly); phase 2 — 12 of 12 attack agents returned on the first attempt (math-precision, access-control, economic-security, execution-trace, invariant, periphery, first-principles, asymmetry, boundary, numerical-gap, trust-gap, flow-gap), one pass, blind to phase 1.

| # | Severity | Title | Confidence | Origin |
|---|---|---|---|---|
| M-1 | Medium | `lockPayee()` can make an undeliverable payee permanent; `withdraw()` has no second route | 80 | both |
| M-2 | Medium | `lockRenderer()` freezes the renderer address, not its behaviour | 85 | both |
| L-1 | Low | `lockRenderer()` does not check that the renderer answers `tokenURI` | 80 | phase 1 |
| L-2 | Low | Owner can set and lock payee and renderer with no delay; both locks are open today | 70 | phase 1 |
| L-3 | Low | Ownership can be given up while the locks are open | 75 | phase 1 |
| L-4 | Low | EIP-4906 is advertised but no event is emitted when a renderer input changes | 75 | both |
| L-5 | Low | Mint ordering: last wing slot can be taken, designs copied, wings bought out and burned shut | 80 | both |
| L-6 | Low | Anyone can push the balance to the old payee just before `setPayee` | 60 | phase 1 |
| L-7 | Low | `mintCount()` returns 0 for an address that mints all 256 wards | 90 | both |
| I-1 … I-12 | Informational | see below | — | — |

---

## Findings

### M-1 — `lockPayee()` can make an undeliverable payee permanent; `withdraw()` has no second route

**Severity:** Medium
**Confidence:** 80 · **Origin:** [both] — phase 1: dos, general, access-control, assembly · phase 2: agents 3, 5, 7, 8, 12
**Location:** `State.sol:299-317` (`lockPayee`, `_checkPayee`, `withdraw`), `State.sol:292-297` (`setPayee`)

The only way ETH leaves the contract is a push of the whole balance to `payee`, which reverts if the call fails:

```solidity
// State.sol:315-317
function withdraw() external {
    SafeTransferLib.safeTransferETH(payee, address(this).balance);
}
```

The only on-chain constraint on the payee, at set time and at lock time, is:

```solidity
// State.sol:310-312
function _checkPayee(address p) internal view {
    if (p == address(0) || p == address(this)) revert InvalidPayee();
}
```

```solidity
// State.sol:299-303
function lockPayee() external onlyOwner {
    _checkPayee(payee);
    payeeLocked = true;
    emit PayeeLocked();
}
```

The comment at `State.sol:305-309` says these are "the two values `withdraw()` provably cannot deliver to" and leaves everything else to an off-chain runbook. Two more classes pass the check:

1. **A payee that reverts on plain ETH** — a contract with no payable `receive`/fallback, a contract whose receive path depends on its own state, or an EIP-7702 account that later delegates to rejecting code. `withdraw()` then reverts with `ETHTransferFailed()` for every caller.
2. **A payee that accepts ETH and cannot spend it** — a precompile that accepts empty calldata (for example the identity precompile `0x04`) or a mistyped address with no code. The call succeeds and the balance is gone, which is the same outcome the comment gives as the reason for rejecting `address(0)`.

**Walk-through (class 1):** owner calls `setPayee(P)` where `P` rejects plain ETH → `_checkPayee` passes → owner calls `lockPayee()` → `payeeLocked = true` → `withdraw()` reverts → `setPayee` reverts `Locked()` (`State.sol:293`) → no other function sends ETH. Minting continues, so the stranded balance grows to the full primary revenue (256 × 0.005 = 1.28 ETH) plus any ETH sent to the inherited payable functions. The same permanent state is reached without the lock if ownership is renounced (L-3).

**Why Medium and not higher:** the loss is the project's own proceeds, it is bounded, and it needs an owner action (or a later change in the payee's behaviour). No holder funds are at risk.

**Live status:** not triggered. `payeeLocked` is false, and a `withdraw()` simulation at block 26567449 succeeds. The live payee is a clone of a `Distribution` contract, so deliverability depends on that contract's code and state — which this audit did not review.

**Recommendation.** The deployed contract cannot be changed, so:
- Before `lockPayee()`: send a real `withdraw()` to the final payee and confirm the ETH arrives and can be moved on; confirm the `Distribution` implementation has no state in which a plain ETH receive reverts.
- For a redeploy, make the lock prove deliverability and control on-chain:

```solidity
function lockPayee() external {
    if (msg.sender != payee) revert Unauthorized();            // payee proves control
    SafeTransferLib.safeTransferETH(payee, address(this).balance); // and proves it can receive
    payeeLocked = true;
    emit PayeeLocked();
}
```

and reject `uint160(p) <= 0xffff` in `_checkPayee`, or use `SafeTransferLib.forceSafeTransferETH` in `withdraw()` so a rejecting payee cannot block the push.

---

### M-2 — `lockRenderer()` freezes the renderer address, not its behaviour

**Severity:** Medium
**Confidence:** 85 · **Origin:** [both] — phase 1: assembly, general, erc721, access-control, dos · phase 2: agents 2, 4, 5, 6, 7, 8, 11, 12
**Location:** `State.sol:264-284` (`lockRenderer`), `State.sol:103-107` (`tokenURI`)

The NatSpec states what the lock is for:

```solidity
// State.sol:264-266
/// @dev Each check guards what the lock makes permanent. A renderer with no code makes every
///      `tokenURI` revert for good, and code that begins `0xef` is an EIP-7702 delegation, which
///      its key holder can re-point after the lock; EIP-3541 means no contract's code begins so.
```

The code checks the renderer's code size and first byte, once:

```solidity
// State.sol:274-282
assembly {
    n := extcodesize(r)
    extcodecopy(r, 0x00, 0x00, 0x01)
    first := mload(0x00)
}
if (n == 0) revert NoRenderer();
if (first[0] == 0xef) revert DelegatedRenderer();
if (bytes(_contractURI).length == 0) revert NoContractURI();
rendererLocked = true;
```

(The assembly itself is correct: only `first[0]`, the one byte `extcodecopy` wrote, is read.)

The 7702 rejection shows the intent — after the lock nobody should be able to re-point the renderer. These shapes pass both checks and can still be re-pointed:

| Renderer shape | Passes? | Changeable after lock by |
|---|---|---|
| Upgradeable proxy (ERC-1967 / UUPS / beacon) | yes (first byte `0x60` / `0x36`) | proxy admin |
| Contract with owner-settable storage, or that calls another mutable contract | yes | that contract's owner |
| Contract that forwards to a 7702-delegated account | yes | the key holder — the exact case line 280 rejects, one hop away |
| Contract created, locked and self-destructed **in one transaction**, then redeployed by a CREATE2 factory | yes | the factory owner |

**Walk-through (proxy):** owner calls `setRenderer(P)` with `P` an upgradeable proxy → `lockRenderer()` passes → `RendererLocked` is emitted → proxy admin upgrades `P` → `tokenURI` (`State.sol:106`) returns the new implementation's output for all 256 tokens while `rendererLocked == true`. No EIP-4906 event accompanies the change.

**Walk-through (same-transaction destroy):** EIP-6780 (Cancun) still deletes an account that self-destructs in the transaction that created it. A batching owner (the live owner is a contract) does: factory `CREATE2` → `R`; `setRenderer(R)`; `lockRenderer()` (code size > 0, first byte ≠ `0xef`); `R.selfdestruct()`. At the end of the transaction `R` has no code — the state the `n == 0` check exists to exclude — and the factory can later deploy different code at the same address.

**Why Medium:** it defeats the guarantee holders are meant to read from `RendererLocked`, but it needs the owner to choose such a renderer; no ETH is at risk.

**Live status:** not triggered — `rendererLocked` is false. As supporting evidence only (the renderer is out of scope and is audited under a separate job): the EIP-1967 implementation slot and slot 0 of the live renderer are zero, and a linear disassembly of its 20,902 bytes shows no `SSTORE`, `CALL`, `STATICCALL`, `DELEGATECALL` or `SELFDESTRUCT` opcode. That is a heuristic (code and data are mixed), not a proof.

**Recommendation.**
- Before `lockRenderer()` on the live contract: confirm from the renderer's verified source that it is not a proxy, writes no storage, makes no external calls and cannot self-destruct; publish its `extcodehash` alongside the lock transaction; do not deploy and lock in the same transaction.
- For a redeploy, record the code hash at lock time and correct the NatSpec to say what is actually fixed:

```solidity
bytes32 public rendererCodehash;
// in lockRenderer(), after the checks:
rendererCodehash = r.codehash;
emit RendererLocked(r, rendererCodehash);
// in tokenURI():
if (rendererLocked && address(renderer).codehash != rendererCodehash) revert RendererChanged();
```

This catches the destroy-and-redeploy path and makes the lock verifiable off-chain; no on-chain check can prove a renderer has no mutable dependency.

---

### L-1 — `lockRenderer()` does not check that the renderer answers `tokenURI`

**Severity:** Low
**Confidence:** 80 · **Origin:** [phase1: assembly, general, dos]
**Location:** `State.sol:256-262` (`setRenderer`), `State.sol:279-282`

`setRenderer` accepts any address (`State.sol:258`: `renderer = IWardRenderer(r);`), and the lock requires only non-empty code that does not start with `0xef`. Any unrelated contract passes — `address(this)`, the payee clone, a token. `renderer.tokenURI(...)` at `State.sol:106` then reverts for every id, and after the lock there is no repair. The comment at `State.sol:264-265` treats "has code" as the condition that prevents a permanently reverting `tokenURI`; it is necessary, not sufficient.

**Proof of concept:** `setRenderer(address(state))` by mistake → `lockRenderer()` succeeds → `tokenURI(1)` reverts forever (State has no `tokenURI(uint256,uint256,uint96)` selector).

**Recommendation:** before locking, call `tokenURI` for a live id through `State` and check the output. In a redeploy, make the lock do it — call `renderer.tokenURI(id, _record[id], _getExtraData(id))` for an id known to exist and require a non-empty result — and reject an address without code in `setRenderer`.

---

### L-2 — Owner can set and lock payee and renderer with no delay; both locks are open today

**Severity:** Low
**Confidence:** 70 · **Origin:** [phase1: access-control] (rated Medium by the checklist agent; lowered at reconciliation — it is a centralisation property with no unprivileged path)
**Location:** `State.sol:256-303`

`setRenderer`, `setContractURI`, `setPayee`, `lockRenderer` and `lockPayee` all take effect at once, and a setter and its lock can be batched. Whoever controls the owner account at any moment can therefore make an arbitrary payee and renderer **permanent** in one transaction:

```solidity
// State.sol:292-296
function setPayee(address p) external onlyOwner {
    if (payeeLocked) revert Locked();
    _checkPayee(p);
    payee = p;
    emit PayeeSet(p);
```

Exposure while the locks are open: the current balance and every future mint fee (254 × 0.005 ETH remain) via the payee; the metadata of every token via the renderer and `contractURI`. The owner cannot mint for free, move or burn holders' tokens, or take ETH except by naming the payee.

**Context:** the live owner is a clone of a `Multisig` contract, which lowers the practical risk; its signer set and threshold were not reviewed.

**Recommendation:** lock both as soon as the configuration is final (after the checks in M-1, M-2, L-1). For a redeploy, add an announce-then-lock delay so one transaction cannot make a new value permanent.

---

### L-3 — Ownership can be given up while the locks are open

**Severity:** Low
**Confidence:** 75 · **Origin:** [phase1: access-control, general]
**Location:** `State.sol:87-92` (constructor); inherited Solady `transferOwnership` / `renounceOwnership` (`Ownable.sol:174-188`)

```solidity
// State.sol:87-89
constructor(address payee_, address owner_) {
    _initializeOwner(owner_);
    _checkPayee(payee_);
```

`payee_` is validated; `owner_` is not, and Solady's `_initializeOwner` accepts zero. `transferOwnership` is one-step (a wrong address takes effect at once) and `renounceOwnership` is not overridden. None of these looks at the lock flags. With no owner:

- `renderer`, `_contractURI` and `payee` are frozen at whatever they are, **without** the `lockRenderer` checks having run — an empty `contractURI` stays empty, the outcome `State.sol:281` exists to prevent;
- `rendererLocked` / `payeeLocked` still read `false`, and `RendererLocked` / `PayeeLocked` are never emitted, so integrators are told the configuration is mutable when it is not;
- if the payee later rejects ETH, M-1 becomes permanent with no lock call.

The deployed contract has a non-zero owner, so the constructor case is latent.

**Recommendation:** call both locks before any renounce; use the 48-hour handover (`requestOwnershipHandover` → `completeOwnershipHandover`) rather than `transferOwnership`. In a redeploy, reject a zero `owner_` and override `renounceOwnership` to require both locks.

---

### L-4 — EIP-4906 is advertised but no event is emitted when a renderer input changes

**Severity:** Low
**Confidence:** 75 · **Origin:** [both] — phase 1: erc721, general · phase 2: agents 4, 11, 12
**Location:** `State.sol:200-208` (`_afterTokenTransfer`), `State.sol:106`, `State.sol:261`, `State.sol:321`

```solidity
// State.sol:205
_setExtraData(id, (_getExtraData(id) & 0xFFFFFFFF) | (bn << 32)); // keep admitted, bump lastTransfer
// State.sol:106
return renderer.tokenURI(id, _record[id], _getExtraData(id));
// State.sol:261
if (totalMinted != 0) emit BatchMetadataUpdate(1, totalMinted);
// State.sol:321
return id == 0x49064906 || super.supportsInterface(id); // EIP-4906 + 721/165/Metadata
```

Every transfer rewrites `lastTransferBlock`, which is one of the three renderer inputs, but the only EIP-4906 emission is in `setRenderer`. Solady allows `from == to`, so a holder (or approved address) can reset the field at will with a self-transfer. If a renderer draws anything from `lastTransferBlock`, marketplaces that rely on 4906 serve stale metadata after each transfer, and holders can reset that trait for the price of a transaction.

**Live status:** checked directly — calling the live renderer's `tokenURI(1, record, extra)` with `lastTransferBlock` changed returns byte-identical output, so the current renderer ignores the field and there is no impact today. The finding stands for any renderer set before the lock.

**Recommendation:** keep `lastTransferBlock` out of rendered output in any renderer that will be locked (or document that it is in). In a redeploy, declare `event MetadataUpdate(uint256 _tokenId);` and emit it in the non-mint, non-burn branch of the hook.

---

### L-5 — Mint ordering: last wing slot can be taken, designs copied, wings bought out and burned shut

**Severity:** Low
**Confidence:** 80 · **Origin:** [both] — phase 1: dos, erc721 · phase 2: agent 3
**Location:** `State.sol:162-164` (`validate`), `State.sol:175-188` (`mint`), `State.sol:144-145` (caps)

```solidity
// State.sol:163-164
if (totalMinted >= MAX) return E_SOLD_OUT;
if (admittedCount >= cap) return E_WING_FULL;
```

`mint` has no reservation, no commit step, no per-address limit and no record of used designs; wing counters only increase (`State.sol:185`) and burning does not reopen a slot (`State.sol:190`). Consequences, all at full mint price to the actor:

- **Slot race:** with RIM at 9 of 10, a second transaction that lands first takes the slot; the victim's mint reverts `Invalid(2)` and they lose gas only (the fee is returned by the revert).
- **Design copying:** an observer can mint the identical 64-bit design before or after the original minter; the records differ only in minter and index.
- **Closing a wing:** SUNKEN or RIM can be filled for at most 0.05 ETH and the tokens burned; the wing stays closed for good and the collection is permanently smaller.

**Recommendation:** not fixable on the deployed contract. Tell minters to use a private relay for contested slots, and state in the documentation that designs are not unique and that burning does not reopen a wing. For a redeploy consider a used-design mapping or commit–reveal.

---

### L-6 — Anyone can push the balance to the old payee just before `setPayee`

**Severity:** Low
**Confidence:** 60 · **Origin:** [phase1: dos, access-control]
**Location:** `State.sol:315-317`, `State.sol:292-297`

`withdraw()` is permissionless and always pays the current `payee`. When the owner rotates the payee because the old one is compromised or deprecated, any observer can call `withdraw()` first and send the accumulated balance to the old address; "change payee, then pay out" cannot be made atomic from the owner's side. The holder of a compromised payee could call `withdraw()` at any time anyway, so the added exposure is the balance that accrues between the decision to rotate and the `setPayee` transaction.

**Recommendation:** send a payee rotation through a private relay, or accept and document that the current payee is entitled to the balance at all times.

---

### L-7 — `mintCount()` returns 0 for an address that mints all 256 wards

**Severity:** Low
**Confidence:** 90 · **Origin:** [both] — phase 1: precision-math, general, erc721 · phase 2: agents 1, 5, 6, 7, 8, 9, 10 (the one phase-2 finding, confidence 75)
**Location:** `State.sol:224-226`, `State.sol:182-183`

```solidity
// State.sol:182-183
uint8 idx = uint8(_getAux(msg.sender)); // this minter's nth ward, 0-based
_setAux(msg.sender, uint224(idx) + 1); // written into the balance slot by the same mint
// State.sol:224-226
function mintCount(address m) external view returns (uint8) {
    return uint8(_getAux(m));
}
```

The wing caps sum to 256, so one address can mint the whole collection. Its 256th mint reads `idx = 255` and stores aux = 256; `mintCount` then returns `uint8(256) = 0`, against its NatSpec ("How many wards this address has minted"). **No salt repeats:** indices 0..255 are each used once, and a 257th mint is impossible (`State.sol:163`). The write path is correct only because `MAX == 256` equals the `uint8` range exactly; nothing in the code ties the two together. Impact is limited to off-chain readers of the view.

**Fix** (phase 2, verbatim):

```diff
-    function mintCount(address m) external view returns (uint8) {
-        return uint8(_getAux(m));
+    function mintCount(address m) external view returns (uint16) {
+        return uint16(_getAux(m));
```

On the deployed contract: have the dapp count `Admitted` events for the minter instead of relying on `mintCount` at the 256 boundary.

---

### Before you lock — operational checklist (addresses M-1, M-2, L-1, L-2, L-3)

1. Renderer: verify from source that it is not a proxy, writes no storage, makes no external calls, cannot self-destruct; publish its code hash. Deploy and lock in **separate** transactions.
2. Call `tokenURI` for a live id through `State` and inspect the output; confirm `contractURI()` is final.
3. Payee: run a real `withdraw()` and confirm the ETH arrives and can be moved on; confirm the payee has no state in which a plain ETH receive reverts.
4. Call `lockRenderer()` and `lockPayee()`; only then consider renouncing or handing over ownership (handover, not `transferOwnership`).

---

## Informational

**I-1 — Views disagree on burned ids.** **Severity:** Informational · [both: general, erc721 · agents 5, 6, 8, 10]. `burn` never clears `_record[id]`, and the hook writes the burn block into the ownerless slot (`State.sol:205`). `record(id)` (`State.sol:219-221`) and `extra(id)` (`State.sol:228-230`) return that residue; `dump()` returns zeros for the same id (`State.sol:241`, and its NatSpec at `State.sol:232`: "Zero record / zero owner for a burned id"); `tokenURI` reverts. A reader using `record(id) != 0` as an existence test treats burned wards as live. Document the residue as intended provenance, or gate the getters on `_exists`.

**I-2 — Overloaded return codes and sentinel.** **Severity:** Informational · [phase1: general, erc721]. `E_SCALE_MAX` is returned both for the global field range (`State.sol:160`, `s > 26`) and for the per-wing bound (`State.sol:166`), so a dapp cannot tell them apart. `minS`/`maxS` use `0` for "unbounded" (`State.sol:165-166`) although 0 is a legal raw scale; no current wing needs a bound of 0.

**I-3 — Stray ETH goes to the payee.** **Severity:** Informational · [phase1: general, access-control]. Nine inherited Solady functions (`approve`, `transferFrom`, both `safeTransferFrom`, and the five Ownable functions) are `payable` with no value check; `withdraw()` sends `address(this).balance`. ETH attached by mistake cannot be refunded and is swept to the payee. No invariant depends on the balance, so forced ETH is harmless. Related: anyone can call `requestOwnershipHandover()`; it writes only the caller's slot and completion is owner-only, so the only risk is the owner completing a request they did not verify.

**I-4 — The `0xef` test is tied to current fork rules.** **Severity:** Informational · [phase1: dos, general, assembly]. `State.sol:280` equates "first byte `0xef`" with "EIP-7702 delegation". A future `0xEF`-prefixed code format would be rejected with a misleading `DelegatedRenderer` error. The failure direction is safe (false reject, never false accept). A stricter test is `n == 23` and prefix `0xef0100`.

**I-5 — Both lock functions can be called again.** **Severity:** Informational · [phase1: access-control]. Neither `lockRenderer` (`State.sol:269`) nor `lockPayee` (`State.sol:299`) checks its own flag, so each re-emits its event when called again. No state impact; indexers that treat the event as a one-time transition may be confused.

**I-6 — An approved address or operator can burn.** **Severity:** Informational · [phase1: access-control, erc721]. `burn` (`State.sol:191-193`) passes `msg.sender` to Solady `_burn`, which accepts the owner, the per-token approved address or an operator — as the NatSpec says. Holders should know that a marketplace approval also grants the power to destroy the ward, and that a burn permanently consumes its wing slot.

**I-7 — Block stamps are truncated to `uint32`.** **Severity:** Informational · [phase1: precision-math]. `State.sol:201`: `uint96 bn = uint96(uint32(block.number));`. Wraps at block 2³² (about 1,600 years away at 12 s blocks). extraData has 32 unused bits.

**I-8 — `Design.design()` reads 63 bits; `pack` writes 64.** **Severity:** Informational · [phase1: precision-math]. `Design.sol:64` masks with `0x7FFFFFFFFFFFFFFF` while `Design.sol:82` stores the full `uint64`. Lossless for stored records because `validate` rejects bit 63 (`State.sol:152`), but the accessors, described as "the single source of truth for the renderer and the dapp", do not clamp or reject unvalidated words.

**I-9 — `dump()` comment understates the return size.** **Severity:** Informational · [phase1: dos]. `State.sol:233` says "8 KB of records"; the three arrays together are about 24.6 KB at 256 tokens. The loop is hard-bounded and makes no external call; no DoS.

**I-10 — Integration notes.** **Severity:** Informational · [phase1: erc721]. `mint` uses `_mint`, not `_safeMint` (`State.sol:186`): a contract minter gets no receiver check, and in exchange `mint` has no external call and no reentrancy surface. `totalSupply()` (`State.sol:215-217`) is `totalMinted - burned` and is not an id bound once anything is burned; enumerate with `totalMinted` or `dump()`.

**I-11 — The "hand" is chosen by the minter.** **Severity:** Informational · [both: erc721 · agent 3]. `Design.salt` (`Design.sol:101-103`) is `keccak256(abi.encodePacked(m, idx))`; both inputs are known before the mint and the interface offers `preview`, so a minter can try addresses until the hand suits. `grid` (28 bits) is unvalidated and `light` is constrained only in RIM. Intended by design as far as the interface shows; it means the salt is not a source of scarcity.

**I-12 — Floating pragma.** **Severity:** Informational · [phase1: general]. `State.sol:2` and `Design.sol:2` use `pragma solidity ^0.8.26;`. The deployed build is pinned to 0.8.26.

## Leads (confidence below 50)

None. Phase 2 raised nine leads; each matches a finding above (M-1, M-2, L-4, L-5, L-7, I-1, I-11) and was confirmed by the reconciliation re-read.

---

## What was checked and found sound

- **Mint accounting.** Exact fee (`State.sol:176`); `validate` runs in the same call; `totalMinted ≤ 256`; each 9-bit wing counter stays ≤ 40 so no carry; caps sum to exactly 256.
- **Packing.** Design fields are contiguous and non-overlapping (64 bits); `Design.pack` fields do not overlap; `_setAux` before `_mint` writes disjoint bits of the same slot; extraData bits 64..95 stay zero and the admitted block is preserved on transfer and burn.
- **Burn.** Authorisation is Solady's owner/approved/operator check with a non-zero `by`; `burned` moves only from `_burn`, so `totalSupply()` cannot underflow. The Solady line numbers cited in the comment at `State.sol:195-199` match the vendored file.
- **Reentrancy.** `mint` makes no external call; `withdraw` writes no state (a nested call sends 0); safe-transfer callbacks run after all state is written.
- **Access control.** All five owner functions carry `onlyOwner`; each lock flag has one writer and no reverse path; no unguarded function writes `renderer`, `_contractURI`, `payee` or the flags.
- **Assembly.** The single block in `lockRenderer` uses scratch memory only and reads only the byte it wrote.

---

## Access-Control Inventory

18 state-changing entry points: 8 declared in `State.sol`, 10 inherited. Reconciled against the grep-verified x-ray list (18 = 18).

| Function | Guard | Who | Writes | Value | Result |
|---|---|---|---|---|---|
| `mint(uint64)` | exact `FEE`; `validate == OK` | anyone | `totalMinted`, aux, `_record`, `_admitted`, ownership, extraData | ETH in | L-5, L-7 |
| `burn(uint256)` | owner / approved / operator | holder side | ownership, approval, balance, extraData, `burned` | — | I-1, I-6 |
| `withdraw()` | none | anyone | none | ETH out → `payee` | M-1, L-6 |
| `setRenderer(address)` | `onlyOwner`, not locked | owner | `renderer` | — | L-1, L-2 |
| `lockRenderer()` | `onlyOwner`; code size, first byte, URI | owner | `rendererLocked` | — | M-2, L-1, I-4, I-5 |
| `setContractURI(string)` | `onlyOwner`, not locked | owner | `_contractURI` | — | L-2 |
| `setPayee(address)` | `onlyOwner`, not locked, `_checkPayee` | owner | `payee` | redirects ETH | M-1, L-2, L-6 |
| `lockPayee()` | `onlyOwner`, `_checkPayee` | owner | `payeeLocked` | — | M-1, I-5 |
| `approve` (payable) | owner / operator | holder side | approval | payable | examined, no issue (I-3 note) |
| `setApprovalForAll` | none (caller's own key) | anyone | operator slot | — | examined, no issue |
| `transferFrom` (payable) | owner / approved / operator | holder side | ownership, balances, extraData | payable | L-4 |
| `safeTransferFrom` ×2 (payable) | as above + receiver callback | holder side | as above | payable | examined, no issue (callback after state) |
| `transferOwnership` (payable) | `onlyOwner`, non-zero | owner | owner slot | payable | L-3 |
| `renounceOwnership` (payable) | `onlyOwner` | owner | owner slot = 0 | payable | L-3 |
| `requestOwnershipHandover` / `cancelOwnershipHandover` (payable) | none (caller's own slot) | anyone | handover expiry | payable | examined, no issue (I-3 note) |
| `completeOwnershipHandover` (payable) | `onlyOwner`, unexpired request | owner | owner slot | payable | examined, no issue |

**Roles.** *Owner* — one address (Solady `Ownable`), set in the constructor unchecked; one-step transfer, renounce, or 48-hour handover; no timelock in code; unlocks the five setters/locks and three ownership functions; has no mint, token-move or direct ETH function. *Payee* — passive recipient, `∉ {0, this}`. *Renderer* — external view target. *Token roles* — owner, per-token approved, operator (Solady); approved and operator may burn.

## Threat Model

| ID | Actor → reach | Must hold | Answer |
|---|---|---|---|
| T1 | anyone → `mint` without paying / past caps | fee equality, supply and wing bounds | invariant holds — `State.sol:176`, `:163-164` |
| T2 | anyone → crafted design word | record fields do not overlap | invariant holds — bit 63 rejected, `pack` layout disjoint |
| T3 | mempool observer → pending mint | (none enforced) | addressed by L-5 |
| T4 | single minter → repeated salt / wrong count | `(minter, mintIndex)` unique | salt holds; view wrong — L-7 |
| T5 | anyone → `withdraw` | ETH only to `payee` | invariant holds; timing — L-6 |
| T6 | payee code → re-entry | no state after the call | invariant holds — `withdraw` writes nothing |
| T7 | payee rejects ETH | deliverability | addressed by M-1 |
| T8 | holder side → burn / move others' tokens | Solady auth | invariant holds; I-6 note |
| T9 | reader → burned ids | consistent views | addressed by I-1 |
| T10 | receiver → re-entry in safe transfer | state written first | invariant holds |
| T11 | owner → metadata before lock | — | addressed by L-2 |
| T12 | owner → lock a mutable renderer | lock checks | addressed by M-2, L-1 |
| T13 | owner → redirect / strand proceeds | `_checkPayee`, lock | addressed by M-1, L-2 |
| T14 | owner → lose / misassign control | Ownable semantics | addressed by L-3 |
| T15 | anyone → payable inherited functions, forced ETH | no accounting | invariant holds; I-3 note |
| T16 | renderer → revert / oversized return | none at call time | addressed by M-2, L-1 (view path only) |
| T17 | anyone → handover request | completion owner-only | invariant holds; I-3 note |
| T18 | indexer → stale metadata | 4906 emission points | addressed by L-4 |
| T19 | lock assembly path | scratch read | invariant holds — only `first[0]` is read |

## Invariant Verification

Inferred invariants from the x-ray pre-scan (the per-call guards G-1…G-12 are reference only and are not listed).

| ID | Property | On-chain | Verdict |
|---|---|---|---|
| I-1 | `totalMinted ≤ 256`; ids `1..totalMinted`, never reused | Yes | holds — single writer `State.sol:181` behind `:163` |
| I-2 | each 9-bit wing counter ≤ cap ≤ 40; no carry | Yes | holds — `State.sol:164`, `:185` |
| I-3 | Σ wing counters = `totalMinted` | Yes | holds — both incremented once per mint |
| I-4 | `burned ≤ totalMinted`; `totalSupply()` = existing tokens | Yes | holds — hook sees `to == 0` only from `_burn` |
| I-5 | `rendererLocked` is one-way | Yes | holds — single writer `State.sol:282` |
| I-6 | `payeeLocked` is one-way | Yes | holds — single writer `State.sol:301` |
| I-7 | `payee ∉ {0, this}` | Yes | holds — `_checkPayee` at every write |
| I-8 | after lock, `renderer` address and `_contractURI` never change | Yes | holds — `State.sol:257`, `:287` |
| I-9 | after lock, renderer *behaviour* is permanent | No | **violated → M-2** |
| I-10 | aux(m) = mints by m; `(minter, mintIndex)` unique | Yes | holds — index ≤ 255 because supply ≤ 256 |
| I-11 | `mintCount(m)` = wards minted by m | No | **violated → L-7** |
| I-12 | extraData = admitted block (fixed) + last-transfer block; upper 32 bits zero | Yes | holds — `State.sol:201-205` (I-7 note on width) |
| I-13 | a burned id exposes no record / extra data | No | **violated → I-1** |
| I-14 | the only ETH exit is `withdraw()` → `payee` | Yes | holds — no other value transfer in scope |
| I-15 | `withdraw()` can always deliver | No | **violated → M-1** |
| I-16 | every stored design satisfied `validate()` at mint | Yes | holds — `State.sol:177-178` before the single write |
| X-1 | `Design.pack` and the record accessors agree | Yes | holds (I-8 note on the 63-bit mask) |
| X-2 | `Design.admittedBlock` / `lastTransferBlock` match the hook's layout | Yes | holds |
| E-1 | caps sum to `MAX`; sold out ⇔ all wings full | Yes | holds — 40+32+36+40+18+18+10+10+28+24 = 256 |
| E-2 | all mint proceeds reach the payee | No | **violated → M-1** (follows from I-15) |

---

> This review was performed by an AI pipeline (21 sub-agents across three phases plus an orchestrator). AI analysis cannot verify the complete absence of vulnerabilities and no guarantee of security is given. The target code was read, not executed. An independent human review, and on-chain monitoring of the owner account, are recommended.
