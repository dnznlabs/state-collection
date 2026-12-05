# Bytecode fixtures: provenance

Written by `tools/bytecode-fixtures.sh` from `fixtures` beside this file. Runtime bytecode,
fetched with `cast code`. A test that etches one asserts its codehash and length first.

- Chain: `1`
- Block: `26509339`
- Observed: 2026-11-27 21:48:35Z (the block's own timestamp, so a pinned block reproduces this file)
- RPC: `https://eth.drpc.org`

| fixture | contract | address | bytes | codehash |
|:--|:--|:--|--:|:--|
| `create2-deployer.hex` | Keyless CREATE2 deployer, the one behind `forge create2` | `0x4e59b44847b379578588920cA78FbF26c0B4956C` | 69 | `0x2fa86add0aed31f33a762c9d88e807c475bd51d0f52bd0955754b2608f7e4989` |

Regenerate pinned to this block, and the tree stays clean:

```
RPC=https://eth.drpc.org BLOCK=26509339 devbox run -- tools/bytecode-fixtures.sh
```
