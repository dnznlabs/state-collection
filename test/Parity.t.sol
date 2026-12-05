// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test} from "forge-std/Test.sol";
import {State} from "../src/State.sol";
import {WardRenderer} from "../src/WardRenderer.sol";
import {LibString} from "solady/utils/LibString.sol";
import {SafeCastLib} from "solady/utils/SafeCastLib.sol";

/// Writes fixtures + the Solidity SVG to out/parity/N.txt. test/parity.mjs re-renders the same inputs
/// through app/src/render.js and diffs. Run: forge test --match-contract Parity && node test/parity.mjs
contract ParityTest is Test {
    WardRenderer r;

    function setUp() public {
        r = new WardRenderer();
        vm.createDir("out/parity", true); // vm.writeFile does not create the directory
    }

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

    function test_writeFixtures() public {
        address[4] memory minters = [
            address(0x5fC3A91e00B8d2C4F1e7B6A5D4c3b2A1F0e9D8C7),
            address(0x1a2B000000000000000000000000000000C3d410),
            address(0x0000000000000000000000000000000000000001),
            address(0xdEaD000000000000000000000000000000000002)
        ];
        uint256 n;
        for (uint8 w; w < 10; ++w) {
            // one per wing at the low end, one at the high end, with varying grounds/lights/tones
            uint8 lo = (w == 4 || w == 5) ? 16 : 0;
            uint8 hi = w == 9 ? 10 : 26;
            uint64[3] memory ds = [
                mk(w, 0x33, 70, 20, lo, w, 0, w == 7 ? 3 : 0, w % 6),
                mk(w, 0x0ABCDEF, 130, 60, hi, 9 - w, 1, w == 7 ? 1 : (w % 4), (w + 3) % 6),
                mk(w, 0, 100, 35, (lo + hi) / 2, (w * 3) % 10, 2, w == 7 ? 2 : 3, (w + 1) % 6)
            ];
            for (uint256 i; i < 3; ++i) {
                uint64 d = w == 6
                    ? mk(
                        6,
                        uint32(ds[i]) & 0x0FFFFFFF,
                        100,
                        80,
                        18,
                        uint8((ds[i] >> 48) & 0xF),
                        0,
                        uint8((ds[i] >> 54) & 3),
                        uint8((ds[i] >> 56) & 7)
                    )
                    : ds[i];
                address m = minters[(n + i) % 4];
                uint8 idx = SafeCastLib.toUint8(n % 3);
                write(n, d, m, idx);
                ++n;
            }
        }
        // spec §8 wants a full grid; the loop above meets every other coverage clause in §8, so this
        // is the only one missing. Standalone rather than derived from n, which the loop owns.
        write(n, mk(0, 0x0FFFFFFF, 100, 45, 20, 4, 1, 2, 3), minters[1], 1);
        ++n;
        vm.writeFile("out/parity/count", LibString.toString(n));
    }

    /// the dapp takes every wing constant from render.js RULES/ANCHOR, so test/parity.mjs diffs them against this
    function test_writeWings() public {
        State s = new State(address(this), address(this));
        string memory out;
        for (uint8 i; i < 10; ++i) {
            (uint16 cap,, uint8 minS, uint8 maxS, bool needsLight, bool isFixed, int8 ax, int8 ay) = s.wing(i);
            out = string.concat(
                out,
                LibString.toString(cap),
                " ",
                LibString.toString(minS),
                " ",
                LibString.toString(maxS),
                " ",
                needsLight ? "1" : "0",
                " ",
                isFixed ? "1" : "0",
                " ",
                LibString.toString(int256(ax)),
                " ",
                LibString.toString(int256(ay)),
                "\n"
            );
        }
        vm.writeFile("out/parity/wings", out);
    }

    /// renders one fixture, checks it is an SVG at all, and writes it for test/parity.mjs to diff
    function write(uint256 n, uint64 d, address m, uint8 idx) internal {
        string memory svg = r.preview(d, m, idx);
        assertGt(bytes(svg).length, 0, "preview() is empty");
        assertTrue(LibString.startsWith(svg, "<svg"), "preview() does not open with <svg");
        string memory body = string.concat(
            LibString.toHexString(uint256(d)), "\n", LibString.toHexString(m), "\n", LibString.toString(idx), "\n", svg
        );
        vm.writeFile(string.concat("out/parity/", LibString.toString(n), ".txt"), body);
    }
}
