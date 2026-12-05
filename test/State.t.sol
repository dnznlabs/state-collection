// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test} from "forge-std/Test.sol";
import {State} from "../src/State.sol";
import {Design} from "../src/lib/Design.sol";
import {IWardRenderer} from "../src/interfaces/IWardRenderer.sol";
import {SafeCastLib} from "solady/utils/SafeCastLib.sol";
import {SafeTransferLib} from "solady/utils/SafeTransferLib.sol";

contract MockRenderer is IWardRenderer {
    function tokenURI(uint256 id, uint256, uint96) external pure returns (string memory) {
        return string(abi.encodePacked("uri:", _u(id)));
    }

    function preview(uint64, address, uint8) external pure returns (string memory) {
        return "<svg/>";
    }

    function _u(uint256 v) private pure returns (string memory s) {
        if (v == 0) return "0";
        bytes memory b;
        while (v > 0) {
            b = abi.encodePacked(SafeCastLib.toUint8(48 + v % 10), b);
            v /= 10;
        }
        return string(b);
    }
}

/// A payee that rejects plain ether. `withdraw()` is push-only, so the balance is stranded — the one
/// half of the payee risk that no contract guard can catch, and the reason the runbook also wants a
/// proof of control before `lockPayee()`.
/// A second path to `_burn` that does not go through `State.burn()`, so a test can tell "counted in
/// the transfer hook" apart from "counted in `burn()`". Test-only; State itself has one burn entry.
contract StateBurnHarness is State {
    constructor(address payee_, address owner_) State(payee_, owner_) {}

    function burnUnchecked(uint256 id) external {
        _burn(id);
    }
}

contract RejectPayee {
    receive() external payable {
        revert("no");
    }
}

/// A payee that calls `withdraw()` back from its `receive()`. Seam 6, which the payee being a
/// contract turns from a prose note into a test: the balance is read in the same expression that
/// spends it, so by the time the callback runs there is nothing left to take.
contract ReenterWithdrawPayee {
    State internal immutable s;
    uint256 public depth;
    uint256 public stateBalanceInCallback = type(uint256).max;

    constructor(State s_) {
        s = s_;
    }

    receive() external payable {
        if (depth == 0) {
            depth = 1;
            stateBalanceInCallback = address(s).balance;
            s.withdraw(); // reentrant, and worth zero
        }
    }
}

/// A payee that mints from its `receive()` — the other half of seam 6: whether anything else
/// reachable from the callback has a useful effect.
contract ReenterMintPayee {
    State internal immutable s;
    uint64 internal immutable d;
    bool public minted;

    constructor(State s_, uint64 d_) {
        s = s_;
        d = d_;
    }

    receive() external payable {
        if (!minted) {
            minted = true;
            s.mint{value: s.FEE()}(d);
        }
    }
}

contract StateTest is Test {
    using Design for uint64;
    using Design for uint256;

    State s;
    MockRenderer r;
    address payee = makeAddr("rake");
    address owner = makeAddr("owner");
    address a = makeAddr("a");
    address b = makeAddr("b");

    uint256 constant FEE = 0.005 ether;

    // wing ids mirror State's internal constants
    uint8 constant VEIL = 0;
    uint8 constant WRAP = 1;
    uint8 constant HAIR = 2;
    uint8 constant HOOD = 3;
    uint8 constant BARS = 4;
    uint8 constant PLATE = 5;
    uint8 constant SUNKEN = 6;
    uint8 constant RIM = 7;
    uint8 constant INK = 8;
    uint8 constant DOUBLED = 9;

    function setUp() public {
        s = new State(payee, owner);
        r = new MockRenderer();
        vm.deal(a, 10 ether);
        vm.deal(b, 10 ether);
    }

    // ---- packing helper (spec §1) ----------------------------------------------------------------
    function mk(
        uint8 w,
        uint32 grid,
        uint8 x,
        uint8 yRaw,
        uint8 sRaw,
        uint8 ground,
        uint8 horizon,
        uint8 light,
        uint8 tone
    ) internal pure returns (uint64) {
        return uint64(grid & 0x0FFFFFFF) | (uint64(x) << 28) | (uint64(yRaw) << 36) | (uint64(sRaw) << 43)
            | (uint64(ground) << 48) | (uint64(horizon) << 52) | (uint64(light) << 54) | (uint64(tone) << 56)
            | (uint64(w) << 59);
    }

    /// a valid design for any wing
    function good(uint8 w) internal pure returns (uint64) {
        if (w == SUNKEN) return mk(w, 0x33, 100, 80, 18, 2, 0, 0, 0);
        if (w == RIM) return mk(w, 0, 100, 35, 6, 4, 0, 3, 1); // needs light
        if (w == BARS || w == PLATE) return mk(w, 0x33, 100, 50, 22, 1, 0, 0, 5); // s 1.80
        if (w == DOUBLED) return mk(w, 0x8, 100, 35, 6, 8, 0, 0, 3); // s 1.00
        return mk(w, 0x33, 100, 35, 6, 0, 0, 0, 0);
    }

    function mintAs(address who, uint64 d) internal returns (uint256 id) {
        vm.prank(who);
        id = s.mint{value: FEE}(d);
    }

    // ---- decode round trip -----------------------------------------------------------------------
    function test_designRoundTrip() public pure {
        uint64 d = mk(INK, 0x0ABCDEF, 170, 95, 26, 9, 2, 3, 5);
        assertEq(d.grid(), 0x0ABCDEF);
        assertEq(d.x(), 170);
        assertEq(d.y(), 150);
        assertEq(d.scale(), 200);
        assertEq(d.ground(), 9);
        assertEq(d.horizon(), 2);
        assertEq(d.light(), 3);
        assertEq(d.tone(), 5);
        assertEq(d.wing(), INK);
        assertFalse(d.reserved());
        uint256 rec = Design.pack(d, 7, address(0xBEEF));
        assertEq(rec.design(), d);
        assertEq(rec.mintIndex(), 7);
        assertEq(rec.minter(), address(0xBEEF));
    }

    // ---- mint happy path -------------------------------------------------------------------------
    function test_mint() public {
        vm.roll(1000);
        uint64 d = good(VEIL);
        uint256 id = mintAs(a, d);
        assertEq(id, 1);
        assertEq(s.ownerOf(1), a);
        assertEq(s.totalMinted(), 1);
        uint256 rec = s.record(1);
        assertEq(rec.design(), d);
        assertEq(rec.mintIndex(), 0);
        assertEq(rec.minter(), a);
        uint96 e = s.extra(1);
        assertEq(Design.admittedBlock(e), 1000);
        assertEq(Design.lastTransferBlock(e), 1000);
        assertEq(s.admitted()[VEIL], 1);
        assertEq(address(s).balance, FEE);
    }

    function test_mintIndexIncrementsPerMinter() public {
        mintAs(a, good(VEIL));
        mintAs(b, good(HOOD));
        mintAs(a, good(HAIR));
        assertEq(s.record(1).mintIndex(), 0);
        assertEq(s.record(2).mintIndex(), 0);
        assertEq(s.record(3).mintIndex(), 1);
        assertTrue(Design.salt(a, 0) != Design.salt(a, 1));
        assertEq(Design.salt(a, 0), Design.salt(a, 0)); // deterministic
    }

    // ---- validation codes ------------------------------------------------------------------------

    /// The codes are ABI (spec §5) and are never renumbered. Every other assertion in this file
    /// compares validate() against the contract's own constant, so a renumbering would leave the
    /// suite green; this is the one test that pins the constants to the spec's literal values.
    function test_reasonCodeNumbers() public view {
        assertEq(s.OK(), 0);
        assertEq(s.E_WING(), 1);
        assertEq(s.E_WING_FULL(), 2);
        assertEq(s.E_SCALE_MIN(), 3);
        assertEq(s.E_SCALE_MAX(), 4);
        assertEq(s.E_NEEDS_LIGHT(), 5);
        assertEq(s.E_FIXED(), 6);
        assertEq(s.E_X(), 7);
        assertEq(s.E_Y(), 8);
        assertEq(s.E_ENUM(), 9);
        assertEq(s.E_RESERVED(), 10);
        assertEq(s.E_FEE(), 11);
        assertEq(s.E_SOLD_OUT(), 12);
    }

    function test_validateCodes() public view {
        assertEq(s.validate(good(VEIL)), s.OK());
        assertEq(s.validate(good(VEIL) | (uint64(1) << 63)), s.E_RESERVED());
        assertEq(s.validate(mk(12, 0, 100, 35, 6, 0, 0, 0, 0)), s.E_WING());
        assertEq(s.validate(mk(VEIL, 0, 100, 35, 6, 10, 0, 0, 0)), s.E_ENUM());
        assertEq(s.validate(mk(VEIL, 0, 100, 35, 6, 0, 3, 0, 0)), s.E_ENUM());
        assertEq(s.validate(mk(VEIL, 0, 100, 35, 6, 0, 0, 0, 6)), s.E_ENUM());
        assertEq(s.validate(mk(VEIL, 0, 29, 35, 6, 0, 0, 0, 0)), s.E_X());
        assertEq(s.validate(mk(VEIL, 0, 171, 35, 6, 0, 0, 0, 0)), s.E_X());
        assertEq(s.validate(mk(VEIL, 0, 100, 96, 6, 0, 0, 0, 0)), s.E_Y());
        assertEq(s.validate(mk(VEIL, 0, 100, 35, 27, 0, 0, 0, 0)), s.E_SCALE_MAX());
        assertEq(s.validate(mk(BARS, 0, 100, 35, 15, 0, 0, 0, 0)), s.E_SCALE_MIN());
        assertEq(s.validate(mk(DOUBLED, 0, 100, 35, 11, 0, 0, 0, 0)), s.E_SCALE_MAX());
        assertEq(s.validate(mk(RIM, 0, 100, 35, 6, 0, 0, 0, 0)), s.E_NEEDS_LIGHT());
        assertEq(s.validate(mk(SUNKEN, 0, 100, 35, 18, 0, 0, 0, 0)), s.E_FIXED());
        assertEq(s.validate(mk(SUNKEN, 0, 100, 80, 18, 0, 1, 0, 0)), s.E_FIXED());
        assertEq(s.validate(good(SUNKEN)), s.OK());
    }

    function test_mintRevertsWithCode() public {
        vm.prank(a);
        vm.expectRevert(abi.encodeWithSelector(State.Invalid.selector, s.E_NEEDS_LIGHT()));
        s.mint{value: FEE}(mk(RIM, 0, 100, 35, 6, 0, 0, 0, 0));
    }

    function test_feeExact() public {
        vm.startPrank(a);
        vm.expectRevert(abi.encodeWithSelector(State.Invalid.selector, s.E_FEE()));
        s.mint{value: FEE - 1}(good(VEIL));
        vm.expectRevert(abi.encodeWithSelector(State.Invalid.selector, s.E_FEE()));
        s.mint{value: FEE + 1}(good(VEIL));
        vm.stopPrank();
    }

    // ---- caps ------------------------------------------------------------------------------------
    function test_wingFull() public {
        for (uint256 i; i < 10; ++i) {
            mintAs(a, good(SUNKEN));
        }
        assertEq(s.validate(good(SUNKEN)), s.E_WING_FULL());
        assertEq(s.validate(good(RIM)), s.OK());
    }

    function test_soldOut() public {
        uint16[10] memory caps = [uint16(40), 32, 36, 40, 18, 18, 10, 10, 28, 24];
        for (uint8 w; w < 10; ++w) {
            for (uint256 i; i < caps[w]; ++i) {
                mintAs(a, good(w));
            }
        }
        assertEq(s.totalMinted(), 256);
        assertEq(s.validate(good(VEIL)), s.E_SOLD_OUT());
        assertEq(address(s).balance, 256 * FEE);
    }

    // ---- burn ------------------------------------------------------------------------------------
    function test_burnDoesNotFreeSlot() public {
        uint256 id = mintAs(a, good(RIM));
        vm.prank(a);
        s.burn(id);
        assertEq(s.admitted()[RIM], 1);
        assertEq(s.totalMinted(), 1);
        (uint256[] memory recs, address[] memory owners,) = s.dump();
        assertEq(recs.length, 1);
        assertEq(recs[0], 0);
        assertEq(owners[0], address(0));
        vm.expectRevert();
        s.ownerOf(id);
    }

    function test_burnNotOwnerReverts() public {
        uint256 id = mintAs(a, good(VEIL));
        vm.prank(b);
        vm.expectRevert();
        s.burn(id);
    }

    // ---- totalSupply: totalMinted less burned, counted in the transfer hook ---------------------
    function test_totalSupplyZeroBeforeAnyMint() public view {
        assertEq(s.totalSupply(), 0);
        assertEq(s.burned(), 0);
    }

    function test_totalSupplyEqualsMintedAfterMints() public {
        mintAs(a, good(VEIL));
        mintAs(a, good(WRAP));
        mintAs(b, good(HAIR));
        assertEq(s.totalSupply(), 3);
        assertEq(s.totalSupply(), s.totalMinted());
    }

    function test_totalSupplyDropsOnBurnMintedDoesNot() public {
        uint256 id = mintAs(a, good(VEIL));
        mintAs(a, good(WRAP));
        mintAs(b, good(HAIR));
        vm.prank(a);
        s.burn(id);
        assertEq(s.totalSupply(), 2);
        assertEq(s.totalMinted(), 3);
        assertEq(s.burned(), 1);
    }

    function test_totalSupplyMintBurnMintDoesNotReuseIds() public {
        uint256 id1 = mintAs(a, good(VEIL));
        uint256 id2 = mintAs(a, good(WRAP));
        vm.prank(a);
        s.burn(id2);
        uint256 id3 = mintAs(a, good(HAIR));
        assertEq(id1, 1);
        assertEq(id3, 3); // not 2: burned ids stay consumed
        assertEq(s.totalMinted(), 3);
        assertEq(s.burned(), 1);
        assertEq(s.totalSupply(), 2);
    }

    function test_totalSupplyBurnEveryWardIsZero() public {
        uint256 id1 = mintAs(a, good(VEIL));
        uint256 id2 = mintAs(a, good(WRAP));
        uint256 id3 = mintAs(b, good(HAIR));
        vm.prank(a);
        s.burn(id1);
        vm.prank(a);
        s.burn(id2);
        vm.prank(b);
        s.burn(id3);
        assertEq(s.burned(), 3);
        assertEq(s.totalMinted(), 3);
        assertEq(s.totalSupply(), 0);
    }

    function test_totalSupplyUnmovedByTransfer() public {
        uint256 id = mintAs(a, good(VEIL));
        mintAs(a, good(WRAP));
        vm.prank(a);
        s.transferFrom(a, b, id);
        assertEq(s.ownerOf(id), b);
        assertEq(s.burned(), 0);
        assertEq(s.totalSupply(), 2);
        vm.prank(b);
        s.safeTransferFrom(b, a, id);
        assertEq(s.burned(), 0);
        assertEq(s.totalSupply(), 2);
    }

    function test_totalSupplyDumpStillSpansTotalMinted() public {
        mintAs(a, good(VEIL));
        uint256 id2 = mintAs(a, good(WRAP));
        mintAs(b, good(HAIR));
        vm.prank(a);
        s.burn(id2);
        (uint256[] memory recs, address[] memory owners, uint96[] memory extras) = s.dump();
        assertEq(recs.length, 3); // totalMinted, not totalSupply(): index = id - 1
        assertEq(owners.length, 3);
        assertEq(extras.length, 3);
        assertEq(recs[1], 0);
        assertEq(owners[1], address(0));
        assertEq(owners[0], a);
        assertEq(owners[2], b);
    }

    function test_totalSupplyCountsABurnThatSkipsBurn() public {
        StateBurnHarness h = new StateBurnHarness(payee, owner);
        vm.prank(a);
        uint256 id = h.mint{value: FEE}(good(VEIL));
        h.burnUnchecked(id); // reaches _burn without State.burn()
        assertEq(h.burned(), 1);
        assertEq(h.totalSupply(), 0);
    }

    // ---- transfer stamps -------------------------------------------------------------------------
    function test_transferKeepsAdmittedBumpsLast() public {
        vm.roll(500);
        uint256 id = mintAs(a, good(VEIL));
        vm.roll(900);
        vm.prank(a);
        s.transferFrom(a, b, id);
        uint96 e = s.extra(id);
        assertEq(Design.admittedBlock(e), 500);
        assertEq(Design.lastTransferBlock(e), 900);
        assertEq(s.record(id).minter(), a); // the hand stays with the minter
    }

    // ---- renderer / uri --------------------------------------------------------------------------
    function test_tokenURIRequiresRenderer() public {
        uint256 id = mintAs(a, good(VEIL));
        vm.expectRevert(State.NoRenderer.selector);
        s.tokenURI(id);
        vm.prank(owner);
        s.setRenderer(address(r));
        assertEq(s.tokenURI(id), "uri:1");
        vm.expectRevert();
        s.tokenURI(2);
    }

    function test_lockRenderer() public {
        vm.startPrank(owner);
        s.setRenderer(address(r));
        s.setContractURI("data:application/json;utf8,{}");
        s.lockRenderer();
        vm.expectRevert(State.Locked.selector);
        s.setRenderer(address(0x1));
        vm.expectRevert(State.Locked.selector);
        s.setContractURI("x");
        vm.stopPrank();
    }

    /// @dev The lock is refused for each state it would make permanent, and only for those: the
    ///      last call is the same owner with everything in place, and it locks.
    function test_lockRendererRefusesWhatItWouldFreeze() public {
        vm.startPrank(owner);
        s.setContractURI("data:application/json;utf8,{}");

        s.setRenderer(makeAddr("no code"));
        vm.expectRevert(State.NoRenderer.selector);
        s.lockRenderer();

        address delegated = makeAddr("delegated");
        vm.etch(delegated, abi.encodePacked(hex"ef0100", address(r)));
        s.setRenderer(delegated);
        vm.expectRevert(State.DelegatedRenderer.selector);
        s.lockRenderer();

        s.setRenderer(address(r));
        s.setContractURI("");
        vm.expectRevert(State.NoContractURI.selector);
        s.lockRenderer();
        assertFalse(s.rendererLocked());

        s.setContractURI("data:application/json;utf8,{}");
        s.lockRenderer();
        vm.stopPrank();
        assertTrue(s.rendererLocked());
    }

    /// @dev The delegation a real EIP-7702 authorization writes, not only the bytes `vm.etch` puts.
    function test_lockRendererRefusesARealDelegation() public {
        (address acct, uint256 pk) = makeAddrAndKey("renderer key");
        vm.attachDelegation(vm.signDelegation(address(r), pk));
        assertEq(acct.code, abi.encodePacked(hex"ef0100", address(r)));
        vm.startPrank(owner);
        s.setContractURI("data:application/json;utf8,{}");
        s.setRenderer(acct);
        vm.expectRevert(State.DelegatedRenderer.selector);
        s.lockRenderer();
        vm.stopPrank();
    }

    function test_onlyOwner() public {
        vm.prank(a);
        vm.expectRevert();
        s.setRenderer(address(r));
        vm.prank(a);
        vm.expectRevert();
        s.setPayee(a);
    }

    // ---- payee / withdraw ------------------------------------------------------------------------
    function test_withdrawToPayeeAnyoneCanCall() public {
        mintAs(a, good(VEIL));
        vm.prank(b);
        s.withdraw();
        assertEq(payee.balance, FEE);
        assertEq(address(s).balance, 0);
    }

    function test_lockPayee() public {
        vm.startPrank(owner);
        s.setPayee(b);
        s.lockPayee();
        vm.expectRevert(State.Locked.selector);
        s.setPayee(a);
        vm.stopPrank();
        assertEq(s.payee(), b);
    }

    // ---- the payee guard ------------------------------------------------------------------------

    /// `lockPayee()` has no second route out, so the two values `withdraw()`
    /// provably cannot deliver to are rejected on every path that writes `payee`.
    function test_constructorRejectsUnpayablePayee() public {
        vm.expectRevert(State.InvalidPayee.selector);
        new State(address(0), owner);
        // the CREATE address is computable before the deploy, so State-as-its-own-payee is an
        // argument a deployer can actually pass
        address self = vm.computeCreateAddress(address(this), vm.getNonce(address(this)));
        vm.expectRevert(State.InvalidPayee.selector);
        new State(self, owner);
    }

    function test_setPayeeRejectsUnpayablePayee() public {
        vm.startPrank(owner);
        vm.expectRevert(State.InvalidPayee.selector);
        s.setPayee(address(0));
        vm.expectRevert(State.InvalidPayee.selector);
        s.setPayee(address(s));
        vm.stopPrank();
        assertEq(s.payee(), payee); // neither attempt moved it
    }

    /// The guard closes the zero case. It cannot close the other half of F1 — a contract that
    /// rejects plain ether strands the balance with no rescue — which is what the runbook proof is
    /// for. Asserted here so the residual is a measured fact rather than a claim in a document.
    function test_withdrawStrandsBalanceWhenPayeeRejectsEther() public {
        RejectPayee rp = new RejectPayee();
        vm.prank(owner);
        s.setPayee(address(rp));
        mintAs(a, good(VEIL));
        vm.expectRevert(SafeTransferLib.ETHTransferFailed.selector);
        s.withdraw();
        assertEq(address(s).balance, FEE);
        assertEq(address(rp).balance, 0);
    }

    // ---- seam 6: reentrancy through withdraw() ---------------------------------------------------

    function test_withdrawReentrancyMovesNothing() public {
        ReenterWithdrawPayee rp = new ReenterWithdrawPayee(s);
        vm.prank(owner);
        s.setPayee(address(rp));
        mintAs(a, good(VEIL));

        s.withdraw();

        assertEq(rp.depth(), 1); // the callback ran
        assertEq(rp.stateBalanceInCallback(), 0); // and State was already empty when it did
        assertEq(address(rp).balance, FEE);
        assertEq(address(s).balance, 0);
    }

    function test_withdrawReentrancyIntoMintKeepsAccounting() public {
        ReenterMintPayee rp = new ReenterMintPayee(s, good(WRAP));
        vm.prank(owner);
        s.setPayee(address(rp));
        vm.deal(address(rp), FEE);
        mintAs(a, good(VEIL));

        s.withdraw();

        assertTrue(rp.minted());
        assertEq(s.totalMinted(), 2);
        assertEq(s.ownerOf(2), address(rp));
        assertEq(s.admitted()[WRAP], 1);
        // the fee the callback paid arrived after withdraw() had already computed its amount, so it
        // stays in the contract for the next sweep. Nothing is double-spent and nothing is lost.
        assertEq(address(s).balance, FEE);
        assertEq(address(rp).balance, FEE);
    }

    // ---- seam 7: how ETH arrives, and that withdraw() sweeps all of it ---------------------------

    function test_noReceiveAndWithdrawSweepsForcedEther() public {
        vm.deal(a, 1 ether);
        vm.prank(a);
        (bool ok,) = address(s).call{value: 1 wei}("");
        assertFalse(ok); // no receive(), no fallback(): mint() at exactly FEE is the only open path
        assertEq(address(s).balance, 0);

        // selfdestruct, a block reward and pre-funding the CREATE address all bypass that. withdraw()
        // sends address(this).balance, so it sweeps whatever arrived however it arrived.
        vm.deal(address(s), 3 ether);
        s.withdraw();
        assertEq(payee.balance, 3 ether);
        assertEq(address(s).balance, 0);
    }

    // ---- seam 3: the ten 9-bit admitted counters -------------------------------------------------

    /// Filling one wing to its cap leaves the other nine counters at zero and the adjacent wing
    /// mintable. This does not exercise carry — SUNKEN's cap of 10 cannot overflow a 9-bit field;
    /// the no-carry property is proved by `test_soldOutTakesPrecedenceOverWingFull` below, which
    /// walks every counter to its cap and asserts the ten read back summing to 256.
    function test_wingFullIsScopedToItsOwnCounter() public {
        for (uint256 i; i < 10; ++i) {
            mintAs(a, good(SUNKEN));
        }
        uint16[10] memory got = s.admitted();
        for (uint8 w; w < 10; ++w) {
            assertEq(got[w], w == SUNKEN ? 10 : 0);
        }
        assertEq(s.validate(good(SUNKEN)), s.E_WING_FULL());
        assertEq(s.validate(good(RIM)), s.OK()); // the adjacent field at bits [63, 72) is untouched
    }

    /// The caps sum to exactly MAX, so sell-out and wing-full become true in the same mint. validate
    /// checks totalMinted first (`src/State.sol:157` before `:158`), so E_SOLD_OUT wins.
    function test_soldOutTakesPrecedenceOverWingFull() public {
        uint16[10] memory caps = [uint16(40), 32, 36, 40, 18, 18, 10, 10, 28, 24];
        for (uint8 w; w < 10; ++w) {
            uint256 n = w == VEIL ? caps[w] - 1 : caps[w];
            for (uint256 i; i < n; ++i) {
                mintAs(a, good(w));
            }
        }
        assertEq(s.totalMinted(), 255);
        assertEq(s.validate(good(VEIL)), s.OK()); // the one slot left
        assertEq(s.validate(good(SUNKEN)), s.E_WING_FULL()); // a full wing, before sell-out

        mintAs(a, good(VEIL));
        assertEq(s.totalMinted(), 256);
        assertEq(s.validate(good(VEIL)), s.E_SOLD_OUT());
        assertEq(s.validate(good(SUNKEN)), s.E_SOLD_OUT()); // not E_WING_FULL

        uint16[10] memory got = s.admitted();
        uint256 sum;
        for (uint8 w; w < 10; ++w) {
            assertEq(got[w], caps[w]);
            sum += got[w];
        }
        assertEq(sum, 256); // no counter carried into its neighbour across the whole collection
    }

    // ---- seam 4 / F3: the mintIndex truncation ---------------------------------------------------

    /// The hand salt is keccak(minter, mintIndex), so a wrapped index would silently duplicate a
    /// hand. One wallet can take the whole collection; this asserts that even then every index is
    /// distinct, and that `mintCount`'s wrong read (F3) only appears once no next mint exists.
    function test_mintIndexCannotWrapAndMintCountTruncatesOnlyWhenSoldOut() public {
        uint16[10] memory caps = [uint16(40), 32, 36, 40, 18, 18, 10, 10, 28, 24];
        for (uint8 w; w < 10; ++w) {
            for (uint256 i; i < caps[w]; ++i) {
                mintAs(a, good(w));
            }
        }
        for (uint256 id = 1; id <= 256; ++id) {
            assertEq(uint256(s.record(id).mintIndex()), id - 1); // 0..255, all distinct
        }
        // the 256th mint stored 256 in the aux counter, and uint8(256) reads back 0 — F3
        assertEq(s.mintCount(a), 0);
        // it is only ever read in this state: validate() refuses every next mint, so the wrong
        // answer has no consumer. A 257th mint, which is what would reuse index 0, is unreachable.
        assertEq(s.validate(good(VEIL)), s.E_SOLD_OUT());
        vm.prank(a);
        vm.expectRevert(abi.encodeWithSelector(State.Invalid.selector, s.E_SOLD_OUT()));
        s.mint{value: FEE}(good(VEIL));
    }

    // ---- seam 10: burn authorisation, and the counters it must not touch -------------------------

    function test_burnByApprovedAndByOperator() public {
        uint256 id1 = mintAs(a, good(VEIL));
        uint256 id2 = mintAs(a, good(WRAP));
        vm.prank(a);
        s.approve(b, id1);
        vm.prank(b);
        s.burn(id1); // approved for the token
        vm.prank(a);
        s.setApprovalForAll(b, true);
        vm.prank(b);
        s.burn(id2); // operator for the owner
        assertEq(s.admitted()[VEIL], 1); // spec §4: a burn does not free a slot
        assertEq(s.admitted()[WRAP], 1);
        assertEq(s.totalMinted(), 2);
        assertEq(s.mintCount(a), 2); // _burn decrements the balance; Solady's aux shares the slot
    }

    // ---- seam 8: the fee check runs before validate() --------------------------------------------

    function test_feeCheckPrecedesValidate() public {
        uint64 bad = mk(RIM, 0, 100, 35, 6, 0, 0, 0, 0); // rim needs a light
        assertEq(s.validate(bad), s.E_NEEDS_LIGHT()); // validate never returns E_FEE, so the dapp
        vm.prank(a); //                                  preflight still shows the design's own code
        vm.expectRevert(abi.encodeWithSelector(State.Invalid.selector, s.E_FEE()));
        s.mint{value: FEE - 1}(bad); // but the revert is E_FEE: `:170` runs before `:171`
    }

    // ---- seam 11: the extraData packing ----------------------------------------------------------

    /// The two 32-bit fields cannot collide: at the wrap the transfer stamp reads 0 while `admitted`
    /// is preserved exactly. The stamp itself does not survive — it wraps at block 2**32, which no
    /// live chain reaches. Pinned so the stated height is falsifiable rather than asserted.
    function test_admittedBlockSurvivesTheUint32WrapAndTheStampDoesNot() public {
        vm.roll(2 ** 32 - 1);
        uint256 id = mintAs(a, good(VEIL));
        assertEq(Design.admittedBlock(s.extra(id)), type(uint32).max);
        assertEq(Design.lastTransferBlock(s.extra(id)), type(uint32).max);

        vm.roll(2 ** 32); // the first block number the uint32 stamp cannot represent
        vm.prank(a);
        s.transferFrom(a, b, id);
        assertEq(Design.admittedBlock(s.extra(id)), type(uint32).max); // admitted preserved
        assertEq(Design.lastTransferBlock(s.extra(id)), 0); // lastTransfer wrapped
    }

    // ---- ContractURIUpdated ---------------------------------------------------------------------

    function test_setContractURIEmitsContractURIUpdated() public {
        vm.expectEmit(address(s));
        emit State.ContractURIUpdated();
        vm.prank(owner);
        s.setContractURI("ipfs://collection");
        assertEq(s.contractURI(), "ipfs://collection");
    }

    // ---- misc ------------------------------------------------------------------------------------
    function test_supportsInterface() public view {
        assertTrue(s.supportsInterface(0x80ac58cd)); // 721
        assertTrue(s.supportsInterface(0x5b5e139f)); // metadata
        assertTrue(s.supportsInterface(0x49064906)); // 4906
        assertTrue(s.supportsInterface(0x01ffc9a7)); // 165
    }

    function test_nameSymbol() public view {
        assertEq(s.name(), "State");
        assertEq(s.symbol(), "WARD");
    }
}
