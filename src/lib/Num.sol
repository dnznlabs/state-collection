// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {LibString} from "solady/utils/LibString.sol";

/// @notice Number formatting for SVG coordinates. All geometry is computed in hundredths (int256)
///         and printed with up to two decimals, trailing zeros trimmed: 10450 → "104.5", -300 → "-3".
///         The dapp's JS renderer must format identically for parity.
library Num {
    function fmt(int256 h) internal pure returns (string memory) {
        bool neg = h < 0;
        uint256 a = uint256(neg ? -h : h);
        uint256 ip = a / 100;
        uint256 fp = a % 100;
        string memory s = LibString.toString(ip);
        if (fp != 0) {
            if (fp % 10 == 0) s = string.concat(s, ".", LibString.toString(fp / 10));
            else s = string.concat(s, ".", fp < 10 ? string("0") : "", LibString.toString(fp));
        }
        return neg ? string.concat("-", s) : s;
    }

    function i(int256 v) internal pure returns (string memory) {
        // both casts cannot lose bits: int256 -> uint256 is width-preserving, and the ternary guarantees
        // each branch casts a non-negative value (-v when v < 0, v otherwise). type(int256).min is the
        // one input where -v is not representable, and checked arithmetic reverts there rather than wrap.
        // forge-lint: disable-next-line(unsafe-typecast)
        return v < 0 ? string.concat("-", LibString.toString(uint256(-v))) : LibString.toString(uint256(v));
    }
}
