// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Design} from "./Design.sol";

/// @notice The hand: what the minter's wallet decides. Spec §3. Pure function of (minter, mintIndex, wing).
library Hand {
    struct H {
        int8 mx; // pull offset x (±2 or ±3)
        int8 my; // pull offset y
        uint8 tint; // index into Palette.TINTS
        int8 tilt; // degrees
        uint8 tex; // 0 h45 · 1 h135 · 2 dots · 3 none
        bool watcher;
        bool dbl; // second, opposite pull
    }

    function derive(address minter, uint8 mintIndex, uint8 wing) internal pure returns (H memory h) {
        uint160 a = uint160(minter);
        bytes32 s = Design.salt(minter, mintIndex);

        int8 sx = (a & 1) == 1 ? int8(1) : int8(-1);
        int8 sy = ((a >> 4) & 1) == 1 ? int8(1) : int8(-1);
        h.tint = uint8((a >> 8) % 6);

        h.mx = sx * ((uint8(s[0]) & 1) == 1 ? int8(2) : int8(3));
        h.my = sy * ((uint8(s[1]) & 1) == 1 ? int8(2) : int8(3));

        h.tilt = _tilt(uint8(s[2]) & 15);
        if (wing == 5 && h.tilt == 0) h.tilt = -3; // plate: a straight plate reads as a helmet
        if (wing == 9) h.tilt = 0; // doubled: three copies is noise

        h.tex = _tex(uint8(s[3]) % 10);
        h.watcher = (uint8(s[4]) & 15) == 0;
        h.dbl = (uint8(s[5]) & 15) == 1 && wing != 9;
    }

    function _tilt(uint8 i) private pure returns (int8) {
        // {0,0,0,0,0,0,3,-3,3,-3,5,-5,3,-3,0,0}
        if (i < 6 || i > 13) return 0;
        if (i == 10) return 5;
        if (i == 11) return -5;
        return (i & 1) == 0 ? int8(3) : int8(-3);
    }

    function _tex(uint8 i) private pure returns (uint8) {
        // {h45×4, h135×3, dots, none×2}
        if (i < 4) return 0;
        if (i < 7) return 1;
        if (i == 7) return 2;
        return 3;
    }

    function direction(H memory h) internal pure returns (string memory) {
        if (h.mx > 0) return h.my > 0 ? string("down-right") : "up-right";
        return h.my > 0 ? string("down-left") : "up-left";
    }
}
