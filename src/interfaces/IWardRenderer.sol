// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

/// @notice Pure renderer. Reads nothing from State; everything it needs arrives as arguments.
interface IWardRenderer {
    /// @dev Full data: URI (JSON with base64 SVG image and attributes).
    function tokenURI(uint256 id, uint256 record, uint96 extra) external view returns (string memory);

    /// @dev Raw SVG for the given inputs. Callable before mint with the exact values mint will store.
    ///      This is the parity surface the dapp's JS renderer is diffed against.
    function preview(uint64 design, address minter, uint8 mintIndex) external view returns (string memory);
}
