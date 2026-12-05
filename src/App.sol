// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Ownable} from "solady/auth/Ownable.sol";
import {SSTORE2} from "solady/utils/SSTORE2.sol";
import {Base64} from "solady/utils/Base64.sol";

/// @title App
/// @notice The dapp, hosted by this contract.
///         ERC-8244: `html()` returns the whole document.
///         ERC-5219 / ERC-6944: `request()` serves "/" with a text/html header so web3:// gateways
///         render it at the root.
/// @dev The document lives in SSTORE2 chunks, concatenated at read time. If `gzipped`, `html()` wraps
///      the base64 payload in a bootstrap that inflates it client-side with DecompressionStream.
contract App is Ownable {
    struct KeyValue {
        string key;
        string value;
    }

    address[] public chunks;
    bool public gzipped;
    bool public locked;
    string public version;

    event ChunksSet(uint256 count, bool gzipped);
    event VersionSet(string version);
    event AppLocked();

    error Locked();
    /// @dev A pointer holding no code. `SSTORE2.read` on one expands memory past any block gas limit,
    ///      so `html()` and `request()` would run out of gas for every caller.
    error CodelessChunk(address ptr);
    /// @dev A pointer that holds code but is not an SSTORE2 chunk: its first byte is not the `STOP`
    ///      `SSTORE2.write` prefixes. The case that matters is an EIP-7702 delegation designator,
    ///      `0xef0100‖address`: it has code, so `code.length` admits it, and its key holder can
    ///      re-point or clear it after `lock()`, changing or breaking what `html()` serves. EIP-3541
    ///      means no deployed contract begins with `0xef`, and `SSTORE2.read` discards byte 0, so a
    ///      pointer that fails this check could never have been read correctly.
    error ForeignChunk(address ptr);
    /// @dev No pointers at all: `html()` would return an empty document.
    error EmptyDocument();
    /// @dev A chunk holding no bytes: only the `STOP` prefix `SSTORE2.write` adds. A document of
    ///      such chunks is empty, and `lock()` would freeze it so. `setChunks` refuses one on the way
    ///      in; `lock()` checks again, because a pointer can be re-etched after it was accepted.
    error EmptyChunk(address ptr);

    constructor(address owner_, string memory version_) {
        _initializeOwner(owner_);
        version = version_;
    }

    /// @dev Every byte of the bootstrap is load-bearing and `test_gzipBootstrap` pins all of it.
    ///      It swaps the document in with `DOMParser`, not `document.open()`, which orphans an
    ///      extension wallet's content script. `DOMParser` marks the scripts it builds non-executable,
    ///      so each is re-created; `replaceWith` runs an inline script synchronously on insertion,
    ///      which preserves document order for inline, attribute-free scripts and nothing else.
    function html() public view returns (string memory) {
        bytes memory doc = _raw();
        if (!gzipped) return string(doc);
        return string.concat(
            '<!DOCTYPE html><html><head><meta charset="utf-8"><title>app</title></head><body><script>',
            '(async()=>{const b=atob("',
            Base64.encode(doc),
            '");',
            "const u=new Uint8Array(b.length);for(let i=0;i<b.length;i++)u[i]=b.charCodeAt(i);",
            "const t=await new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'))).text();",
            "const d=new DOMParser().parseFromString(t,'text/html');",
            "document.replaceChild(document.importNode(d.documentElement,true),document.documentElement);",
            "for(const s of[...document.querySelectorAll('script')]){const n=document.createElement('script');",
            "for(const a of s.attributes)n.setAttribute(a.name,a.value);",
            "n.textContent=s.textContent;s.replaceWith(n);}})();",
            "</script></body></html>"
        );
    }

    function resolveMode() external pure returns (bytes32) {
        return "5219";
    }

    function request(string[] memory resource, KeyValue[] memory)
        external
        view
        returns (uint16 statusCode, string memory body, KeyValue[] memory headers)
    {
        bool root = resource.length == 0
            || (resource.length == 1 && (_eq(resource[0], "") || _eq(resource[0], "index.html")));
        if (!root) return (404, "", new KeyValue[](0));
        headers = new KeyValue[](1);
        headers[0] = KeyValue("Content-Type", "text/html; charset=utf-8");
        return (200, html(), headers);
    }

    /// @notice Replace the whole pointer list. The chunks are written first, by anyone, with
    ///         `SSTORE2.write`, so nothing served moves until this one call.
    /// @dev The pointers arrive from calldata, so each is checked to be a chunk.
    function setChunks(address[] calldata ptrs, bool gzipped_) external onlyOwner {
        if (locked) revert Locked();
        if (ptrs.length == 0) revert EmptyDocument();
        delete chunks;
        for (uint256 i; i < ptrs.length; ++i) {
            _requireChunk(ptrs[i]);
            chunks.push(ptrs[i]);
        }
        gzipped = gzipped_;
        emit ChunksSet(ptrs.length, gzipped_);
    }

    function setVersion(string calldata v) external onlyOwner {
        if (locked) revert Locked();
        version = v;
        emit VersionSet(v);
    }

    /// @notice Freeze the document permanently. One-way.
    /// @dev Re-checks that the document is readable rather than trusting `setChunks`: a one-way door
    ///      should not depend on a guarantee stated in another function. Not an `html()` call, which
    ///      is unbounded gas and would fail for size rather than correctness.
    function lock() external onlyOwner {
        uint256 n = chunks.length;
        if (n == 0) revert EmptyDocument();
        for (uint256 i; i < n; ++i) {
            _requireChunk(chunks[i]);
        }
        locked = true;
        emit AppLocked();
    }

    function chunkCount() external view returns (uint256) {
        return chunks.length;
    }

    /// @dev Code, the first byte `SSTORE2.write` prefixes, and at least one byte after it. Both doors
    ///      use this: a pointer that holds no code cannot be read at all, one whose byte 0 is not
    ///      `STOP` is not a chunk, and one holding only that byte adds nothing to the document.
    function _requireChunk(address ptr) private view {
        uint256 n;
        bytes32 first;
        /// @solidity memory-safe-assembly
        assembly {
            n := extcodesize(ptr)
            extcodecopy(ptr, 0x00, 0x00, 0x01)
            first := mload(0x00)
        }
        if (n == 0) revert CodelessChunk(ptr);
        if (first[0] != 0x00) revert ForeignChunk(ptr);
        if (n == 1) revert EmptyChunk(ptr);
    }

    function _raw() internal view returns (bytes memory out) {
        uint256 n = chunks.length;
        for (uint256 i; i < n; ++i) {
            out = bytes.concat(out, SSTORE2.read(chunks[i]));
        }
    }

    function _eq(string memory a, string memory b) private pure returns (bool) {
        return keccak256(bytes(a)) == keccak256(bytes(b));
    }
}
