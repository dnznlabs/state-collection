// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test} from "forge-std/Test.sol";
import {WardRenderer} from "../src/WardRenderer.sol";
import {Design} from "../src/lib/Design.sol";
import {Hand} from "../src/lib/Hand.sol";
import {Num} from "../src/lib/Num.sol";
import {Palette} from "../src/lib/Palette.sol";
import {Base64} from "solady/utils/Base64.sol";
import {LibString} from "solady/utils/LibString.sol";

contract RendererTest is Test {
    WardRenderer r;
    address a = address(0x5fC3A91e00B8d2C4F1e7B6A5D4c3b2A1F0e9D8C7);

    function setUp() public {
        r = new WardRenderer();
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

    function test_numFmt() public pure {
        assertEq(Num.fmt(10450), "104.5");
        assertEq(Num.fmt(-300), "-3");
        assertEq(Num.fmt(15789), "157.89");
        assertEq(Num.fmt(100), "1");
        assertEq(Num.fmt(5), "0.05");
        assertEq(Num.fmt(0), "0");
    }

    function test_lighten() public pure {
        assertEq(Palette.lighten(0x0d0e10, 8), 0x151618);
        assertEq(Palette.lighten(0xfffff0, 20), 0xffffff);
        assertEq(Palette.lighten(0x000005, -6), 0x000000);
    }

    function test_handStableAcrossDesigns() public pure {
        Hand.H memory h1 = Hand.derive(address(0x1234), 0, 0);
        Hand.H memory h2 = Hand.derive(address(0x1234), 0, 3);
        assertEq(h1.mx, h2.mx);
        assertEq(h1.my, h2.my);
        assertEq(h1.tint, h2.tint);
        assertEq(h1.tilt, h2.tilt);
        Hand.H memory h3 = Hand.derive(address(0x1234), 1, 0);
        assertEq(h1.tint, h3.tint); // wallet-fixed
        assertEq(h1.mx > 0, h3.mx > 0); // direction wallet-fixed
    }

    function test_plateForcesTilt() public pure {
        for (uint8 i; i < 40; ++i) {
            Hand.H memory h = Hand.derive(address(uint160(i + 1)), i, 5);
            assertTrue(h.tilt != 0);
        }
    }

    function test_doubledNoTiltNoDbl() public pure {
        for (uint8 i; i < 40; ++i) {
            Hand.H memory h = Hand.derive(address(uint160(i + 1)), i, 9);
            assertEq(h.tilt, 0);
            assertFalse(h.dbl);
        }
    }

    function test_previewEveryWing() public view {
        uint8[10] memory sRaw = [uint8(6), 6, 6, 6, 22, 22, 18, 6, 6, 6];
        for (uint8 w; w < 10; ++w) {
            uint64 d = mk(w, 0x33, w == 6 ? 100 : 90, w == 6 ? 80 : 35, sRaw[w], w, w % 3, w == 7 ? 3 : w % 4, w % 6);
            string memory svg = r.preview(d, a, 0);
            assertTrue(LibString.startsWith(svg, '<svg viewBox="0 0 200 200"'));
            assertTrue(LibString.endsWith(svg, "</g></svg>"));
            assertTrue(bytes(svg).length < 6000, "svg too large");
        }
    }

    function test_leakMirrors() public view {
        uint64 d = mk(0, 1, 100, 35, 6, 0, 0, 0, 0); // row 0 col 0 → mirrored to col 6 too
        string memory svg = r.preview(d, a, 0);
        // two leak rects: x = (2*0-7)*1.3 = -9.1 and (2*6-7)*1.3 = 6.5
        assertTrue(LibString.contains(svg, '<rect x="-9.1" y="-1.1"'));
        assertTrue(LibString.contains(svg, '<rect x="6.5" y="-1.1"'));
    }

    function test_tokenURI() public view {
        uint64 d = mk(3, 0x33, 100, 35, 6, 0, 0, 0, 0);
        uint256 rec = Design.pack(d, 2, a);
        string memory uri = r.tokenURI(7, rec, 0);
        assertTrue(LibString.startsWith(uri, "data:application/json;base64,"));
    }

    /// the token's metadata must carry the image preview() produces, not merely call the same helper:
    /// tokenURI reaches minter and mintIndex through record.minter()/record.mintIndex() while preview
    /// takes them as arguments, so comparing against a packed record proves the unpacking agrees too.
    function test_tokenURIImageEqualsPreview() public view {
        uint64 d = mk(3, 0x33, 100, 35, 6, 0, 0, 0, 0);
        uint256 rec = Design.pack(d, 2, a); // mintIndex 2, minter a
        // 29 == bytes('data:application/json;base64,'), the prefix at src/WardRenderer.sol:55
        string memory json = string(Base64.decode(LibString.slice(r.tokenURI(7, rec, 0), 29)));
        string memory svg = r.preview(d, a, 2);
        // contains() is satisfied for free by an empty needle, and keccak256 equality by two empty
        // strings: neither side of the comparison below means anything until both are known non-empty
        assertGt(bytes(svg).length, 0, "preview() is empty");
        assertGt(bytes(json).length, 0, "decoded tokenURI json is empty");
        string memory expected = string.concat('"image":"data:image/svg+xml;base64,', Base64.encode(bytes(svg)), '"');
        assertTrue(LibString.contains(json, expected), "tokenURI image is not preview()'s bytes");
    }
}
