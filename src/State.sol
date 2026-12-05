// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {ERC721} from "solady/tokens/ERC721.sol";
import {Ownable} from "solady/auth/Ownable.sol";
import {SafeTransferLib} from "solady/utils/SafeTransferLib.sol";
import {Design} from "./lib/Design.sol";
import {IWardRenderer} from "./interfaces/IWardRenderer.sol";

/// @title State
/// @notice 256 wards. The minter chooses the design; the hand is salted by the minter's wallet.
///         work no. 003 · dnzn labs
/// @dev Storage per ward is one slot (the record). Admitted/last-transfer blocks live in Solady's
///      per-token extraData (ownership slot); the per-minter mint index lives in Solady's per-address
///      aux (balance slot). Both are written by SSTOREs the token already performs.
contract State is ERC721, Ownable {
    using Design for uint64;
    using Design for uint256;

    // ---- constants ------------------------------------------------------------------------------
    uint256 public constant MAX = 256;
    uint256 public constant FEE = 0.005 ether;
    uint8 public constant WINGS = 10;

    // wing ids
    uint8 internal constant VEIL = 0;
    uint8 internal constant WRAP = 1;
    uint8 internal constant HAIR = 2;
    uint8 internal constant HOOD = 3;
    uint8 internal constant BARS = 4;
    uint8 internal constant PLATE = 5;
    uint8 internal constant SUNKEN = 6;
    uint8 internal constant RIM = 7;
    uint8 internal constant INK = 8;
    uint8 internal constant DOUBLED = 9;

    // validation reason codes (spec §5)
    uint8 public constant OK = 0;
    uint8 public constant E_WING = 1;
    uint8 public constant E_WING_FULL = 2;
    uint8 public constant E_SCALE_MIN = 3;
    uint8 public constant E_SCALE_MAX = 4;
    uint8 public constant E_NEEDS_LIGHT = 5;
    uint8 public constant E_FIXED = 6;
    uint8 public constant E_X = 7;
    uint8 public constant E_Y = 8;
    uint8 public constant E_ENUM = 9;
    uint8 public constant E_RESERVED = 10;
    uint8 public constant E_FEE = 11;
    uint8 public constant E_SOLD_OUT = 12;

    // sunken is placed for you (spec §4): x 100, y 135 (raw 80), s 1.60 (raw 18), horizon high (0)
    uint8 internal constant SUNKEN_X = 100;
    uint8 internal constant SUNKEN_Y_RAW = 80;
    uint8 internal constant SUNKEN_S_RAW = 18;

    // ---- storage --------------------------------------------------------------------------------
    uint256 public totalMinted; // ids are 1..totalMinted; burned ids stay consumed
    uint256 public burned; // wards burned so far; counted in _afterTokenTransfer, see there
    uint256 internal _admitted; // ten 9-bit counters, wing i at bits [9i, 9i+9)
    mapping(uint256 => uint256) internal _record;

    IWardRenderer public renderer;
    bool public rendererLocked;
    address public payee;
    bool public payeeLocked;
    string internal _contractURI;

    // ---- events ---------------------------------------------------------------------------------
    event Admitted(uint256 indexed id, address indexed minter, uint64 design, uint8 wing);
    event RendererSet(address renderer);
    event RendererLocked();
    event PayeeSet(address payee);
    event PayeeLocked();
    event ContractURIUpdated(); // ERC-7572 — no parameters; the URI is read back from contractURI()
    event BatchMetadataUpdate(uint256 _fromTokenId, uint256 _toTokenId); // EIP-4906

    // ---- errors ---------------------------------------------------------------------------------
    error Invalid(uint8 code);
    error Locked();
    error NoRenderer();
    error NoContractURI();
    /// @dev The renderer is an EIP-7702 delegation, which its key holder can re-point after the lock.
    error DelegatedRenderer();
    error InvalidPayee();

    constructor(address payee_, address owner_) {
        _initializeOwner(owner_);
        _checkPayee(payee_);
        payee = payee_;
        emit PayeeSet(payee_);
    }

    // ---- metadata -------------------------------------------------------------------------------
    function name() public pure override returns (string memory) {
        return "State";
    }

    function symbol() public pure override returns (string memory) {
        return "WARD";
    }

    function tokenURI(uint256 id) public view override returns (string memory) {
        if (!_exists(id)) revert TokenDoesNotExist();
        if (address(renderer) == address(0)) revert NoRenderer();
        return renderer.tokenURI(id, _record[id], _getExtraData(id));
    }

    function contractURI() external view returns (string memory) {
        return _contractURI;
    }

    // ---- wing rules (spec §4) — constants in code, not storage ---------------------------------
    /// @return cap  total admissions allowed
    /// @return admittedCount  admissions so far (never decreases); spec §4 calls this `admitted`
    /// @return minS  lower scale bound as raw 0..26 (0 = unbounded)
    /// @return maxS  upper scale bound as raw 0..26 (0 = unbounded)
    /// @return needsLight  light must not be `none`
    /// @return isFixed  placement is dictated (sunken)
    /// @return ax  leak anchor x in head units
    /// @return ay  leak anchor y in head units
    function wing(uint8 i)
        public
        view
        returns (
            uint16 cap,
            uint16 admittedCount,
            uint8 minS,
            uint8 maxS,
            bool needsLight,
            bool isFixed,
            int8 ax,
            int8 ay
        )
    {
        if (i >= WINGS) revert Invalid(E_WING);
        admittedCount = uint16((_admitted >> (9 * i)) & 0x1FF);
        if (i == VEIL) return (40, admittedCount, 0, 0, false, false, 0, 8);
        if (i == WRAP) return (32, admittedCount, 0, 0, false, false, 0, 15);
        if (i == HAIR) return (36, admittedCount, 0, 0, false, false, 0, 12);
        if (i == HOOD) return (40, admittedCount, 0, 0, false, false, 0, 3);
        if (i == BARS) return (18, admittedCount, 16, 0, false, false, 0, 8); // s >= 1.50
        if (i == PLATE) return (18, admittedCount, 16, 0, false, false, 0, 0); // s >= 1.50
        if (i == SUNKEN) return (10, admittedCount, 0, 0, false, true, 0, -18);
        if (i == RIM) return (10, admittedCount, 0, 0, true, false, 0, 0);
        if (i == INK) return (28, admittedCount, 0, 0, false, false, 0, 4);
        return (24, admittedCount, 0, 10, false, false, 0, 0); // DOUBLED, s <= 1.20
    }

    // ---- validation (spec §5) -------------------------------------------------------------------
    function validate(uint64 d) public view returns (uint8) {
        if (d.reserved()) return E_RESERVED;
        uint8 w = d.wing();
        if (w >= WINGS) return E_WING;
        if (d.ground() > 9 || d.horizon() > 2 || d.tone() > 5) return E_ENUM; // light is 2 bits, always 0..3
        uint8 px = d.x();
        if (px < 30 || px > 170) return E_X;
        if (d.yRaw() > 95) return E_Y;
        uint8 s = d.scaleRaw();
        if (s > 26) return E_SCALE_MAX;

        (uint16 cap, uint16 admittedCount, uint8 minS, uint8 maxS, bool needsLight, bool isFixed,,) = wing(w);
        if (totalMinted >= MAX) return E_SOLD_OUT;
        if (admittedCount >= cap) return E_WING_FULL;
        if (minS != 0 && s < minS) return E_SCALE_MIN;
        if (maxS != 0 && s > maxS) return E_SCALE_MAX;
        if (needsLight && d.light() == 0) return E_NEEDS_LIGHT;
        if (isFixed && (px != SUNKEN_X || d.yRaw() != SUNKEN_Y_RAW || s != SUNKEN_S_RAW || d.horizon() != 0)) {
            return E_FIXED;
        }
        return OK;
    }

    // ---- mint / burn ----------------------------------------------------------------------------
    function mint(uint64 d) external payable returns (uint256 id) {
        if (msg.value != FEE) revert Invalid(E_FEE);
        uint8 code = validate(d);
        if (code != OK) revert Invalid(code);

        uint8 w = d.wing();
        id = ++totalMinted;
        uint8 idx = uint8(_getAux(msg.sender)); // this minter's nth ward, 0-based
        _setAux(msg.sender, uint224(idx) + 1); // written into the balance slot by the same mint
        _record[id] = Design.pack(d, idx, msg.sender);
        _admitted += uint256(1) << (9 * w);
        _mint(msg.sender, id); // _afterTokenTransfer stamps admitted/lastTransfer blocks
        emit Admitted(id, msg.sender, d, w);
    }

    /// @notice Owner or approved may burn. The wing's admitted count does not decrease.
    function burn(uint256 id) external {
        _burn(msg.sender, id);
    }

    /// @dev `to == address(0)` is a burn, by Solady's own invariant rather than ours: in Solady
    ///      0.1.26 only `_burn` calls this hook with a zero `to` (ERC721.sol:603). Transfers to the
    ///      zero address revert before reaching it (:309, :804), and mints arrive with
    ///      `from == address(0)` (:481, :518). Counting here rather than in `burn()` holds for any
    ///      future path that reaches `_burn`.
    function _afterTokenTransfer(address from, address to, uint256 id) internal override {
        uint96 bn = uint96(uint32(block.number));
        if (from == address(0)) {
            _setExtraData(id, bn | (bn << 32)); // admitted = lastTransfer = now
        } else {
            _setExtraData(id, (_getExtraData(id) & 0xFFFFFFFF) | (bn << 32)); // keep admitted, bump lastTransfer
        }
        if (to == address(0)) ++burned;
    }

    // ---- reads for the dapp ---------------------------------------------------------------------
    /// @notice The number of wards that exist: every ward minted, less every ward burned.
    /// @dev Cannot underflow. `burned` moves only when `_burn` succeeds, which requires the id to
    ///      exist, and every id that has existed was counted in `totalMinted` when it was minted
    ///      and is never counted again; so `burned <= totalMinted` always holds.
    function totalSupply() public view returns (uint256) {
        return totalMinted - burned;
    }

    function record(uint256 id) external view returns (uint256) {
        return _record[id];
    }

    /// @notice How many wards this address has minted — the next ward's mintIndex, which fixes its salt.
    function mintCount(address m) external view returns (uint8) {
        return uint8(_getAux(m));
    }

    function extra(uint256 id) external view returns (uint96) {
        return _getExtraData(id);
    }

    /// @notice The whole collection in one call. Index = id − 1. Zero record / zero owner for a burned id.
    /// @dev Fine at MAX = 256 (8 KB of records). Do not copy this pattern into a large collection.
    function dump() external view returns (uint256[] memory records, address[] memory owners, uint96[] memory extras) {
        uint256 n = totalMinted;
        records = new uint256[](n);
        owners = new address[](n);
        extras = new uint96[](n);
        for (uint256 i; i < n; ++i) {
            uint256 id = i + 1;
            if (_exists(id)) {
                records[i] = _record[id];
                owners[i] = _ownerOf(id);
                extras[i] = _getExtraData(id);
            }
        }
    }

    function admitted() external view returns (uint16[10] memory out) {
        for (uint8 i; i < WINGS; ++i) {
            out[i] = uint16((_admitted >> (9 * i)) & 0x1FF);
        }
    }

    // ---- owner: renderer / payee / contractURI --------------------------------------------------
    function setRenderer(address r) external onlyOwner {
        if (rendererLocked) revert Locked();
        renderer = IWardRenderer(r);
        emit RendererSet(r);
        // A range over ids, so totalMinted and not totalSupply(): burned ids are still inside it.
        if (totalMinted != 0) emit BatchMetadataUpdate(1, totalMinted);
    }

    /// @dev Each check guards what the lock makes permanent. A renderer with no code makes every
    ///      `tokenURI` revert for good, and code that begins `0xef` is an EIP-7702 delegation, which
    ///      its key holder can re-point after the lock; EIP-3541 means no contract's code begins so.
    ///      And `setContractURI` closes with this door, so an unset collection URI would stay unset.
    ///      The code is read as `App._requireChunk` reads it: its size, and its first byte.
    function lockRenderer() external onlyOwner {
        address r = address(renderer);
        uint256 n;
        bytes32 first;
        /// @solidity memory-safe-assembly
        assembly {
            n := extcodesize(r)
            extcodecopy(r, 0x00, 0x00, 0x01)
            first := mload(0x00)
        }
        if (n == 0) revert NoRenderer();
        if (first[0] == 0xef) revert DelegatedRenderer();
        if (bytes(_contractURI).length == 0) revert NoContractURI();
        rendererLocked = true;
        emit RendererLocked();
    }

    function setContractURI(string calldata uri) external onlyOwner {
        if (rendererLocked) revert Locked(); // collection metadata freezes with the renderer
        _contractURI = uri;
        emit ContractURIUpdated();
    }

    function setPayee(address p) external onlyOwner {
        if (payeeLocked) revert Locked();
        _checkPayee(p);
        payee = p;
        emit PayeeSet(p);
    }

    function lockPayee() external onlyOwner {
        _checkPayee(payee);
        payeeLocked = true;
        emit PayeeLocked();
    }

    /// @dev `lockPayee()` is a one-way door with no second route out — no `receive()`, no rescue, and
    ///      `withdraw()` is push-only — so every path that can set or freeze `payee` rejects the two
    ///      values `withdraw()` provably cannot deliver to. `address(0)` accepts the raw `CALL` and
    ///      burns the balance; `address(this)` rejects it and strands the balance. A wrong-but-valid
    ///      address is not reachable from here: the runbook proves control before the lock (RUNBOOK.md § The payee proof).
    function _checkPayee(address p) internal view {
        if (p == address(0) || p == address(this)) revert InvalidPayee();
    }

    /// @notice Anyone may push the balance to the payee.
    function withdraw() external {
        SafeTransferLib.safeTransferETH(payee, address(this).balance);
    }

    // ---- interfaces -----------------------------------------------------------------------------
    function supportsInterface(bytes4 id) public view override returns (bool) {
        return id == 0x49064906 || super.supportsInterface(id); // EIP-4906 + 721/165/Metadata
    }
}
