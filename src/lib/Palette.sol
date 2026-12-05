// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {LibString} from "solady/utils/LibString.sol";

/// @notice Colors and names. Fixed; the ward does not respond to theme.
library Palette {
    uint24 internal constant INK = 0x0d0e10;
    uint24 internal constant PLATE = 0xc9bfa8;

    function ground(uint8 i) internal pure returns (uint24 wall, uint24 floor) {
        if (i == 0) return (0x34363c, 0x2a2c31); // ash
        if (i == 1) return (0x26272b, 0x1e1f23); // graphite
        if (i == 2) return (0x262a22, 0x1e2119); // olive
        if (i == 3) return (0x3a1f22, 0x2d181a); // oxblood
        if (i == 4) return (0x1f2833, 0x171d26); // slate
        if (i == 5) return (0x2b2620, 0x211d18); // tobacco
        if (i == 6) return (0x23302a, 0x1a241f); // moss
        if (i == 7) return (0x2e2331, 0x231b26); // plum
        if (i == 8) return (0x2c2f33, 0x222528); // iron
        return (0x3a3630, 0x2e2b26); // bone
    }

    function tone(uint8 i) internal pure returns (uint24) {
        if (i == 0) return 0xc9c2a6; // bone
        if (i == 1) return 0x9fb7a0; // green
        if (i == 2) return 0xd46a5a; // rust
        if (i == 3) return 0xa9a5b3; // lilac
        if (i == 4) return 0xd9b46a; // sodium
        return 0x8a8a85; // ash
    }

    function tint(uint8 i) internal pure returns (uint24) {
        if (i == 0) return 0x5b4638;
        if (i == 1) return 0x5a5c3a;
        if (i == 2) return 0x7a3b3d;
        if (i == 3) return 0x3b5a5a;
        if (i == 4) return 0x6a4a2a;
        return 0x4a4460;
    }

    /// @dev add `amt` to each channel, clamped. Matches the dapp's lighten().
    function lighten(uint24 c, int16 amt) internal pure returns (uint24) {
        // casting to 'uint8' cannot lose bits: c is uint24, so c >> 16 leaves exactly the 8 red bits
        // forge-lint: disable-next-line(unsafe-typecast)
        uint24 r = _ch(uint8(c >> 16), amt);
        // the truncation IS the channel read: c >> 8 leaves red in bits 8..15, which 'uint8' drops so
        // that only the green byte remains
        // forge-lint: disable-next-line(unsafe-typecast)
        uint24 g = _ch(uint8(c >> 8), amt);
        // the truncation IS the channel read: 'uint8' keeps the low byte and drops green and red
        // forge-lint: disable-next-line(unsafe-typecast)
        uint24 b = _ch(uint8(c), amt);
        return (r << 16) | (g << 8) | b;
    }

    function _ch(uint8 v, int16 amt) private pure returns (uint24) {
        int16 n = int16(uint16(v)) + amt;
        if (n < 0) n = 0;
        if (n > 255) n = 255;
        // both casts cannot lose bits: the two lines above clamp n to 0..255, so 'uint16' is exact for
        // a non-negative int16 and 'uint24' only widens
        // forge-lint: disable-next-line(unsafe-typecast)
        return uint24(uint16(n));
    }

    function hex6(uint24 c) internal pure returns (string memory) {
        return string.concat("#", LibString.toHexStringNoPrefix(uint256(c), 3));
    }

    // ---- names for attributes ----
    function wingName(uint8 i) internal pure returns (string memory) {
        string[10] memory n =
            [string("veil"), "wrap", "hair", "hood", "bars", "plate", "sunken", "rim", "ink", "doubled"];
        return n[i];
    }

    function groundName(uint8 i) internal pure returns (string memory) {
        string[10] memory n =
            [string("ash"), "graphite", "olive", "oxblood", "slate", "tobacco", "moss", "plum", "iron", "bone"];
        return n[i];
    }

    function toneName(uint8 i) internal pure returns (string memory) {
        string[6] memory n = [string("bone"), "green", "rust", "lilac", "sodium", "ash"];
        return n[i];
    }

    function horizonName(uint8 i) internal pure returns (string memory) {
        string[3] memory n = [string("high"), "low", "none"];
        return n[i];
    }

    function lightName(uint8 i) internal pure returns (string memory) {
        string[4] memory n = [string("none"), "slit", "cone", "glow"];
        return n[i];
    }

    function texName(uint8 i) internal pure returns (string memory) {
        string[4] memory n = [string("h45"), "h135", "dots", "none"];
        return n[i];
    }
}
