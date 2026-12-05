// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Script, console} from "forge-std/Script.sol";
import {SSTORE2} from "solady/utils/SSTORE2.sol";
import {App} from "../../src/App.sol";

/// Uploads app/dist/index.html.gz (or index.html) as SSTORE2 chunks and points App at them.
/// forge script scripts/forge/Chunks.s.sol --rpc-url $RPC --broadcast
/// env: APP (App address), GZIP (default true), MAX_CHUNK (default 24000)
/// Needs read access to ./app/dist in foundry.toml `fs_permissions`.
///
/// The chunks are written by the broadcaster, outside `App`, so nothing `App` serves moves until the one
/// `setChunks`, and a run that stops part-way leaves the old document up.
contract Chunks is Script {
    /// Write the chunks, then point App at them. The broadcaster has to own App.
    function run() external {
        App app = App(vm.envAddress("APP"));
        bool gz = vm.envOr("GZIP", true);
        bytes memory data = _payload(gz);

        vm.startBroadcast();
        address[] memory ptrs = _write(data, _maxChunk());
        app.setChunks(ptrs, gz);
        vm.stopBroadcast();

        console.log("html() bytes", bytes(app.html()).length);
    }

    /// Write the chunks and stop, with `--sig "write()"`: for an App a vault owns. Any funded key can
    /// send it, because a chunk does nothing until App's owner points at it. `make upload-calldata`
    /// checks what it wrote and prints the one call the vault signs. Gzip only, as that tool is.
    function write() external {
        bytes memory data = _payload(true);

        vm.startBroadcast();
        address[] memory ptrs = _write(data, _maxChunk());
        vm.stopBroadcast();

        string memory list = vm.toString(ptrs[0]);
        for (uint256 i = 1; i < ptrs.length; ++i) {
            list = string.concat(list, ",", vm.toString(ptrs[i]));
        }
        console.log(string.concat("POINTERS=", list));
    }

    function _payload(bool gz) internal view returns (bytes memory data) {
        data = vm.readFileBinary(gz ? "app/dist/index.html.gz" : "app/dist/index.html");
        console.log("payload bytes", data.length);
    }

    /// One value decides the cut, and it is `mk/20-dapp.mk`'s MAX_CHUNK, which the build already
    /// reports against and exports. A constant here is a second copy of the same number: a project
    /// that raises the build's chunk size would keep uploading at the old one and the mismatch would
    /// show up as a chunk count, not as an error.
    function _maxChunk() internal view returns (uint256 maxChunk) {
        maxChunk = vm.envOr("MAX_CHUNK", uint256(24_000));
        // Checked before anything is broadcast, because the failure otherwise arrives as an
        // out-of-gas or a revert from inside SSTORE2 after real transactions have landed. The upper
        // bound is the 24,576-byte code limit less the 1-byte STOP prefix `SSTORE2.write` writes.
        require(
            maxChunk >= 1 && maxChunk <= 24_575,
            "MAX_CHUNK must be 1..24575 (24576-byte code limit, less SSTORE2's prefix byte)"
        );
    }

    /// Each chunk is one contract creation by the caller, which is why `test/Chunks.t.sol` can run it.
    function _write(bytes memory data, uint256 maxChunk) internal returns (address[] memory ptrs) {
        // `setChunks` refuses an empty list, but `write()` never reaches it.
        require(data.length != 0, "the payload is empty: look at the build, not the chain");
        uint256 n = (data.length + maxChunk - 1) / maxChunk;
        ptrs = new address[](n);
        for (uint256 i; i < n; ++i) {
            uint256 start = i * maxChunk;
            uint256 end = start + maxChunk > data.length ? data.length : start + maxChunk;
            bytes memory part = new bytes(end - start);
            for (uint256 j; j < part.length; ++j) {
                part[j] = data[start + j];
            }
            ptrs[i] = SSTORE2.write(part);
            console.log("chunk", i, ptrs[i]);
        }
    }
}
