// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Vm} from "forge-std/Vm.sol";

/// @notice Etches a file written by `tools/bytecode-fixtures.sh`, after holding it to the length
/// and codehash its PROVENANCE.md row states. A fixture etched at the wrong address, or one that
/// is not the contract it claims to be, can still answer a call: these two checks are what tell a
/// measurement of the real contract from a measurement of something else.
library BytecodeFixture {
    Vm private constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));

    error FixtureLength(string path, uint256 got, uint256 want);
    error FixtureCodehash(string path, bytes32 got, bytes32 want);

    function etch(address target, string memory path, uint256 length, bytes32 codehash) internal {
        // The script writes one `cast code` line per file, and `parseBytes` refuses the newline.
        bytes memory code = vm.parseBytes(vm.trim(vm.readFile(path)));
        if (code.length != length) revert FixtureLength(path, code.length, length);
        if (keccak256(code) != codehash) revert FixtureCodehash(path, keccak256(code), codehash);
        vm.etch(target, code);
    }
}
