# DNZN // THE STATE COLLECTION

A fully on-chain ERC-721 collection of 256 **wards**. The minter picks a design word, the minting
wallet salts the hand, a pure-Solidity renderer draws the SVG, and the dapp itself is served from a
contract.

by Ðenizen. // dxnzn.wei

## Contracts

| Contract | What it is |
|:--|:--|
| `src/State.sol` | The ERC-721 (Solady): mint, the ward record, wing caps, the fee and its payee |
| `src/WardRenderer.sol` | `tokenURI` and `preview`: the SVG and metadata, computed, never stored |
| `src/App.sol` | Hosts the dapp: ERC-8244 `html()` and ERC-5219 `request()` over gzipped SSTORE2 chunks |

## Read

- [`docs/encoding-spec.md`](docs/encoding-spec.md) — **normative**. The design word, the record,
  the hand, the wing rules, the validation codes, the interfaces. Where code and spec disagree, the
  spec wins and the code is fixed.
- [`docs/design.md`](docs/design.md) — why the launch is shaped the way it is: the one-way doors, the
  gas window, the bundle as a build artifact, the payee.
- [`docs/ROADMAP.md`](docs/ROADMAP.md) — what is left: Sepolia, mainnet, then the locks, each with
  the criteria that say it is done.
- [`RUNBOOK.md`](RUNBOOK.md) — deploying to a public network, step by step.
- [`AGENTS.md`](AGENTS.md) — the working rules: what counts as a passing check, the toolchain pin,
  the gates, and the gotchas.
- [`audits/README.md`](audits/README.md) — how the contracts are audited.

## Run it

Needs [devbox](https://www.jetify.com/devbox), which pins foundry, node and the rest. Run every
command through it: an unpinned `forge` or `node` gives different lint results and different bundle
bytes.

```sh
git clone --recurse-submodules <this repo>     # lib/ is pinned submodules; never `forge install`
devbox run -- make check                       # build, tests, gas snapshot, fmt, coverage, slither
devbox run -- make parity                      # the Solidity and JS renderers, byte for byte
devbox run -- make serve                       # anvil, deploy, chunk upload, the dapp on :3000
```

**`make check` is red at its coverage step, and every gate before and after it passes.**
`forge coverage --ir-minimum` cannot compile `WardRenderer` (stack too deep), so the coverage floors
have never been measured. `make slither` runs on its own until that is fixed.

`make serve` is the whole dev chain: it starts anvil, deploys the three contracts, uploads the dapp
so `web3://<App>:31337/` serves it, and builds `app/dist` against the addresses that came back. Open
`http://localhost:3000/?rpc=http://127.0.0.1:8545&from=0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266`:
the dev bundle takes those query overrides, so no wallet is needed. `make help` lists every target.

## Layout

```
src/            the three contracts; src/lib/ the encoding, hand, palette and number formatting
scripts/forge/  deploy scripts and the chunk upload
test/           forge tests, the parity gate's JS half, and the node suite (*.test.mjs)
app/            the dapp: app/src/ is the page, app/build.mjs inlines, minifies and gzips it
tools/          deploy-time and browser tools; most need a chain or a browser and are not run in CI
mk/, procs/     make targets and the `make serve` processes, included in name order
audits/         the audit method, scope and records
deploy/         per-chain configuration
```
