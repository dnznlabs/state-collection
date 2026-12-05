// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

/// @notice Bit layout of the design word and the ward record. See docs/encoding-spec.md §1–2.
///         Every field accessor here is the single source of truth for the renderer and the dapp.
library Design {
    // ---- design word (uint64) ------------------------------------------------------------------
    uint64 internal constant GRID_MASK = 0x0FFFFFFF; // 28 bits, 7 rows × 4 cols

    function grid(uint64 d) internal pure returns (uint32) {
        // casting to 'uint32' cannot lose bits: GRID_MASK is 0x0FFFFFFF, so the masked value is 28 bits
        // forge-lint: disable-next-line(unsafe-typecast)
        return uint32(d & GRID_MASK);
    }

    function x(uint64 d) internal pure returns (uint8) {
        return uint8((d >> 28) & 0xFF); // 30..170 raw
    }

    function yRaw(uint64 d) internal pure returns (uint8) {
        return uint8((d >> 36) & 0x7F); // 0..95
    }

    function y(uint64 d) internal pure returns (uint8) {
        return 55 + yRaw(d); // 55..150
    }

    function scaleRaw(uint64 d) internal pure returns (uint8) {
        return uint8((d >> 43) & 0x1F); // 0..26
    }

    function scale(uint64 d) internal pure returns (uint16) {
        return 70 + 5 * uint16(scaleRaw(d)); // hundredths, 70..200
    }

    function ground(uint64 d) internal pure returns (uint8) {
        return uint8((d >> 48) & 0xF); // 0..9
    }

    function horizon(uint64 d) internal pure returns (uint8) {
        return uint8((d >> 52) & 0x3); // 0..2
    }

    function light(uint64 d) internal pure returns (uint8) {
        return uint8((d >> 54) & 0x3); // 0..3
    }

    function tone(uint64 d) internal pure returns (uint8) {
        return uint8((d >> 56) & 0x7); // 0..5
    }

    function wing(uint64 d) internal pure returns (uint8) {
        return uint8((d >> 59) & 0xF); // 0..9
    }

    function reserved(uint64 d) internal pure returns (bool) {
        return (d >> 63) != 0;
    }

    // ---- ward record (uint256) -----------------------------------------------------------------
    function design(uint256 r) internal pure returns (uint64) {
        // casting to 'uint64' cannot lose bits: masked to 0x7FFFFFFFFFFFFFFF, so the value is 63 bits
        // forge-lint: disable-next-line(unsafe-typecast)
        return uint64(r & 0x7FFFFFFFFFFFFFFF);
    }

    function mintIndex(uint256 r) internal pure returns (uint8) {
        // the truncation IS the field read, not lost precision: pack() puts idx at bits 64..71 and the
        // minter at 72..231, so casting to 'uint8' after the shift discards the minter by design
        // forge-lint: disable-next-line(unsafe-typecast)
        return uint8(r >> 64);
    }

    function minter(uint256 r) internal pure returns (address) {
        // casting to 'uint160' cannot lose bits: pack() writes the address at bits 72..231 and nothing
        // above 231, so after the shift only zeros sit above the 160 bits kept
        // forge-lint: disable-next-line(unsafe-typecast)
        return address(uint160(r >> 72));
    }

    function pack(uint64 d, uint8 idx, address m) internal pure returns (uint256) {
        return uint256(d) | (uint256(idx) << 64) | (uint256(uint160(m)) << 72);
    }

    // ---- extra data (uint96, Solady per-token slot) --------------------------------------------
    function admittedBlock(uint96 e) internal pure returns (uint32) {
        // the truncation IS the field read: State._afterTokenTransfer packs admitted at bits 0..31 and
        // lastTransfer at 32..63, so casting to 'uint32' discards lastTransfer by design
        // forge-lint: disable-next-line(unsafe-typecast)
        return uint32(e);
    }

    function lastTransferBlock(uint96 e) internal pure returns (uint32) {
        // casting to 'uint32' cannot lose bits: the only writer stores uint96(uint32(block.number)) at
        // bits 32..63, so bits 64..95 are always zero and the shift leaves 32 significant bits
        // forge-lint: disable-next-line(unsafe-typecast)
        return uint32(e >> 32);
    }

    // ---- salt -----------------------------------------------------------------------------------
    function salt(address m, uint8 idx) internal pure returns (bytes32) {
        return keccak256(abi.encodePacked(m, idx));
    }
}
