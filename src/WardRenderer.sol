// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Base64} from "solady/utils/Base64.sol";
import {LibString} from "solady/utils/LibString.sol";
import {IWardRenderer} from "./interfaces/IWardRenderer.sol";
import {Design} from "./lib/Design.sol";
import {Hand} from "./lib/Hand.sol";
import {Palette as P} from "./lib/Palette.sol";
import {Num} from "./lib/Num.sol";

/// @title WardRenderer v0.1
/// @notice Pure. Emits the ward SVG and the metadata JSON from (design, minter, mintIndex).
///         Geometry is computed in hundredths of an SVG unit and printed with Num.fmt so the
///         dapp's JS renderer can match byte-for-byte (see spec §8).
/// @dev Ids inside the SVG are fixed ("c", "p"); embed as <img src="data:…">, never inline several in one DOM.
contract WardRenderer is IWardRenderer {
    using Design for uint64;
    using Design for uint256;

    struct Ctx {
        uint64 d;
        uint8 wing;
        Hand.H h;
        uint24 wall;
        uint24 floor;
        uint24 tone;
        int256 cx; // hundredths
        int256 cy;
        int256 s; // scale, hundredths (100 = 1.00)
        int256 r; // head radius, hundredths
        bool sunk;
        int8 side; // +1 when the figure sits left of center (light comes from the right)
        string body;
    }

    // ---- public surface ---------------------------------------------------------------------------
    function preview(uint64 design, address minter, uint8 mintIndex) external pure returns (string memory) {
        return _svg(_ctx(design, minter, mintIndex));
    }

    function tokenURI(uint256 id, uint256 record, uint96) external pure returns (string memory) {
        uint64 d = record.design();
        Ctx memory c = _ctx(d, record.minter(), record.mintIndex());
        string memory json = string.concat(
            '{"name":"Ward #',
            _pad3(id),
            '","description":"One of 256 wards of State, designed by its minter and marked by the wallet that minted it.",',
            '"image":"data:image/svg+xml;base64,',
            Base64.encode(bytes(_svg(c))),
            '","attributes":[',
            _attributes(c),
            "]}"
        );
        return string.concat("data:application/json;base64,", Base64.encode(bytes(json)));
    }

    // ---- context ----------------------------------------------------------------------------------
    function _ctx(uint64 d, address minter, uint8 idx) internal pure returns (Ctx memory c) {
        c.d = d;
        c.wing = d.wing();
        c.h = Hand.derive(minter, idx, c.wing);
        (c.wall, c.floor) = P.ground(d.ground());
        c.tone = P.tone(d.tone());
        c.sunk = c.wing == 6;
        if (c.sunk) {
            c.cx = 10000;
            c.cy = 13500;
            c.s = 158;
            c.r = 6000;
        } else {
            c.cx = int256(uint256(d.x())) * 100;
            c.cy = int256(uint256(d.y())) * 100;
            c.s = int256(uint256(d.scale()));
            c.r = 38 * c.s;
        }
        c.side = c.cx <= 10000 ? int8(1) : int8(-1);
        c.body = c.sunk ? "" : _body(c);
    }

    function _body(Ctx memory c) internal pure returns (string memory) {
        return string.concat(
            "M",
            Num.fmt(c.cx - 54 * c.s),
            " 200 L",
            Num.fmt(c.cx - 46 * c.s),
            " ",
            Num.fmt(c.cy + 42 * c.s),
            " Q",
            Num.fmt(c.cx),
            " ",
            Num.fmt(c.cy + 18 * c.s),
            " ",
            Num.fmt(c.cx + 46 * c.s),
            " ",
            Num.fmt(c.cy + 42 * c.s),
            " L",
            Num.fmt(c.cx + 54 * c.s),
            " 200 Z"
        );
    }

    // ---- svg --------------------------------------------------------------------------------------
    function _svg(Ctx memory c) internal pure returns (string memory) {
        return string.concat(
            '<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="ward">',
            _defs(c),
            '<clipPath id="c"><rect width="200" height="200"/></clipPath><g clip-path="url(#c)">',
            _ground(c),
            _light(c),
            _textureRect(c),
            _watcher(c),
            _figures(c),
            _head(c),
            _sunkFloor(c),
            "</g></svg>"
        );
    }

    function _defs(Ctx memory c) internal pure returns (string memory) {
        if (c.h.tex == 3) return "";
        string memory pat = c.h.tex == 2
            ? '<circle cx="2.5" cy="2.5" r=".7" fill="#fff" fill-opacity=".06"/>'
            : string.concat(
                '<path d="', c.h.tex == 0 ? string("M0 5L5 0") : "M0 0L5 5", '" stroke="#fff" stroke-opacity=".05"/>'
            );
        return string.concat(
            '<defs><pattern id="p" width="5" height="5" patternUnits="userSpaceOnUse">', pat, "</pattern></defs>"
        );
    }

    function _ground(Ctx memory c) internal pure returns (string memory) {
        string memory wall = string.concat('<rect width="200" height="200" fill="', P.hex6(c.wall), '"/>');
        if (c.sunk) return wall;
        uint8 hz = c.d.horizon();
        if (hz == 2) return wall;
        // the division before the multiplication is the intent, not an ordering slip: it rounds the
        // horizon down to the nearest 100. Reordering to multiply first changes y, and y is printed
        // into every ward's <rect y=…>, which the parity contract forbids.
        // forge-lint: disable-next-line(divide-before-multiply)
        int256 y = hz == 0 ? ((c.cy + c.r + 800 + 50) / 100) * 100 : int256(18500);
        if (y >= 20000) return wall;
        return string.concat(
            wall,
            '<rect y="',
            Num.fmt(y),
            '" width="200" height="',
            Num.fmt(20000 - y),
            '" fill="',
            P.hex6(c.floor),
            '"/>'
        );
    }

    function _light(Ctx memory c) internal pure returns (string memory) {
        uint8 l = c.d.light();
        if (l == 0) return "";
        if (l == 1) {
            int256 x;
            if (c.side > 0) {
                x = c.cx - 40 * c.s;
                if (x < 600) x = 600;
                x -= 1000;
            } else {
                x = c.cx + 40 * c.s;
                if (x > 19400) x = 19400;
            }
            return string.concat(
                '<rect x="', Num.fmt(x), '" y="0" width="10" height="200" fill="', P.hex6(P.lighten(c.wall, 14)), '"/>'
            );
        }
        if (l == 2) {
            return string.concat(
                '<path d="M',
                Num.fmt(c.cx - 1200),
                " 0 L",
                Num.fmt(c.cx - 8000),
                " 200 L",
                Num.fmt(c.cx + 8000),
                " 200 L",
                Num.fmt(c.cx + 1200),
                ' 0 Z" fill="',
                P.hex6(c.tone),
                '" fill-opacity="0.12"/>'
            );
        }
        return string.concat(
            '<circle cx="',
            c.side > 0 ? string("225") : "-25",
            '" cy="100" r="95" fill="',
            P.hex6(c.tone),
            '" fill-opacity="0.08"/>'
        );
    }

    function _watcher(Ctx memory c) internal pure returns (string memory) {
        if (!c.h.watcher) return "";
        string memory t = P.hex6(c.tone);
        return string.concat(
            '<circle cx="18" cy="40" r="2.5" fill="',
            t,
            '" fill-opacity=".7"/><circle cx="29" cy="40" r="2.5" fill="',
            t,
            '" fill-opacity=".7"/>'
        );
    }

    /// echo (doubled) → double pull → pull → figure
    function _figures(Ctx memory c) internal pure returns (string memory) {
        string memory out;
        if (c.wing == 9) out = _fig(c, P.lighten(c.wall, 18), "", 14, -4);
        if (c.h.dbl) {
            out = string.concat(out, _fig(c, P.tint((c.h.tint + 3) % 6), ".45", -int256(c.h.mx), -int256(c.h.my)));
        }
        out = string.concat(out, _fig(c, P.tint(c.h.tint), ".55", int256(c.h.mx), int256(c.h.my)));
        return string.concat(out, _fig(c, P.INK, "", 0, 0));
    }

    function _fig(Ctx memory c, uint24 fill, string memory op, int256 dx, int256 dy)
        internal
        pure
        returns (string memory)
    {
        return string.concat(
            '<g transform="translate(',
            Num.i(dx),
            ",",
            Num.i(dy),
            ')" fill="',
            P.hex6(fill),
            bytes(op).length == 0 ? string("") : string.concat('" fill-opacity="', op),
            '">',
            c.sunk ? string("") : string.concat('<path d="', c.body, '"/>'),
            '<circle cx="',
            Num.fmt(c.cx),
            '" cy="',
            Num.fmt(c.cy),
            '" r="',
            Num.fmt(c.r),
            '"/></g>'
        );
    }

    /// the head group: under-obscuration, leak, over-obscuration, in head units
    function _head(Ctx memory c) internal pure returns (string memory) {
        return string.concat(
            '<g transform="translate(',
            Num.fmt(c.cx),
            ",",
            Num.fmt(c.cy),
            ") rotate(",
            Num.i(int256(c.h.tilt)),
            ") scale(",
            Num.fmt(c.s),
            ')">',
            _under(c),
            _leak(c),
            _over(c),
            "</g>"
        );
    }

    function _anchor(uint8 w) internal pure returns (int256 ax, int256 ay) {
        if (w == 0) return (0, 8);
        if (w == 1) return (0, 15);
        if (w == 2) return (0, 12);
        if (w == 3) return (0, 3);
        if (w == 4) return (0, 8);
        if (w == 6) return (0, -18);
        if (w == 8) return (0, 4);
        return (0, 0); // plate, rim, doubled
    }

    function _leak(Ctx memory c) internal pure returns (string memory out) {
        uint32 g = c.d.grid();
        if (g == 0) return "";
        (int256 ax, int256 ay) = _anchor(c.wing);
        string memory fill = P.hex6(c.wing == 5 ? P.INK : c.tone);
        for (uint256 rw; rw < 7; ++rw) {
            for (uint256 col; col < 7; ++col) {
                uint256 src = col < 4 ? col : 6 - col; // mirror
                if ((g >> (rw * 4 + src)) & 1 == 0) continue;
                out = string.concat(
                    out,
                    '<rect x="',
                    // casting to 'int256' cannot lose bits: col is the loop counter, bounded 0..6
                    // forge-lint: disable-next-line(unsafe-typecast)
                    Num.fmt(ax * 100 + (2 * int256(col) - 7) * 130),
                    '" y="',
                    // casting to 'int256' cannot lose bits: rw is the loop counter, bounded 0..6
                    // forge-lint: disable-next-line(unsafe-typecast)
                    Num.fmt(ay * 100 + (2 * int256(rw) - 7) * 130),
                    '" width="2.6" height="2.6" fill="',
                    fill,
                    '" fill-opacity=".9"/>'
                );
            }
        }
    }

    function _under(Ctx memory c) internal pure returns (string memory) {
        uint8 w = c.wing;
        string memory ink = P.hex6(P.INK);
        if (w == 0) {
            return string.concat(
                '<path d="M-38 -8 Q0 -46 38 -8 L42 90 L-42 90 Z" fill="',
                P.hex6(P.lighten(P.INK, 8)),
                '"/><g stroke="',
                ink,
                '" stroke-opacity=".6" stroke-width="1" fill="none"><path d="M-24 -12 L-26 90"/><path d="M0 -38 L0 90"/><path d="M24 -12 L26 90"/></g>'
            );
        }
        if (w == 2) {
            return string.concat('<ellipse cx="0" cy="14" rx="11" ry="19" fill="', P.hex6(P.lighten(c.wall, -6)), '"/>');
        }
        if (w == 3) {
            return string.concat(
                '<path d="M-40 3 Q-33 -41 0 -41 Q33 -41 40 3 L42 60 L-42 60 Z" fill="',
                P.hex6(P.lighten(P.INK, 8)),
                '"/><ellipse cx="0" cy="4" rx="22" ry="30" fill="',
                ink,
                '"/>'
            );
        }
        if (w == 5) {
            return
                string.concat('<path d="M-27 -25 Q0 -36 27 -25 L29 24 Q0 35 -29 24 Z" fill="', P.hex6(P.PLATE), '"/>');
        }
        if (w == 7) {
            return string.concat(
                '<path d="M0 -38 A38 38 0 0 ',
                c.side > 0 ? string("1") : "0",
                ' 0 38" fill="none" stroke="',
                P.hex6(c.tone),
                '" stroke-width="2" stroke-opacity=".9"/>'
            );
        }
        return "";
    }

    function _over(Ctx memory c) internal pure returns (string memory) {
        uint8 w = c.wing;
        if (w == 1) {
            return string.concat(
                '<g fill="',
                P.hex6(P.lighten(P.INK, 12)),
                '"><rect x="-36" y="-30" width="72" height="8" rx="4"/><rect x="-38" y="-16" width="76" height="8" rx="4"/>',
                '<rect x="-38" y="-2" width="76" height="8" rx="4"/><rect x="-36" y="26" width="72" height="8" rx="4"/></g>'
            );
        }
        if (w == 2) {
            string memory ink = P.hex6(P.INK);
            return string.concat(
                '<path d="M-40 -28 Q-34 -50 0 -46 L-5 18 L-10 100 Q-30 106 -48 98 Z" fill="',
                ink,
                '"/><path d="M0 -46 Q34 -50 40 -28 L48 98 Q30 106 10 100 L5 18 Z" fill="',
                ink,
                '"/>'
            );
        }
        if (w == 4) {
            return string.concat(
                '<g fill="',
                P.hex6(c.wall),
                '"><rect x="-45" y="-30" width="90" height="5"/><rect x="-45" y="-18" width="90" height="5"/><rect x="-45" y="-6" width="90" height="5"/>',
                '<rect x="-45" y="18" width="90" height="5"/><rect x="-45" y="30" width="90" height="5"/></g>'
            );
        }
        if (w == 8) {
            return string.concat(
                '<g fill="',
                P.hex6(P.lighten(P.INK, 14)),
                '" fill-opacity=".75"><rect x="-13" y="-5" width="3" height="35" rx="1.5"/><rect x="-1" y="-8" width="2" height="47" rx="1"/>',
                '<rect x="13" y="-2" width="3" height="28" rx="1.5"/></g>'
            );
        }
        return "";
    }

    function _sunkFloor(Ctx memory c) internal pure returns (string memory) {
        if (!c.sunk) return "";
        return string.concat(
            '<rect y="120" width="200" height="80" fill="',
            P.hex6(c.floor),
            '"/><rect y="119" width="200" height="2" fill="',
            P.hex6(P.lighten(c.floor, 10)),
            '"/>'
        );
    }

    function _textureRect(Ctx memory c) internal pure returns (string memory) {
        return c.h.tex == 3 ? string("") : '<rect width="200" height="200" fill="url(#p)"/>';
    }

    // ---- metadata ---------------------------------------------------------------------------------
    function _attributes(Ctx memory c) internal pure returns (string memory) {
        uint64 d = c.d;
        uint256 cells = _cells(d.grid());
        return string.concat(
            _a("wing", P.wingName(c.wing)),
            ",",
            _a("leak", cells == 0 ? string("none") : string.concat(LibString.toString(cells), " cells")),
            ",",
            _a("leak tone", P.toneName(d.tone())),
            ",",
            _a("placement", string.concat(Num.fmt(c.cx), " ", Num.fmt(c.cy), " ", Num.fmt(c.s))),
            ",",
            _a("ground", P.groundName(d.ground())),
            ",",
            _a("horizon", P.horizonName(d.horizon())),
            ",",
            _a("light", P.lightName(d.light())),
            ",",
            _attributes2(c)
        );
    }

    function _attributes2(Ctx memory c) internal pure returns (string memory) {
        return string.concat(
            _a("pull", string.concat(Hand.direction(c.h), " ", P.hex6(P.tint(c.h.tint)))),
            ",",
            _a("tilt", Num.i(int256(c.h.tilt))),
            ",",
            _a("texture", P.texName(c.h.tex)),
            ",",
            _a("watcher", c.h.watcher ? string("yes") : "no"),
            ",",
            _a("double pull", c.h.dbl ? string("yes") : "no")
        );
    }

    function _a(string memory k, string memory v) internal pure returns (string memory) {
        return string.concat('{"trait_type":"', k, '","value":"', v, '"}');
    }

    /// mirrored cell count: columns 0–2 count twice, column 3 once
    function _cells(uint32 g) internal pure returns (uint256 n) {
        for (uint256 rw; rw < 7; ++rw) {
            for (uint256 col; col < 4; ++col) {
                if ((g >> (rw * 4 + col)) & 1 == 1) n += col == 3 ? 1 : 2;
            }
        }
    }

    function _pad3(uint256 id) internal pure returns (string memory) {
        string memory s = LibString.toString(id);
        if (id < 10) return string.concat("00", s);
        if (id < 100) return string.concat("0", s);
        return s;
    }
}
