# State — encoding spec v0.1

work no. 003 · dnzn labs

Three contracts. Every number below is normative; the contracts, the dapp, and the parity test all read from this file.

## 1. The design word — `uint64`

What the minter chose. Packed little-end first (bit 0 is the lowest).

| bits | width | field | range | notes |
|---|---|---|---|---|
| 0–27 | 28 | grid | bitmap | 7 rows × 4 columns (cols 0–3); col c mirrors to col 6−c at render. bit = row·4 + col |
| 28–35 | 8 | x | 30–170 | raw coordinate |
| 36–42 | 7 | y | 0–95 | y = 55 + v; valid to 150 |
| 43–47 | 5 | scale | 0–26 | s = 70 + 5v, in hundredths (0.70–2.00) |
| 48–51 | 4 | ground | 0–9 | ash graphite olive oxblood slate tobacco moss plum iron bone |
| 52–53 | 2 | horizon | 0–2 | high low none |
| 54–55 | 2 | light | 0–3 | none slit cone glow |
| 56–58 | 3 | tone | 0–5 | bone green rust lilac sodium ash |
| 59–62 | 4 | wing | 0–9 | veil wrap hair hood bars plate sunken rim ink doubled |
| 63 | 1 | reserved | 0 | must be zero |

`validate()` rejects any out-of-range field and any nonzero reserved bit.

## 2. The ward record — one storage slot

Written once at mint. `uint256`.

| bits | width | field |
|---|---|---|
| 0–62 | 63 | design |
| 63 | 1 | zero |
| 64–71 | 8 | mintIndex — this minter's nth ward, 0-based |
| 72–231 | 160 | minter |
| 232–255 | 24 | zero |

`lastTransferBlock` and `admittedBlock` are not in the record. They ride in Solady ERC721's per-token `_extraData` (96 bits, stored in the ownership slot, written by the same SSTORE that moves ownership — free on transfer). Layout: bits 0–31 admittedBlock, 32–63 lastTransferBlock. `mintIndex` per minter rides in Solady's per-address `_aux` (balance slot, same trick).

Result: mint writes the record slot, the ownership slot, the balance slot, one shared wing-count slot, and the `totalMinted` counter. Nothing else.

## 3. Salt and hand

```
salt = keccak256(abi.encodePacked(minter, mintIndex))
```

Derived, never stored. The hand is a pure function of `(minter, salt, design)`:

| trait | source | derivation |
|---|---|---|
| pull direction | minter | sx = bit 0 of address ? +1 : −1 · sy = bit 4 ? +1 : −1 |
| tint | minter | (address >> 8) mod 6 → tint table |
| pull magnitude | salt | mx = sx · (salt[0] & 1 ? 2 : 3) · my = sy · (salt[1] & 1 ? 2 : 3) |
| tilt | salt | table[salt[2] & 15] = {0,0,0,0,0,0,3,−3,3,−3,5,−5,3,−3,0,0}; plate forces −3 if 0; doubled forces 0 |
| texture | salt | table[salt[3] mod 10] = {h45×4, h135×3, dots, none×2} |
| watcher | salt | salt[4] & 15 == 0 |
| double pull | salt | salt[5] & 15 == 1 and wing ≠ doubled |

Same minter, same design, different `mintIndex` → same direction and tint, different everything else. That is the collector's signature.

## 4. Wing rules — constants in code

| wing | cap | anchor (x,y) | min s | max s | needs light | fixed |
|---|---|---|---|---|---|---|
| veil | 40 | 0, 8 | | | | |
| wrap | 32 | 0, 15 | | | | |
| hair | 36 | 0, 12 | | | | |
| hood | 40 | 0, 3 | | | | |
| bars | 18 | 0, 8 | 1.50 | | | |
| plate | 18 | 0, 0 | 1.50 | | | |
| sunken | 10 | 0, −18 | | | | yes: x 100, y 135 (raw 80), s 1.60 (raw 18), horizon high; the renderer draws r = 60 regardless, and the head group at 1.58 (60 ÷ 38, so it fills that r) — `placement` reports the drawn 1.58, not the encoded 1.60 |
| rim | 10 | 0, 0 | | | yes | |
| ink | 28 | 0, 4 | | | | |
| doubled | 24 | 0, 0 | | 1.20 | | |

Sum 256. Anchors are in head units (r = 38). Admitted counts for all ten wings pack into one `uint256` (10 × 9 bits) — one warm SSTORE per mint. Counts never decrease; `burn` does not free a slot.

## 5. Validation reason codes

`validate(uint64) → uint8`. `mint` reverts with the same code.

| code | reason |
|---|---|
| 0 | ok |
| 1 | wing out of range |
| 2 | wing full |
| 3 | scale below wing minimum |
| 4 | scale above wing maximum |
| 5 | wing needs a light |
| 6 | wing placement is fixed |
| 7 | x out of range |
| 8 | y out of range |
| 9 | enum out of range (ground, horizon, light, tone) |
| 10 | reserved bit set |
| 11 | wrong fee |
| 12 | sold out |

## 6. Interfaces

**`setRenderer` emits `BatchMetadataUpdate(1, totalMinted)`, and only when `totalMinted != 0`.**
ERC-4906's `BatchMetadataUpdate(fromTokenId, toTokenId)` announces a range whose metadata changed;
`(1, 256)` would announce 256 tokens when as few as one may exist, and the extra ids are ones an
indexer cannot resolve. `(1, totalMinted)` announces exactly the range that does. The guard is not an
optimisation: without it a swap before the first mint emits `(1, 0)`, an inverted range, which is
worse than silence.

### State (ERC-721, Solady)

```
name() → "State"          symbol() → "WARD"        MAX = 256   FEE = 0.005 ether
mint(uint64 design) payable → uint256 id           // ids 1..256
totalMinted() view → uint256                          // ids 1..totalMinted; burned ids stay consumed
burn(uint256 id)                                    // owner or approved
validate(uint64 design) view → uint8
wing(uint8 i) view → (uint16 cap, uint16 admittedCount, uint8 minS, uint8 maxS, bool needsLight, bool isFixed, int8 ax, int8 ay)
admitted() view → uint16[10]                          // §4's packed counts, unpacked; the name `wing()` cannot use
record(uint256 id) view → uint256
mintCount(address) view → uint8                       // next mintIndex for that wallet
extra(uint256 id) view → uint96                       // §2's _extraData: admittedBlock, lastTransferBlock
dump() view → (uint256[] records, address[] owners, uint96[] extras)   // index = id − 1; zero if burned
tokenURI(uint256 id) view → string                    // delegates to renderer
contractURI() view → string                           // {"name":"The State Collection",...}
setRenderer(address) · lockRenderer()                 // emits BatchMetadataUpdate(1, totalMinted), only when totalMinted != 0;
                                                      // the lock refuses a renderer with no code or a delegation, and an unset contractURI
setPayee(address) · lockPayee()                       // the fee destination
withdraw()                                            // to payee, anyone may call
supportsInterface: 721, 721Metadata, 4906
```

Two of `wing()`'s output names are not the words this document uses elsewhere, and cannot be. `fixed`
is reserved in Solidity, so the output is `isFixed`. `admitted` collides with the `admitted()`
accessor on the same contract, so the output is `admittedCount`; §4 still calls the quantity
*admitted*. Both are ABI output names, which no caller reads — `app/src/index.html` and
`test/State.t.sol` both destructure `wing()` positionally. Changing either accessor's *name* would
change a selector; these do not.

### IWardRenderer

```
tokenURI(uint256 id, uint256 record, uint96 extra) view → string
preview(uint64 design, address minter, uint8 mintIndex) view → string   // raw SVG, the parity surface
```

Renderer reads nothing from State. Everything it needs is in the arguments, so `preview` is callable before mint with the exact inputs mint will store.

### App (ERC-8244 + ERC-5219)

```
html() view → string                       // concatenated chunks, inflated client-side if gzipped
request(string[] resource, KeyValue[] params) view → (uint16 status, string body, KeyValue[] headers)
                                           // "/" → 200, html(), content-type text/html; else 404
setChunks(address[] pointers, bool gzipped) · lock()   // pointers written beforehand with SSTORE2.write, by anyone;
                                           // both refuse a pointer that is not a chunk or holds no bytes
chunkCount() view → uint256
setVersion(string) · version() view → string   // "v0.1", shown in the footer
resolveMode() pure → bytes32               // "5219", so web3:// clients know request() exists
```

## 7. Metadata JSON (from the renderer)

```
name        "Ward #001"
description one dry sentence
image       data:image/svg+xml;base64,…
attributes  wing · leak (cell count or "none") · leak tone · placement "x y s" · ground · horizon · light
            pull (direction + tint) · tilt · texture · watcher · double pull
```

No minter address in attributes; it is readable from `record()` and it is not a trait.

## 8. Parity

The dapp renders locally while dragging and shows `preview()` on the mint page. Those must agree. Test:

1. `app/src/render.js` exports `layers(cfg, hand)` and `svg(cfg, hand)`; the same file is inlined into the dapp.
2. `test/Parity.t.sol` iterates a fixture list of (design, minter, mintIndex) — every wing, both scale ends, every light, a sunken, an empty grid, a full grid — asserts each `preview()` is non-empty and opens with `<svg`, and writes its output to `out/`.
3. `test/parity.mjs` renders the same fixtures through `svg()` and diffs byte-for-byte. Whitespace is significant; the only normalisation is a `trim()` of the SVG as read back from the fixture file.

The same pair pins the dapp's wing table: `Parity.t.sol` writes every `wing(i)` constant, and `parity.mjs` diffs them against `render.js` `RULES` and `ANCHOR`, which the dapp uses in place of reading `wing()`.

CI fails on any diff. The renderer is not lockable until parity has passed on the final path tables.

## 9. Repo and dev loop

```
state/
  src/State.sol  src/WardRenderer.sol  src/App.sol  src/interfaces/IWardRenderer.sol
  src/lib/Design.sol  src/lib/Hand.sol  src/lib/Palette.sol  src/lib/Num.sol
  scripts/forge/Deploy.s.sol    // Renderer → State → setRenderer
  scripts/forge/DeployApp.s.sol // App
  scripts/forge/Chunks.s.sol    // reads app/dist/index.html(.gz) → SSTORE2 pointers
  test/State.t.sol  test/Renderer.t.sol  test/App.t.sol  test/Parity.t.sol
  test/parity.mjs  test/*.test.mjs
  app/src/index.html  app/src/render.js  app/build.mjs  app/inline-scripts.mjs   // inline, minify → gzip → dist
  tools/chain-doc.mjs  tools/harness.mjs   // need a chain or a browser; not run in CI
```

Dev: `make serve` (the README has the rest). Public networks: `RUNBOOK.md`.

The `contractURI` image is ward #1's own, read off the chain when the URI is built (`tools/contract-uri.mjs`).
