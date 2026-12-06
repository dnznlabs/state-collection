# Security Audit — WardRenderer (State collection metadata renderer)

**LeftClaw job:** 1288 · **Date:** 2026-12-06 · **Method:** two-phase audit v3 (x-ray pre-scan → context → breadth → depth → reconciliation)

## Audit target

- **On-chain source:** `0x6263A9276Ce0477b4b47c225C876a70De620d376` on Ethereum mainnet (chain id 1), contract name `WardRenderer`.
- **Where the source came from:** Etherscan verified source (https://etherscan.io/address/0x6263A9276Ce0477b4b47c225C876a70De620d376#code). Sourcify had no match for this address at audit time. There is no git repository or commit for this target; the verified bundle is the pin.
- **Compiler:** solc v0.8.26+commit.8a97fa7a, via-IR, optimizer 1000 runs, EVM version cancun.
- **Files in scope (first-party, 603 nSLOC):** `src/WardRenderer.sol` (451 lines), `src/lib/Design.sol` (104), `src/lib/Hand.sol` (58), `src/lib/Palette.sol` (103), `src/lib/Num.sol` (30).
- **Read for context only, not audited:** `src/interfaces/IWardRenderer.sol`, vendored Solady `Base64` / `LibString`, and the calling ERC-721 `State` at `0xF5F6a788a50D74BE48adc76102Cd63F5581Cf289` (chain id 1, verified source).
- **Live state checked at audit time:** `State.renderer()` returns this contract, `State.rendererLocked()` is `false`, `State.totalMinted()` is 2.

Client scope: "pure on-chain tokenURI/metadata renderer used by State. Full review: rendering logic, encoding/escaping, gas."

## Summary

**No Critical, High or Medium issue was found.** For every record that `State.mint` can store, `tokenURI` returns without reverting, and the JSON and SVG are well-formed. No caller-supplied string reaches the output, so there is no injection or escaping problem. The contract holds no funds and has no state, owner or external call.

What the audit did find is a set of places where the **metadata does not describe the image**, one constant that disagrees with `State`, a validation gap that only direct callers can reach, and avoidable gas on the read path. All of them are reachable today, and several were confirmed against the deployed contract with read-only calls. The renderer is **not yet locked**, so each one can still be fixed by deploying a corrected renderer and calling `State.setRenderer` before `State.lockRenderer()` makes the current behaviour permanent.

**Severity counts:** 0 Critical · 0 High · 0 Medium · 7 Low · 11 Informational

| # | Severity | Confidence | Title | Reachable through `State.mint`? |
|---|---|---|---|---|
| L-1 | Low | 95 | "horizon: high" is reported when no floor is drawn, and "high" can sit below "low" | Yes |
| L-2 | Low | 95 | "leak tone" names a colour the leak does not use | Yes |
| L-3 | Low | 85 | Sunken wing is drawn at scale 1.58 / radius 60 while State stores and documents 1.60 | Yes (every sunken ward) |
| L-4 | Low | 70 | "leak" count includes cells hidden under the hair shape or the sunken floor | Yes |
| L-5 | Low | 80 | "watcher: yes" and "light: slit" are reported when the figure fully covers the element | Yes |
| L-6 | Low | 95 | `tokenURI` panics on enum values that `preview` renders; the renderer validates nothing itself | No (direct call only) |
| L-7 | Low | 90 | Read path costs up to ~1.05M gas; `_leak` copies its growing output for every cell | Yes (cost only) |
| I-1 | Informational | 60 | Slit light is drawn on the side opposite to the glow and rim highlight | Yes |
| I-2 | Informational | 90 | Comments disagree with the code (horizon rounding, `Palette.TINTS`, range comments) | n/a |
| I-3 | Informational | 90 | Every wallet-derived trait can be chosen in advance by picking a wallet or mint index | Yes (by design) |
| I-4 | Informational | 85 | Images carry no token identity; a direct call returns a plausible "Ward #N" for any input | Partly |
| I-5 | Informational | 95 | Record decoding ignores bit 63 and bits 232–255 | No |
| I-6 | Informational | 90 | Attribute conventions: all values are strings, "1 cells", composite `placement` and `pull` | Yes |
| I-7 | Informational | 80 | Root `<svg>` has no width/height; the clip group duplicates the viewport; ids are fixed | Yes |
| I-8 | Informational | 90 | Description hard-codes "One of 256 wards" | Yes |
| I-9 | Informational | 95 | Texture derivation has a small modulo bias | n/a |
| I-10 | Informational | 95 | Interface says `view`, implementation is `pure`; the `uint96` argument and two accessors are unused | n/a |
| I-11 | Informational | 90 | `State.lockRenderer()` would make every item above permanent | n/a |

**Reconciliation summary:** Overlap (found by both phases): 9 · Phase-1-only: 9 · Phase-2-only: 0 · Re-examined leads kept: 9, demoted in severity: 2 (I-3, I-4 from Low to Informational), corrected in scope: 1 (L-4) · Coverage holes closed: 0 · Invariants: 13 answered (9 hold, 4 violated, 0 unverified). Reporting floor: every finding of Low severity and above is reported, plus Informational items; an item with confidence below 50 would be listed as a lead, and none fell below 50.

Severity and confidence are separate axes. Severity says what the issue costs if it is real; confidence says how sure we are that it is real and unintended. L-4 and I-1 carry lower confidence because the intended look is defined by a spec (`docs/encoding-spec.md`) and a dapp JS renderer that were not part of the submitted material.

---

## Findings

### L-1 — "horizon: high" is reported when no floor is drawn, and "high" can sit below "low"

**Severity:** Low · **Confidence:** 95 · **Origin:** [both] — phase 1: general, precision-math, erc721, access-control; phase 2: all 12 agents

**Location:** `_ground()` `src/WardRenderer.sol:141`, `_attributes()` `src/WardRenderer.sol:410`

**Description.** For horizon 0 ("high") the floor line follows the figure, and it is dropped when it reaches the bottom of the canvas:

```solidity
        int256 y = hz == 0 ? ((c.cy + c.r + 800 + 50) / 100) * 100 : int256(18500);
        if (y >= 20000) return wall;
```

The attribute is read straight from the design bits and does not know about that cut-off:

```solidity
            _a("horizon", P.horizonName(d.horizon())),
```

With `r = 38·s`, the floor disappears whenever `cy + 38·s ≥ 19150`. This is a large part of the range `State.validate` accepts, not a corner: every design with y = 150 and scale ≥ 1.10, and every design with scale 2.00 and y ≥ 116. Two consequences:

1. **No floor, attribute "high".** The image is byte-identical to the same design with horizon 2 ("none"), but the metadata says "high". Two tokens with identical images carry different traits.
2. **"high" below "low".** When `17750 ≤ cy + 38·s < 19150` the "high" floor starts at y 186–199, lower on the canvas than the fixed "low" floor at 185.

**Proof (confirmed on the deployed contract with `eth_call`).**
- Design: wing 0, x=100, yRaw=95 (y=150), scaleRaw=8 (s=1.10), horizon 0. `cy + r + 850 = 15000 + 4180 + 850 = 20030`, rounded to 20000, so only the wall is drawn. `preview` for horizon 0 and for horizon 2 returned the same string; `tokenURI` returned `"horizon":"high"` for the first and `"horizon":"none"` for the second.
- Design: same with scaleRaw=1 (s=0.75): the floor is `<rect y="187" … height="13">`, while horizon 1 ("low") gives `<rect y="185" … height="15">`.
- Both designs pass `State.validate` (veil has no scale bound; yRaw ≤ 95).

**Recommendation.** Decide what "high" means and make the attribute follow what is drawn. Either report the effective horizon:

```diff
-            _a("horizon", P.horizonName(d.horizon())),
+            _a("horizon", _floorDrawn(c) ? P.horizonName(d.horizon()) : "none"),
```

(where `_floorDrawn` recomputes the same `y` that `_ground` uses and returns `y < 20000`, and returns `true` for the sunken wing), or clamp the line so a "high" floor always exists and never sits below "low":

```diff
         int256 y = hz == 0 ? ((c.cy + c.r + 800 + 50) / 100) * 100 : int256(18500);
-        if (y >= 20000) return wall;
+        if (y > 18500) y = 18500;
```

The second option changes image bytes, so the dapp JS renderer must change with it. If the names are meant to stay, document "high" as "follows the figure".

---

### L-2 — "leak tone" names a colour the leak does not use

**Severity:** Low · **Confidence:** 95 · **Origin:** [both] — phase 1: general, erc721, access-control; phase 2: agents 1–12 (11 as a finding)

**Location:** `_leak()` `src/WardRenderer.sol:278`, `_attributes()` `src/WardRenderer.sol:404`

**Description.** On the plate wing (wing 5) the leak cells are drawn in INK, whatever the tone field says:

```solidity
        string memory fill = P.hex6(c.wing == 5 ? P.INK : c.tone);
```

The attribute ignores the wing:

```solidity
            _a("leak tone", P.toneName(d.tone())),
```

So every plate ward with a leak reports a leak colour that is not in its leak. The same attribute is also emitted when there is no leak at all (`"leak":"none"` next to `"leak tone":"bone"`). For a plate ward with no cone or glow light and no watcher, the tone colour appears nowhere in the image, so six tokens that differ only in tone render identically and carry six different trait values.

**Proof (confirmed on the deployed contract).** Wing 5, scaleRaw 16, x=100, yRaw=50, tone 2, grid `0x1`, horizon 1 — passes `State.validate`. `tokenURI` returned `"leak":"2 cells"`, `"leak tone":"rust"`; the two leak rects are `fill="#0d0e10"` and the rust colour `d46a5a` does not occur in the SVG.

**Recommendation.**

```diff
-            _a("leak tone", P.toneName(d.tone())),
+            _a("leak tone", cells == 0 ? string("none") : c.wing == 5 ? "ink" : P.toneName(d.tone())),
```

Alternatively rename the trait to "tone", since the field also colours the cone, glow, rim stroke and watcher.

---

### L-3 — Sunken wing is drawn at scale 1.58 / radius 60 while State stores and documents 1.60

**Severity:** Low · **Confidence:** 85 · **Origin:** [both] — phase 1: general, precision-math, erc721, access-control; phase 2: all 12 agents (3 as a finding, 9 as a lead)

**Location:** `_ctx()` `src/WardRenderer.sol:66`, `_attributes()` `src/WardRenderer.sol:406`; context: State.sol lines 52–55 and 168

**Description.** For wing 6 the renderer ignores the placement stored in the design word and uses its own constants:

```solidity
        if (c.sunk) {
            c.cx = 10000;
            c.cy = 13500;
            c.s = 158;
            c.r = 6000;
```

`State.validate` accepts exactly one sunken placement and its comment states the scale: `// sunken is placed for you (spec §4): x 100, y 135 (raw 80), s 1.60 (raw 18), horizon high (0)` with `SUNKEN_S_RAW = 18`. `Design.scale` decodes raw 18 as `70 + 5·18 = 160`. Three values therefore exist for one placement:

| Quantity | State / stored record | Renderer |
|---|---|---|
| x, y | 100, 135 | 100, 135 (match) |
| scale | 1.60 | 1.58 |
| head radius | 38·1.60 = 60.8 by the general rule | 60 (and 38·1.58 = 60.04, so it also breaks the renderer's own `r = 38·s`) |

The `placement` attribute prints `100 135 1.58`, which contradicts the design word in the `Admitted` event and in `State.record(id)`. `Design.sol:5` calls its accessors "the single source of truth for the renderer and the dapp"; for sunken wards the renderer does not use them. Any indexer or alternative renderer that decodes the record gets 1.6 and r 60.8, and the byte-parity goal stated at `src/WardRenderer.sol:14` cannot hold for sunken wards unless the JS copies the override. The value 158 is not of the form `70 + 5k`, so no design word can express it.

There is no revert and no malformed output. Confidence is 85, not higher, because 1.58 / 60 may be a deliberate visual choice; if so, the defect is the State comment and the missing documentation, and the `placement` trait still disagrees with the record.

**Proof (confirmed on the deployed contract).** Wing 6, x=100, yRaw=80, scaleRaw=18, horizon 0. `tokenURI` returned `"placement":"100 135 1.58"`, and the SVG contains `scale(1.58)` and `r="60"`.

**Recommendation.** Use one source of truth. If 1.60 is the specification:

```diff
         if (c.sunk) {
             c.cx = 10000;
             c.cy = 13500;
-            c.s = 158;
-            c.r = 6000;
+            c.s = int256(uint256(d.scale())); // 160, what State forces and stores
+            c.r = 38 * c.s;                   // 6080
```

If 1.58 / 60 is the intended art, keep the code, correct the State comment and the spec, and say in the docs that sunken records carry a nominal scale the renderer does not use.

---

### L-4 — "leak" count includes cells hidden under the hair shape or the sunken floor

**Severity:** Low · **Confidence:** 70 · **Origin:** [both] — phase 1: erc721, precision-math; phase 2: agents 2, 5, 6, 9, 11 (leads)

**Location:** `_over()` `src/WardRenderer.sol:354`, `_cells()` `src/WardRenderer.sol:440`, `_sunkFloor()` `src/WardRenderer.sol:383`

**Description.** `_head` draws `_leak` first and `_over` on top of it. For the hair wing, `_over` paints two opaque ink shapes:

```solidity
                '<path d="M-40 -28 Q-34 -50 0 -46 L-5 18 L-10 100 Q-30 106 -48 98 Z" fill="',
```

The hair leak anchor is (0, 12), so the leak rows span y 2.9 to 21.1 in head units. Over those rows the inner edge of the left shape runs from x = −3.82 to x = −5.19. Grid column 0 is drawn at x −9.1…−6.5, entirely under the shape; its mirror (column 6) is under the right shape. Column 1 (x −6.5…−3.9) is mostly covered: fully in the top row, with a visible strip of at most about 1.3 units in the bottom row. `_cells` still counts every set bit:

```solidity
                if ((g >> (rw * 4 + col)) & 1 == 1) n += col == 3 ? 1 : 2;
```

For the sunken wing, the bottom leak row sits at canvas y 116.8…120.9 and `_sunkFloor` draws afterwards at y = 119 and y = 120, covering roughly half of each cell in that row.

Consequences: a hair ward whose grid has only column-0 bits reports up to "14 cells" and shows none; hair designs that differ only in column 0 render the same picture with different trait values.

*Correction to a phase-1 claim:* one checklist agent reported that columns 0 **and** 1 are fully hidden ("14 of 28 bits have no visible effect"). Re-derivation shows only column 0 (7 bits, 14 mirrored cells) is fully hidden; column 1 is partly visible. The finding is reported with the corrected scope.

**Proof.** Hair, grid `0x1111111` (column 0 in all seven rows), x=100, y=100, scale 1.00 — passes `State.validate`. `tokenURI` on the deployed contract returned `"leak":"14 cells"`; all 14 rects have x = −9.1 or x = 6.5, under the hair shapes. Sunken, grid `0x8000000`: the single rect is `y="-11.5"` (canvas 116.8…120.9) with the floor lip at `<rect y="119" … height="2">`.

Confidence is 70 because the spec may define "leak" as cells designed rather than cells visible, and the partial sink of the bottom sunken row may be the intended look.

**Recommendation.** Either count only what the wing can show (apply a per-wing column mask in both `_leak` and `_cells`, which also saves the bytes of the hidden rects), or widen the gap between the hair shapes so all seven columns fit, or document that the count is "cells designed". For the sunken wing, moving the anchor from (0, −18) to (0, −20) clears the floor line; the anchor is duplicated in `State.wing`, so both must change.

---

### L-5 — "watcher: yes" and "light: slit" are reported when the figure fully covers the element

**Severity:** Low · **Confidence:** 80 · **Origin:** [both] — phase 1: general, erc721; phase 2: agent 9 (lead, watcher)

**Location:** `_watcher()` `src/WardRenderer.sol:200`, `_svg()` `src/WardRenderer.sol:112`, `_light()` `src/WardRenderer.sol:161`, `_attributes2()` `src/WardRenderer.sol:426`

**Description.** The watcher is two small circles at fixed canvas positions, and the light is placed without regard to the figure. Both are emitted before the opaque ink figure:

```solidity
            _watcher(c),
            _figures(c),
```

```solidity
            '<circle cx="18" cy="40" r="2.5" fill="',
```

```solidity
                x = c.cx - 40 * c.s;
                if (x < 600) x = 600;
                x -= 1000;
```

For designs `State.validate` accepts, the head and shoulders can cover them completely while the attributes still say `watcher: yes` and `light: slit`. The watcher is a 1-in-16 wallet trait, so a holder can own the rare trait with nothing to show for it. For the rim wing, State's rule that the light must not be "none" is then satisfied by a light nobody can see.

**Proof.**
- *Watcher (confirmed on the deployed contract).* Minter `0x…0a`, mint index 0 (salt byte 4 = `0x40`, so the watcher is on); wing 0, x=30, yRaw=0 (y=55), scaleRaw=0 (s=0.70). The head is `<circle cx="30" cy="55" r="26.6"/>`. The watcher circles at (18, 40) and (29, 40) with r 2.5 reach at most 21.7 and 17.5 from the head centre, inside 26.6. `tokenURI` returned `"watcher":"yes"`.
- *Slit.* Wing 7, x=30, yRaw=0, scaleRaw=26 (s=2.00), light 1. The slit is `<rect x="-4" … width="10">`, so the visible strip is x 0…6. The head (`r="76"` at (30, 55)) covers that strip from the top down to y ≈ 125; the shoulder path `M-78 200 L-62 139 Q30 91 122 139 L138 200 Z` covers it from y ≈ 117 down. The strip is entirely ink. (Element strings confirmed with `preview` on the deployed contract; the overlap is worked from those coordinates.)

**Recommendation.** Draw the watcher after `_figures`, or move it to the corner on the far side from the figure (for example mirror its x when `c.side > 0`). For the slit, clamp against the figure or reject such placements in `validate`. If hiding is the intended look, document it so the traits are not read as visible features.

---

### L-6 — `tokenURI` panics on enum values that `preview` renders; the renderer validates nothing itself

**Severity:** Low · **Confidence:** 95 · **Origin:** [both] — phase 1: all six checklists; phase 2: agents 1, 2, 3, 6, 7, 8, 9, 11, 12 (leads)

**Location:** `Palette.wingName/groundName/toneName/horizonName` `src/lib/Palette.sol:73`, `src/lib/Palette.sol:90`; decoders `src/lib/Design.sol:37`, `src/lib/Design.sol:53`; `preview()` `src/WardRenderer.sol:38`

**Description.** Four name tables are narrower than the bit-field that indexes them, and the lookups use checked array access:

```solidity
        string[10] memory n =
            [string("veil"), "wrap", "hair", "hood", "bars", "plate", "sunken", "rim", "ink", "doubled"];
        return n[i];
```

```solidity
        string[3] memory n = [string("high"), "low", "none"];
        return n[i];
```

| Field | Mask allows | Table length | Values that panic |
|---|---|---|---|
| wing (`(d >> 59) & 0xF`) | 0..15 | 10 | 10..15 |
| ground (`(d >> 48) & 0xF`) | 0..15 | 10 | 10..15 |
| tone | 0..7 | 6 | 6, 7 |
| horizon | 0..3 | 3 | 3 |

The drawing code tolerates the same values through default branches (`P.ground` falls through to bone, `P.tone` to ash, wings 10–15 draw no wing shapes, horizon 3 is drawn as "low"). So the two entry points disagree on the same bits: `preview` returns a normal-looking SVG, while `tokenURI` builds and base64-encodes the whole SVG and only then reverts with a bare `Panic(0x32)` and no named error. `preview` also accepts everything else `State.validate` rejects (x, y, scale out of range, per-wing scale rules, a sunken ward with any placement, bit 63).

**Reachability.** Not reachable through `State.mint`: `validate` rejects wing ≥ 10, ground > 9, horizon > 2 and tone > 5 (State.sol lines 154–155), and the bounds match the tables exactly today. This is a latent hazard and an integration trap:

- A dapp or integrator that treats a successful `preview` as "this design can be minted" is wrong.
- All liveness of `tokenURI` depends on a check in a different contract. If the renderer is ever paired with a caller whose rules differ, tokens would have a `tokenURI` that reverts, and after `lockRenderer()` that would be permanent.

**Proof (confirmed on the deployed contract).** `tokenURI(1, record with wing = 12, 0)` and `tokenURI(1, record with tone = 7, 0)` both revert with `panic: array out-of-bounds access (0x32)`; `preview` with wing = 12 returns an SVG.

**Recommendation.** Make the renderer defend itself so both entry points behave the same and fail early with a named error:

```diff
+    error BadDesign();
+
     function _ctx(uint64 d, address minter, uint8 idx) internal pure returns (Ctx memory c) {
+        if (d.wing() > 9 || d.ground() > 9 || d.tone() > 5 || d.horizon() > 2) revert BadDesign();
         c.d = d;
```

or make the name lookups total if-chains like the colour lookups (this also removes the per-call array construction, see L-7). Output bytes are unchanged for every valid input. Document that `preview` is not a validity oracle and must be paired with `State.validate(d)` and `State.mintCount(minter)`.

---

### L-7 — Read path costs up to ~1.05M gas; `_leak` copies its growing output for every cell

**Severity:** Low · **Confidence:** 90 · **Origin:** [phase1: dos, assembly, general, erc721] — phase 2 agents measured the same order of magnitude and filed no item

**Location:** `_leak()` `src/WardRenderer.sol:283`, `tokenURI()` `src/WardRenderer.sol:50`, `src/WardRenderer.sol:55`, `Palette.*Name` `src/lib/Palette.sol:73`

**Description.** The gas of reading a token is chosen by its minter through the unconstrained 28-bit grid. Measured with `eth_estimateGas` against the deployed contract (figures include the 21k base cost):

| Call | Gas |
|---|---|
| `tokenURI`, empty grid, veil | 224,066 |
| `tokenURI`, token #1 as minted | 435,498 |
| `preview`, full grid (49 cells) | 296,674 |
| `tokenURI`, full grid, veil + slit | 1,033,947 |
| `tokenURI`, full grid, bars + slit (9.8 KB URI) | 1,050,892 |

This is **bounded and not a liveness risk**: all loops have fixed trip counts (49 and 28), the worst case is far below any block or `eth_call` limit, and a minter can only raise the cost of their own token. It matters for (a) contracts that read `State.tokenURI` on-chain, which must not call with a small fixed gas limit; (b) multicalls over the whole collection, which should page (256 × ~1M exceeds a 50M `eth_call` cap); (c) permanence once the renderer is locked.

Where the gas goes (estimated split): the two nested Base64 passes are about two thirds, which the output format dictates. The avoidable part is in `_leak`:

```solidity
                out = string.concat(
                    out,
                    '<rect x="',
```

Each set cell allocates a fresh copy of everything emitted so far (about 103 KB of memory for a 4 KB result with a full grid), and `Num.fmt` is called 98 times although x takes seven constant values (`ax` is 0 for every wing) and y takes one value per row. Solidity never frees memory, so this garbage also makes every later allocation, including both Base64 buffers, pay the quadratic part of the memory-expansion curve. Smaller items: each `Palette.*Name` call builds a whole `string[N] memory` array to return one element; `_fig` re-formats `cx`, `cy`, `r` and re-wraps the body path for each of up to three figure groups; `P.hex6` of the same colour is recomputed several times (the call at `src/WardRenderer.sol:303` runs for all wings but is used by two).

**Recommendation.** These changes keep the output byte-identical (same rects, same order), so the JS parity target is unaffected. Estimated saving is roughly 170–240K gas on a full-grid `tokenURI`.

```solidity
function _leak(Ctx memory c) internal pure returns (string memory out) {
    uint32 g = c.d.grid();
    if (g == 0) return "";
    (int256 ax, int256 ay) = _anchor(c.wing);
    string memory tail = string.concat(
        '" width="2.6" height="2.6" fill="', P.hex6(c.wing == 5 ? P.INK : c.tone), '" fill-opacity=".9"/>'
    );
    string[7] memory xs;
    for (uint256 k; k < 7; ++k) xs[k] = Num.fmt(ax * 100 + (2 * int256(k) - 7) * 130);
    for (uint256 rw; rw < 7; ++rw) {
        if ((g >> (rw * 4)) & 0xF == 0) continue;
        string memory mid = string.concat('" y="', Num.fmt(ay * 100 + (2 * int256(rw) - 7) * 130), tail);
        string memory row;
        for (uint256 col; col < 7; ++col) {
            uint256 src = col < 4 ? col : 6 - col;
            if ((g >> (rw * 4 + src)) & 1 == 0) continue;
            row = string.concat(row, '<rect x="', xs[col], mid);
        }
        out = string.concat(out, row);
    }
}
```

Also: replace the name tables with if-chains, cache `Num.fmt(c.cx)`, `Num.fmt(c.cy)` and the figure shape in `Ctx`, and use the literal `"#0d0e10"` for INK. Gate the change with a differential test of old against new `preview` and `tokenURI` over all wings, enum values and random grids. Larger savings exist only by changing output bytes (hoisting the repeated rect attributes into a wrapping `<g>`, or dropping the outer Base64); those need the dapp renderer to change in step and are a product decision.

---

### I-1 — Slit light is drawn on the side opposite to the glow and rim highlight

**Severity:** Informational · **Confidence:** 60 · **Origin:** [both] — phase 1: general, precision-math, erc721; phase 2: 11 of 12 agents (leads)

**Location:** `Ctx.side` `src/WardRenderer.sol:33`, `src/WardRenderer.sol:77`; `_light()` `src/WardRenderer.sol:161`, `src/WardRenderer.sol:189`; `_under()` `src/WardRenderer.sol:332`

The field is documented as `int8 side; // +1 when the figure sits left of center (light comes from the right)`. For `side > 0` the glow follows the comment (`c.side > 0 ? string("225") : "-25",` puts it on the right) and so does the rim arc (sweep flag 1, through the right edge of the head). The slit does the reverse: `x = c.cx - 40 * c.s;` then `x -= 1000;` places the bar to the left of the figure. A rim ward with slit light therefore shows a slit on one side and a lit rim on the other; confirmed on the deployed contract (wing 7, x=60, scale 1.00, light 1: slit `<rect x="10" …>`, rim arc `A38 38 0 0 1 0 38`). Also, `c.side = c.cx <= 10000 ? int8(1) : int8(-1);` gives +1 at exact centre, so every centred figure, including every sunken ward, is treated as "left of center".

This may be intended (the slit clamps suggest it was designed to sit near the closer wall). The clamp arithmetic itself is correct and symmetric. **Recommendation:** confirm against the spec; if the slit is a light source, swap the two branches, otherwise correct the comment at line 33 and state the tie rule for x = 100.

### I-2 — Comments disagree with the code

**Severity:** Informational · **Confidence:** 90 · **Origin:** [both] — phase 1: precision-math, general; phase 2: agents 4, 10 (leads)

- `src/WardRenderer.sol:137` says the division "rounds the horizon down to the nearest 100", but the expression `((c.cy + c.r + 800 + 50) / 100) * 100` adds 50 first, so it rounds `cy + r + 800` half up. `r = 38·(70 + 5k)` has `r mod 100 ≥ 50` for many scales (0.70, 0.75, 1.05, 1.10, 1.15, …). A JS port written from the comment (`Math.floor`) prints a floor y one unit off for those scales and breaks the byte-parity contract the same comment invokes. Example: y=100, s=0.75 → code prints 137, a floor of 13650 prints 136. The dapp JS was not available, so an actual parity break is not confirmed.
- `src/lib/Hand.sol:11` says `// index into Palette.TINTS`; no such constant exists (`Palette.tint()` is an if-chain).
- `src/lib/Design.sol:17` and the other accessor comments (`// 30..170 raw`, `// 0..9`, `// 0..5`) describe what State validates, not what the accessor returns (0..255, 0..15, 0..7).

**Recommendation:** reword the horizon comment to "rounds to the nearest whole unit, half up", add parity vectors for scales 0.75, 1.25 and 1.75, and mark the range comments as "after State.validate".

### I-3 — Every wallet-derived trait can be chosen in advance by picking a wallet or mint index

**Severity:** Informational · **Confidence:** 90 · **Origin:** [phase1: erc721]

**Location:** `Hand.derive()` `src/lib/Hand.sol:24`, `src/lib/Hand.sol:34`; `Design.salt()` `src/lib/Design.sol:102`

The hand uses no entropy the minter cannot compute: `h.tint = uint8((a >> 8) % 6);` and the pull signs come from raw address bits, and the rest from `keccak256(abi.encodePacked(m, idx))`. Anyone can evaluate `preview` or the hash offline for fresh addresses (or contract addresses) and mint from one that has watcher (1/16), double pull (1/16) and dots (~1/10) together; about 2,600 candidates on average. A wallet can also move to a better salt by minting again. This matches the stated concept ("marked by the wallet that minted it"), so it is reported as information: do not publish rarity for hand traits, or state plainly that the hand is chosen, not rolled. Changing it would need entropy stored by State at mint. (Phase 1 rated this Low; reconciliation lowered it because it is the documented design and harms no holder.)

### I-4 — Images carry no token identity; a direct call returns a plausible "Ward #N" for any input

**Severity:** Informational · **Confidence:** 85 · **Origin:** [phase1: erc721, access-control]

**Location:** `tokenURI()` `src/WardRenderer.sol:42`, `_pad3()` `src/WardRenderer.sol:445`

The SVG depends only on (design, hand). State does not enforce design uniqueness, and the hand has few distinguishable states, so two mints of one design from one wallet can produce byte-identical images; only the JSON `name` differs. Separately, `tokenURI` is `pure` and unguarded: `tokenURI(7, anyRecord, 0)` returns a well-formed "Ward #007" with the fixed description for a record State never stored, and `_pad3` prints any `uint256` id. That is inherent to a pure renderer. **Recommendation:** document that only `State.tokenURI(id)` is authoritative; optionally add the minter and design word as attributes so a URI can be checked against `State.record(id)`; enforce design uniqueness in State if uniqueness matters. (Lowered from Low in reconciliation: no on-chain consequence.)

### I-5 — Record decoding ignores bit 63 and bits 232–255

**Severity:** Informational · **Confidence:** 95 · **Origin:** [phase1: assembly, access-control]

**Location:** `Design.design()` `src/lib/Design.sol:64`, `Design.minter()` `src/lib/Design.sol:78`

`return uint64(r & 0x7FFFFFFFFFFFFFFF);` and `return address(uint160(r >> 72));` drop bit 63 and the top 24 bits, so many distinct records render identically. The "cannot lose bits" comment holds only for records produced by `pack()`. On the `preview` path bit 63 is neither masked nor read, so `preview(d)` equals `preview(d | 1 << 63)` while `State.validate` rejects the latter. Not reachable through State. **Recommendation:** correct the comment, or reject non-canonical records together with the L-6 check.

### I-6 — Attribute conventions

**Severity:** Informational · **Confidence:** 90 · **Origin:** [both] — phase 1: erc721; phase 2: agent 5 (lead, "1 cells")

**Location:** `_a()` `src/WardRenderer.sol:433`, `_attributes()` `src/WardRenderer.sol:402`, `src/WardRenderer.sol:406`

`_a` always emits `"value":"…"`, so numeric traits (`tilt`, the leak count) are strings and marketplaces cannot offer range filters. `_a("leak", cells == 0 ? string("none") : string.concat(LibString.toString(cells), " cells")),` prints "1 cells" for a single centre cell (confirmed on the deployed contract). `placement` packs three numbers into one string and is nearly unique per token, which distorts trait-count rarity tools; `pull` fuses direction and tint. The wing value `doubled` sits next to `double pull: no` (always "no" for wing 9) and will be misread. The ERC-721 metadata schema itself is met. **Recommendation:** emit numbers as bare JSON numbers (optionally with `display_type`), split `placement` and `pull`, and add the singular form.

### I-7 — Root `<svg>` has no width/height; the clip group duplicates the viewport; ids are fixed

**Severity:** Informational · **Confidence:** 80 · **Origin:** [phase1: erc721]

**Location:** `_svg()` `src/WardRenderer.sol:106`

`'<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="ward">',` gives an aspect ratio but no intrinsic size; some server-side rasterisers fall back to 200×200 px or 300×150 defaults. The `<clipPath id="c">` plus `<g clip-path="url(#c)">` clips to exactly the viewport, which the outer `<svg>` already does, and costs about 95 bytes that are Base64-encoded twice. The fixed ids "c" and "p" are documented at line 16; note that "p" has three different contents across tokens, so two wards inlined into one DOM would share the first one's texture. Everything else about the SVG holds: namespace present, no undefined references, all attributes quoted, number formats valid, no zero or negative sizes. **Recommendation:** add `width`/`height` to the root; drop the clip group if the parity target allows.

### I-8 — Description hard-codes "One of 256 wards"

**Severity:** Informational · **Confidence:** 90 · **Origin:** [phase1: erc721]

**Location:** `tokenURI()` `src/WardRenderer.sol:48`

The literal duplicates `State.MAX`. Burns reduce supply for good and per-wing caps can stop minting short of 256, after which every token still says "One of 256". **Recommendation:** reword without the number.

### I-9 — Texture derivation has a small modulo bias

**Severity:** Informational · **Confidence:** 95 · **Origin:** [phase1: precision-math, assembly]

**Location:** `Hand.derive()` `src/lib/Hand.sol:33`

`h.tex = _tex(uint8(s[3]) % 10);` maps 256 byte values onto 10 residues, so residues 0–5 occur 26 times and 6–9 occur 25 times. Actual odds are h45 40.63%, h135 30.08%, dots 9.77%, none 19.53%, against the 4:3:1:2 the comment implies. No security impact. **Recommendation:** leave it (changing it changes art for existing wallets) and document the real odds if rarities are quoted.

### I-10 — Interface says `view`, implementation is `pure`; the `uint96` argument and two accessors are unused

**Severity:** Informational · **Confidence:** 95 · **Origin:** [phase1: access-control]

**Location:** `tokenURI()` `src/WardRenderer.sol:42`, `src/interfaces/IWardRenderer.sol:7`, `src/lib/Design.sol:86`

`function tokenURI(uint256 id, uint256 record, uint96) external pure returns (string memory) {` tightens the interface's `view` to `pure`, which is legal and ABI-compatible. The third argument (admitted block and last-transfer block from State) is discarded, and `Design.admittedBlock` / `lastTransferBlock` are dead code in this contract. This is consistent with metadata never changing after mint. **Recommendation:** name the parameter in a comment and note that it is intentionally unused.

### I-11 — `State.lockRenderer()` would make every item above permanent

**Severity:** Informational · **Confidence:** 90 · **Origin:** [phase1: access-control, dos]

The renderer is immutable; it is replaceable today only because `State.rendererLocked()` is `false`. `lockRenderer` checks that code is present, that it is not an EIP-7702 delegation, and that the contract URI is set; it does not check that State's rules and this contract's tables and constants agree. None of the findings makes a validated token's `tokenURI` revert, so locking cannot break metadata, but L-1 to L-5, L-7 and the Informational items would be frozen for all 256 wards. **Recommendation:** fix L-1 to L-3 (and ideally L-4 to L-7) in a redeployed renderer, run an exhaustive off-chain sweep (10 wings × enum bounds × geometry corners × sample grids) asserting that `tokenURI` succeeds and each attribute matches the record and the image, and only then lock.

---

## Leads

None. No item ended below confidence 50. The items whose intent depends on the unavailable spec (L-4, I-1) are reported above with their confidence stated.

## What was checked and holds

- **Liveness:** no record `State.mint` can store makes `tokenURI` or `preview` revert. Every compiler-inserted panic site was enumerated; the only reachable ones are the four name-table lookups in L-6, and only for direct callers.
- **Encoding / escaping:** every interpolated fragment is a compile-time literal, decimal digits with `-` or `.`, a space, or `#` plus six hex characters. No value can contain `"`, `\` or a control character, and no caller-supplied string reaches the JSON or the SVG. Twelve attributes, comma-separated, no trailing comma. Base64 uses the standard alphabet with padding; both `data:` prefixes are correct.
- **SVG well-formedness:** tags are balanced and attributes quoted in every branch; `url(#p)` is emitted exactly when the pattern is defined; negative coordinates print correctly (`M-78 200`, `x="-4"`, `cx="-25"`). Three full outputs (veil, sunken, doubled) were assembled by hand and checked character by character, and sample outputs were decoded from the deployed contract.
- **`preview` vs `tokenURI`:** the image inside `tokenURI` equals `preview` for the same (design, minter, mintIndex).
- **Leak count:** `_cells` equals the number of rects `_leak` emits for every grid; the mirror map is the same in both.
- **Operator precedence:** `(g >> (rw * 4 + src)) & 1 == 0` evaluates as `((g >> n) & 1) == 0` in Solidity; the largest shift is 27.
- **Arithmetic:** `Num.fmt` / `Num.i` are correct for 0, 5, 50, 105, −5, −50, −400, 19400, 10450 and the scale values; no "-0"; `Palette.lighten` clamps correctly and cannot overflow; no checked-arithmetic panic for any representable input.
- **Solady usage:** the `uint256` overloads are the ones selected; `toHexStringNoPrefix(…, 3)` always returns six lower-case characters and cannot hit its length revert for a `uint24`; `Base64.encode` restores the free-memory pointer inside its block; no known solc 0.8.26 via-IR bug applies to the constructs used.
- **Duplicated constants:** leak anchors, wing count, enum bounds and sunken x / y match `State` exactly; only the sunken scale differs (L-3).

## Access-Control Inventory

| Contract.function | Guard | Who can call | State written | Moves value? |
|---|---|---|---|---|
| `WardRenderer.preview(uint64,address,uint8)` | none | anyone | none (`external pure`) | no |
| `WardRenderer.tokenURI(uint256,uint256,uint96)` | none | anyone; in production `State.tokenURI` | none (`external pure`) | no |

- No storage, constructor, modifier, owner, role, `require`, external call, `payable` function or first-party assembly. All library functions are `internal` or `private`.
- **Trust boundary (context, out of scope):** `State.tokenURI(id)` is the only State function that calls the renderer; it passes `(id, _record[id], extraData)` for existing ids. `State.mint` is the only writer of `_record`, after `State.validate`, which enforces: bit 63 clear; wing < 10; ground ≤ 9; horizon ≤ 2; tone ≤ 5; x 30..170; yRaw ≤ 95; scaleRaw ≤ 26; bars/plate scaleRaw ≥ 16; doubled scaleRaw ≤ 10; rim needs light ≠ none; sunken fixed at x=100, yRaw=80, scaleRaw=18, horizon 0. Grid and light are otherwise unconstrained. `State.setRenderer` / `lockRenderer` are owner-only.
- Entry points examined: both — `preview` (L-6, I-5), `tokenURI` (L-1 to L-7).

## Threat Model

| # | Actor | What they can reach | Invariant at stake | Result |
|---|---|---|---|---|
| T1 | Minter | A validated design whose `tokenURI` reverts or is malformed | well-formed, non-reverting output for every validated design | invariant holds — all panic sites enumerated, none reachable through mint |
| T2 | Minter | Image that differs from its attributes or from `preview` | attributes describe the image; `preview` equals the embedded image | addressed by L-1, L-2, L-3, L-4, L-5; `preview` parity holds |
| T3 | Minter | Geometry limits: off-canvas elements, missing floor, hidden elements | geometry cut-offs and clamps | addressed by L-1, L-5; clamps are correct and symmetric |
| T4 | Direct caller | Arbitrary bits to either function | name-table indices in range; record shape | addressed by L-6, I-5 |
| T5 | Direct caller / dapp | `preview` for a design that cannot be minted | `preview` domain equals the mintable domain | addressed by L-6 |
| T6 | Integrator contract | On-chain read of `State.tokenURI` | bounded read cost | addressed by L-7 — bounded at ~1.05M gas |
| T7 | Marketplace / wallet | Parsing JSON, rendering SVG | valid JSON / XML, sane trait values, no id collisions | invariant holds for parsing; conventions in I-6, I-7 |
| T8 | State owner | Locking a renderer whose constants disagree with State | duplicated constants agree | addressed by L-3, I-11 |
| T9 | Minter (wallet choice) | Choosing hand traits by choosing the wallet or mint index | trait distribution statements | addressed by I-3, I-9 |
| T10 | Anyone | Records differing only in ignored bits | canonical record decoding | addressed by I-5 |

## Invariant Verification

Inferred invariants from the mechanical pre-scan (the contract has no `require` / `revert`, so there are no enforced guards to list). "On-chain" says whether the in-scope code itself enforces the property.

| ID | Property | On-chain | Verdict |
|---|---|---|---|
| I-1 | Output is a pure function of the arguments | Yes | holds — both externals are `pure`; no storage, block or call reads |
| I-2 | `Num.fmt` prints hundredths with up to two decimals, trailing zeros trimmed | Yes | holds — worked for ten values including negatives and fractions below 0.10 |
| I-3 | Design fields stay inside their documented ranges | No | violated in scope → finding L-6 (enforced only by `State.validate`; holds for every stored record) |
| I-4 | A record has nothing above bit 231 and bit 63 clear | No | violated in scope → finding I-5 (holds for every record State writes) |
| I-5 | Mirrored cell count equals the leak rects drawn | Yes | holds — same bit index and mirror map; note the count is of rects emitted, not cells visible (L-4) |
| I-6 | Pull offsets ±2/±3, tint < 6, tex < 4, tilt ∈ {0, ±3, ±5} | Yes | holds |
| I-7 | `Palette.lighten` adds per channel and clamps to 0..255 | Yes | holds |
| I-8 | "High" horizon y is a whole SVG unit | Yes | holds — but the comment's "rounds down" is wrong, the code rounds half up (I-2) |
| I-9 | `side` = +1 means the figure is left of centre and the light comes from the right | No | violated → finding I-1 (slit placement; +1 at exact centre) |
| I-10 | SVG element ids are fixed ("c", "p") | Yes | holds |
| I-11 | `Num.i` / `Num.fmt` never wrap on negation | Yes | holds — only `type(int256).min` reverts, unreachable from 8-bit inputs |
| X-1 | Every enum passed to a `Palette.*Name` table is inside the table | No | violated in scope → finding L-6 |
| X-2 | `Palette.tint` accepts any index the renderer derives | Yes | holds — default branch; index is always below 6 |

`Coverage: 2 entrypoints, 2 addressed. 10 threat rows, 10 answered. 13 inferred invariants, 13 answered. Holes closed this pass: 0.`

## Methodology and coverage

- **Phase 0a — x-ray pre-scan:** mechanical enumeration, grep-verified entry points, invariant synthesis. Git analysis not applicable (verified on-chain source, no history). Coverage metrics unavailable — target-code execution disabled by audit policy; the verified bundle contains no tests.
- **Phase 0 — context:** three context agents built the protocol map, access-control inventory and threat catalog (no findings by design).
- **Phase 1 — breadth:** six checklist agents (general, precision-math, erc721, dos, assembly, access-control) using the local evm-audit-skills checklists.
- **Phase 2 — depth:** pashov solidity-auditor V4, one pass, 12 attack agents, blind to phase-1 findings. **12 of 12 agents returned**; no agent was lost or respawned. Result after dedup and gate: 3 findings, 10 leads, all of which map onto the unified findings above.
- **Phase 3 — reconciliation:** cross-phase dedup, re-examination of every single-phase item, and the three-axis coverage gate. The main findings were then confirmed against the deployed contract with read-only `eth_call` / `eth_estimateGas` (no transaction was sent). Two attack agents additionally reproduced results on a private copy outside the audited tree; the audited source was not modified.

## Limitations

- The specification (`docs/encoding-spec.md`, cited by the code as spec §1–5 and §8) and the dapp's JS renderer were not part of the submitted material. Byte parity between the contract and the JS renderer could not be checked, and where intent depends on the spec (L-3, L-4, I-1, I-2) the finding says so.
- No project tests were available in the verified bundle.
- `State` was read for context only; it is not audited here.
- Gas figures are `eth_estimateGas` results at the time of the audit; the per-component split in L-7 is an estimate.

> This review was performed by AI agents under an automated workflow. AI analysis cannot prove the absence of vulnerabilities and no guarantee of security is given. An independent human review and a parity test suite against the dapp renderer are recommended before the renderer is locked.
