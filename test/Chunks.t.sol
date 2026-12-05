// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test} from "forge-std/Test.sol";
import {App} from "../src/App.sol";
import {Chunks} from "../scripts/forge/Chunks.s.sol";

/// The upload's own cut-and-write, without the file read and the broadcast around it.
contract ChunksHarness is Chunks {
    function writeChunks(bytes memory data, uint256 maxChunk) external returns (address[] memory) {
        return _write(data, maxChunk);
    }
}

contract ChunksTest is Test {
    App app;
    ChunksHarness upload;
    address owner = makeAddr("owner");

    function setUp() public {
        app = new App(owner, "v1");
        upload = new ChunksHarness();
    }

    function _put(bytes memory doc, uint256 maxChunk) internal returns (address[] memory ptrs) {
        ptrs = upload.writeChunks(doc, maxChunk);
        vm.prank(owner);
        app.setChunks(ptrs, false);
    }

    /// @dev The property the upload exists to keep: what `App` serves does not move while the next
    ///      document's chunks are being written, and it moves whole.
    function test_aReuploadServesTheOldDocumentUntilSetChunks() public {
        _put("<p>the old document</p>", 10);

        address[] memory next = upload.writeChunks("<p>a longer new document</p>", 10);
        string memory during = app.html();
        uint256 countDuring = app.chunkCount();
        vm.prank(owner);
        app.setChunks(next, false);

        assertEq(during, "<p>the old document</p>");
        assertEq(countDuring, 3);
        assertEq(app.html(), "<p>a longer new document</p>");
    }

    /// @dev At the boundary and either side of it, so the last chunk is neither dropped nor empty.
    function test_theCutKeepsEveryByte() public {
        bytes memory letters = "abcdefghijklmnopqrstu";
        for (uint256 len = 9; len <= 21; ++len) {
            bytes memory doc = new bytes(len);
            for (uint256 i; i < len; ++i) {
                doc[i] = letters[i];
            }

            address[] memory ptrs = _put(doc, 10);

            assertEq(ptrs.length, len <= 10 ? 1 : len <= 20 ? 2 : 3);
            assertEq(app.html(), string(doc));
        }
    }

    function test_anEmptyPayloadIsRefused() public {
        vm.expectRevert("the payload is empty: look at the build, not the chain");
        upload.writeChunks("", 10);
    }
}
