# State

<!-- Project-specific only. Org-wide rules belong in ../shared/ORG.md. -->

> `../shared` is an optional sibling checkout. Without it, only this file applies. The fragment files
> under `mk/`, `procs/`, `tools/` and `test/`, and the sections below marked `fragment`, are copies of
> its templates, installed by its `scripts/add.sh` and re-synced from there.

## Overview

Work no. 003. A fully on-chain ERC-721 collection of 256 "wards": the minter picks a design word, the
minting wallet salts the hand, a pure-Solidity renderer draws the SVG, and an ERC-8244 contract hosts
the dapp.

`docs/encoding-spec.md` is normative — where code, docs or this file disagree with it, the spec wins.
`docs/ROADMAP.md` is what is left and what done means for each milestone; `docs/design.md` is why the
launch is shaped as it is; `RUNBOOK.md` is how it is run.

## Repo Structure

- `src/` — the three contracts. `src/lib/` is the encoding, the hand, the palette and number
  formatting; `src/interfaces/` the renderer interface.
- `scripts/` — the commit hooks and the audit runner; `scripts/forge/` (foundry's `script` dir, set in
  `foundry.toml`) is deploy, and the SSTORE2 chunk upload for the hosted dapp.
- `test/` — Solidity tests; `parity.mjs`, the JS half of the parity gate; and the `*.test.mjs` node
  suite.
- `app/src/` — the dapp and the JS renderer. `app/build.mjs` inlines and gzips it into `app/dist/`,
  which is what `scripts/forge/Chunks.s.sol` uploads.
- `tools/` — this project's own need a chain or a browser, so none of them runs in CI; the rest are
  the fragments' and are described in their sections below. `chain-doc.mjs` extracts and hashes the
  document `html()` returns; `harness.mjs` loads it in a real Chrome with a real MetaMask over CDP and
  measures whether the wallet relay survives; `names-probe.mjs` (`make names`) reverse-resolves an
  address across ENS, WNS and GNS on mainnet, in that order, which is the identity pill's priority
  order; `etherscan-check.mjs` compares the source Etherscan shows at an address with this tree's,
  which is what RUNBOOK step 6 reads as verified.
- `docs/` — the spec, the design decisions, and the collection metadata template.

## Commands

```
devbox run -- make check     # the only result that may be quoted as a gate: see "Contracts and the dev chain"
devbox run -- make parity    # the parity gate, both halves
make serve                   # anvil, every Deploy*.s.sol, the chunk upload, the dapp on :3000
make chunks && make chain-doc   # upload gzipped, then extract and hash
make help                    # every target, this project's and the fragments'
node tools/harness.mjs       # needs a debug Chrome with MetaMask
```

## Conventions

- **A check that passed because it inspected nothing is not a pass.** Each clause below was learned
  the hard way:

  - **An empty input satisfies a negative assertion for free.** Every `! grep`, `--check`, "no diff"
    or "no findings" gate needs something alongside it proving the input was non-empty — the file
    count, the line count, the number of files compiled.
  - **A command that succeeds without inspecting its subject is the same defect without a negation.**
    `cast call "dump()"` with no return types exits 0 on undecoded hex; `command -v a b` tests only
    `a`; `serve` against a missing directory reports `Running` and then 404s.
  - **A zero from a command whose input was empty is not a finding.** `cast code` with an empty
    `--rpc-url` returns nothing, which reads exactly like "not deployed".
  - **A figure quoted from a working tree needs provenance.** Either `git ls-files` proving the path is
    tracked, or a statement of which build produced it. `app/dist/` and `broadcast/*/31337/` are both
    gitignored, so any number read from them belongs to whoever last ran a command, undated.
  - **Read the artifact's own provenance field before quoting it.** `broadcast/*/run-latest.json`
    carries a `commit` key; one stale receipt once supplied every figure in a gas table for weeks.
  - **A helper that reads a previous step's artifact must delete it first and refuse to report if it is
    missing afterwards.** Otherwise a step that did not run is indistinguishable from one that did,
    and it yields *affirmative* evidence: a script whose `forge script` silently never ran re-read the
    prior run's broadcast file and printed three identical, convincing figures.
  - **Composition is counted, not sampled.** Reading the first item of a list and generalising is the
    same error one level up: 114 lint findings reported as one detector turned out to be ten.
  - **An explanation that fits is not an explanation that was checked.** A 1-byte discrepancy in the
    parity fixtures' SVG sizes was attributed to a trailing newline; the files have none, and the real
    cause was a three-line header carried in by `tail -n +3`. It also looked like a constant `+1` and
    was a digit count. **"The error is constant" is itself an inference.**
  - **Prove a new check can fail.** Delete the guard, record the red, restore it, and confirm the
    restore by hash before trusting the green.

- **The toolchain pin covers build artifacts, not only checks — and there it changes bytes.**
  `app/build.mjs` gzips deterministically *per compressor*, not across compressors: the same tree
  gzips to different sizes and hashes under the devbox-pinned node and a host node. **Identifying
  "the bundle" takes the node version, the addresses substituted into it, the commit, and the hash.**
  Run every build through devbox (`docs/design.md` § The bundle is a build, not a file).

- **Publish a derivation, never the constant it currently evaluates to.** A derived threshold whose
  inputs are measured drifts, and the rounded figure gets quoted while the formula gets ignored. If a
  number must appear for illustration, give it alongside the formula and its inputs.

- The spec is the tiebreak. Fix whichever side disagrees with it, not whichever side is easier.
- `app/src/render.js` and `src/WardRenderer.sol` must emit identical bytes. A change to one is a
  change to both, and the parity gate is what proves it.
- Renderer output strings are load-bearing. Never reformat one for readability.
- So is the gzip bootstrap in `App.html()`, and `test_gzipBootstrap` pins it byte for byte. It
  replaces the document with `DOMParser` because `document.open()` orphans an extension wallet's
  content script, and it re-creates each `<script>` because `DOMParser` marks its own non-executable.
- Every `<script>` in the dapp bundle stays **inline and attribute-free** — `src`, `type="module"`,
  `defer` and `async` all break the bootstrap's insertion-order execution, and break it silently: the
  page renders, the app never runs. `app/build.mjs` refuses such a bundle rather than emitting it. To
  add a script with attributes, change the bootstrap first and re-measure with `tools/harness.mjs`.
- Validation reason codes are spec §5 and are part of the ABI. Never renumber them.
- A `forge lint` finding is not a solc warning, and `forge build` exits 0 with findings: the rule is
  that `forge build` prints no `warning[` line at all.
- **Run that gate through `devbox`, because lint findings are toolchain-specific.** `devbox.json` pins
  `foundry@1.7.1`, under which `forge build --force` prints **0** `warning[` lines. Under foundry
  1.8.1 the same tree printed 114 across ten detectors, so a bare local `forge` outside devbox fails
  this gate on clean code. **Bumping foundry past 1.7.x is its own change**: most of the new findings
  are idiomatic `for (uint256 i; …)` loops, but the `unsafe-typecast` ones in `src/` each need a
  checked cast or an annotated suppression under the rules below, `arbitrary-send-eth` on
  `withdraw()` is a deliberate property that wants a suppression citing why, and `missing-zero-check`
  on the payee is a false positive the detector cannot see through `_checkPayee`.
- A real narrowing gets a checked cast (`SafeCastLib`) or a restructure that removes the cast — always
  the answer outside `src/`, where no bytecode is compared. **Masking is not a remedy.** The detector's
  silence is syntactic: it exempts shift-then-mask without checking that the mask fits the target, so
  `uint8((d >> 8) & 0xFFFF)` lints clean while dropping 8 significant bits. Masking to fix a finding
  blinds the detector rather than making the cast safe.
- One that provably cannot lose bits gets `// forge-lint: disable-next-line(<id>)` with the reason on
  the line above, naming the mask, shift, clamp or bound — or saying the truncation is itself the
  field read. A mask only justifies the cast if it is **no wider than the target type**; the detector
  does not check that, so a reason citing a mask has to. "Safe" is not a justification, and one you
  cannot write from the surrounding code is a bug to escalate rather than annotate.
- Those annotations are position-sensitive and `forge fmt` can move them off the line they suppress.
  Run the formatter *before* placing them, and after any later reformat re-verify every suppression
  still sits on its target instead of assuming it held.
- Never silence a detector repo-wide with `exclude_lints`, `severity` or `lint_on_build = false`: it
  hides every future finding, including a cast that is genuinely wrong. Inside `src/` an annotation
  is a concession to the parity gate, not a preference.

## Gotchas

- `setContractURI` reverts once `lockRenderer()` has been called — collection metadata freezes with
  the renderer, so it must be set first; `lockRenderer()` refuses while it is empty. The full lock
  order is `docs/design.md` § One-way doors.
- `constructor`, `setPayee` and `lockPayee` reject `address(0)` and `address(this)` with
  `InvalidPayee()`. The guard stops there on purpose: a checksummed but **wrong** payee, or a contract
  whose `receive()` reverts, still locks fine and strands up to 1.28 ETH permanently. Proving the
  payee is the runbook's job, not the contract's: `RUNBOOK.md` § The payee proof.
- Wing `admitted` counts never decrease. `burn()` does not free a slot (spec §4).
- Any change under `app/` makes the deployed document stale — the chunks come off the built bundle, so
  it has to be re-uploaded (`make dapp-nodev && make chunks`) before anything about `html()` is true
  again. What the chain serves is shown from `tools/chain-doc.mjs`'s hash, never from a local build.
- `forge build --force` wipes `out/parity`, so `node test/parity.mjs` fails after it until
  `forge test --match-contract Parity` rewrites the fixtures. Run the two halves in that order.
- `dump()` is O(n) and safe only because `MAX` is 256. Do not reuse the pattern.

<!-- fragment: forge-anvil -->
## Contracts and the dev chain

- `src/` contracts, `test/*.t.sol` their tests, `scripts/forge/` forge scripts (`script` in `foundry.toml`).
- `mk/*.mk` hold the make targets, included in name order; `procs/*.yml` the `make serve` processes,
  merged in name order. `build`, `test`, `fmt`, `clean` and `deploy` are double-colon targets, so
  extend one by adding a recipe in a new numbered file rather than editing an existing one.
- `make serve` starts anvil and runs `make deploy`: every `scripts/forge/Deploy*.s.sol`, in name order.
- Addresses are read from `broadcast/*/<chain>/run-latest.json`, never hard-coded. `make addresses`
  prints them and flags any with no code on the chain.
- `lib/` are submodules pinned to a tag. `forge install` would move them. A fresh clone or a new
  `git worktree` leaves them empty: `make setup` checks them out. `serve`, `build`, `test` and
  `deploy` only check that they are there — they never fetch or update — because forge given an
  empty `lib/` clones each dependency's default branch rather than the pin.
- The toolchain is pinned in `devbox.json`; run forge through devbox, which the `tools`
  prerequisite of `build`, `test`, `deploy`, `check`, `snapshot` and `counts` insists on.
  `forge build` must print neither a `warning[` line nor a `Warning (NNNN):` one — forge's own
  linter writes the first and solc writes the second, and CI refuses both. The linter runs inside
  the build, since `lint_on_build` is forge's default, so nothing runs `forge lint` on its own. A
  pinned library's own deprecations are kept out by `ignored_warnings_from = ["lib"]` in
  `foundry.toml`, not by relaxing the gate. Lint findings differ across foundry versions.
- `make check` is the only command whose result may be quoted as a gate result: a forced build with
  both warning greps, the suite, the gas snapshot, then `forge fmt --check`, in that order. A test
  count is taken after `forge build --force` and never after `forge lint` — after a lint, `forge
  test` can run fewer tests than the suite has, or none at all, and still exit 0.
- `.gas-snapshot` is tracked, and regenerated only by `make snapshot`, never with a `--match` flag
  or a `FOUNDRY_*MATCH_*` variable set: a filtered run silently rewrites the whole file to the rows
  it measured, and a fuzz test's mean gas depends on which tests ran. `make counts` prints the
  suite size, the snapshot's row count and each `src/` contract's runtime size.
- New tests and new mock shapes go in new contracts, so no existing test's gas moves for a reason
  outside the change. A PR that moves snapshot rows of tests it did not touch says so, with the
  cause.
- A new `src/` file gets a line in `coverage-floors` in the same PR, or `make coverage` is red and
  names it. A floor is the measured figure rounded down and one point under; it is raised when
  coverage rises and **never lowered to make a run pass**. A test that pins a measured gas frame
  joins `coverage-skip` with its evidence in the PR — it fails
  `FOUNDRY_OPTIMIZER=false forge test --match-test <name>` and passes `forge test --match-test
  <name>` — and a name there that is no test in the project is a red run, not a silent no-op.
- `make slither` is the static analysis gate, `fail_on: pedantic`, so every result is either fixed
  or triaged into a tracked `slither.db.json` by `devbox run -- slither . --triage-mode`, with one
  line of reason per entry in the PR that adds it. The database matches results by their own
  identity, not by where the checkout lives: one written in a different directory still hides the
  same results. **It is kept without `filename_absolute` and pretty-printed**, because a triage run
  writes the machine's own directory into every entry and this repository goes public. A triage puts
  them back, so strip them again before committing:
  `jq 'walk(if type == "object" then del(.filename_absolute) else . end)'`. **That identity
  includes the line number**, so an edit above a triaged result, a blank line included, brings it back
  as new and the gate fails. Triage it again, and compare the two databases by each entry's check and
  target, never by their count: the same check on the same target at a new line is a re-keying, and
  anything else is a new decision that needs its reason in the PR. Slither's compile
  rewrites `out/` without the test artifacts, so a test count or a `snapshot --check` behind it
  pays a full rebuild — which is why `make check` runs it last.
- `test/Handler.t.sol` holds the invariant suite, and the fuzzer calls the handler and nothing else.
  Every handler function catches the reverts the contract is allowed to make and counts them per
  entry point, and `afterInvariant` asserts each entry point succeeded at least once — a property
  stays green over a contract nobody reached. The `Reverts` column of `forge test --match-path
  test/Handler.t.sol -vv` reads 0, and a non-zero count also makes the invariant's `.gas-snapshot`
  row differ between runs. A branch is chosen from the hash of the seed, never from `seed % n`:
  the fuzzer's dictionary is full of round numbers. `runs × depth` in `foundry.toml` is the call
  budget for one property, so raising either is a CI wall-time change; measure first. A failing
  property is a stop: a minimised test and a written decision, never a `src/` fix in the same change.
- `make mutate` is not in `check` and not in CI — it runs the whole suite once per compiling mutant.
  One run per contract, because a run naming several mutates one contract per source file and drops
  the rest in silence. Run it on its own, with nothing else touching the tree: it edits `src/` in
  place, so a killed run leaves a mutated file behind, and the target refuses to start on a dirty
  `src/` and fails if `src/` is dirty when it ends. Results land under `audits/mutation/<sha>/`,
  one directory and one log per contract. The counts it prints are the whole report; a survivor
  count is not a gate here.
- A test that needs real on-chain bytecode etches it through `BytecodeFixture.etch`, with the byte
  count and codehash the row in `test/fixtures/bytecode/PROVENANCE.md` states, at the contract's own
  canonical address — a fixture at the wrong address, or one that is not what it claims to be, can
  still answer a call. New fixtures are a line in `test/fixtures/bytecode/fixtures` and a run of
  `RPC=<url> BLOCK=<n> devbox run -- tools/bytecode-fixtures.sh` pinned to the block `PROVENANCE.md`
  records, which leaves the tree clean; an unpinned run reads the head and rewrites every row.
- `foundry.lock` is tracked and written by `devbox run -- forge install` with `lib/` checked out,
  which moves no submodule. Untracked, a bare `forge build` on an empty `lib/` writes one and
  leaves the tree dirty — which is what the `clone-without-submodules` CI job exists to catch.
  `tmp/` is ignored scratch and nothing reads it twice.
- The secret scan in CI is the `betterleaks-tree` hook, `pre-commit run betterleaks-tree
  --hook-stage manual --all-files`, which reads every file under the root rather than a staged diff;
  the commit-time hook scans the diff and prints `scanned ~0 bytes` under `--all-files`, so the job
  asserts the scanned figure before trusting the result. `lib/` is the only allowlisted path in
  `.betterleaks.toml`. A newly vendored directory gets a path entry of its own; a finding is never
  turned off by rule id, which would disable it in `src/` too.
- **Run the tree hook with `BETTERLEAKS_CONFIG` unset.** A value in that variable *replaces* this
  project's `.betterleaks.toml` rather than adding to it, so the `lib/` allowlist above is not read
  and the vendored dependencies come back as findings; on a machine whose shell exports it, unset it
  for the run. **What CI's scan covers is secrets, never a private identity term set:** the job runs
  in a clone, where nothing exports that variable, so a term list kept outside the repository is not
  part of any gate here.
- A review that did not see CI run says "CI not run" rather than treating a green badge from an
  earlier head as this head's. A change that touches only Markdown starts no run at all
  (`paths-ignore`), so there is no run to wait for and nothing to quote.

<!-- fragment: dapp -->
## The dapp

- `app/src/index.html` is the dapp: no dependencies, and no network but this page's own JSON-RPC
  endpoint (`PUBLIC_RPC`, filled per chain by the project) and the wallet it asks to sign.
  The build inlines `eth.js` (keccak and the ABI codec), `model.js`, `theme.css` and `layout.html`
  into it.
- `theme.css` and `layout.html` are the whole look. The script styles nothing: it emits classes and
  looks up ids, and state is a class (`warn`, `bad`, `err`, `on`), never an inline style.
- `app/build.mjs` inlines `/*@inline file@*/`, substitutes every `__NAME__` token, strips the
  `/*DEV*/` fences unless `--dev`, minifies, and writes `app/dist/` (gitignored). It refuses to emit a
  bundle with an unresolved token, comments included. A deployed contract's token is its name,
  uppercased, between double underscores.
  Addresses come from the deploy logs through `tools/broadcast.mjs` (`CREATE` and `CREATE2`; a log it
  refuses stops the build), and `<NAME>_BLOCK` is the block that contract was created in.
- `make dapp` is the dev build `make serve` hosts on :3000; `?rpc=<url>&from=<address>` reads and
  sends without a wallet, and `?poll=<ms>` shortens the receipt deadline. `make dapp-nodev` is the
  bundle that ships.
- Every `<script>` stays inline and attribute-free: `src`, `type="module"`, `defer` and `async` are
  refused by the build (`app/inline-scripts.mjs`), because contract hosting breaks on them silently.
- The scripts share one global scope, so the build also parses them, alone and together
  (`app/parse-scripts.mjs`): a name two of them declare stops the build instead of the page.
- The build minifier strips leading whitespace on every line, template literals included.
- gzip output depends on the node build's zlib. Build through devbox when the bytes matter.
- Node tests are `test/*.test.mjs`.

### What reads, what signs, what prints

- Reads go through `pageRead()`, logs through `Model.logs`, sends through `tx()`, time through
  `chainNow()`. The wallet is asked for its accounts, its chain id, a signature and `wallet_` actions
  and nothing else: a page built for one chain must not be answered by another, and a throttled
  wallet endpoint must not take the view down. A view that must use the device clock says so and
  tolerates an hour of skew.
- Every value from a provider, the chain or a host page reaches HTML through `esc` or `Model.ext`; a
  link taken from data passes `Model.safeLink` first; a resolved name passes `Model.plainName`.
  `test/page.test.mjs` refuses a template interpolation with any other head.
- `PUBLIC_RPC` ships empty on purpose: a shared default would have every project
  contact the same third party on first load. Fill it with endpoints the project has measured —
  that is expected, and `test/page.test.mjs`'s `the scaffold ships no public endpoint` refuses any
  URL, so filling the table turns it red. Replace that test in the same change, with one naming the
  endpoints measured: the pin exists so the table is something somebody chose, not so it stays empty.
- Logic that needs no DOM goes in `model.js`, and `test/model.test.mjs` fails on a function there
  that no test names. A test that lifts a region out of `index.html` asserts both of that region's
  anchors.
- `localStorage` is reached only through the `store` helper, with every key from `Model.storeKey`:
  a value read from or about a chain is keyed by chain id, and a preference (`theme`, `wallet`,
  `off`) is not.

### What a change that touches a form, the ABI or copy carries

- A form or the ABI: each contract refusal the form can reach has a test that the validator refuses
  the same input with the encoder's arithmetic; contract constants are read at boot and a copied
  literal is pinned by a test; every formatted value fed back into an input passes
  `parse(format(x)) == x`; an ABI change sweeps all of `app/` and prefers an added getter to a
  changed struct. `tools/abi-vectors.sh` regenerates `test/fixtures/abi/` from `cast`, which is the
  oracle `test/abi.test.mjs` asserts against; never hand-edit a `.hex` file.
- User-facing copy: the sentences are drafted before the code, each one that states contract behaviour
  is listed in a "Reference check" table with its `src/` line, the shipped text is quoted in the PR
  from the built bundle, and a generated table is diffed against `forge inspect <Contract> abi`.

<!-- fragment: onchain-dapp -->
## The contract-hosted dapp

- `src/App.sol` hosts the dapp: ERC-8244 `html()` returns the document, ERC-5219 `request()` serves
  it to web3:// gateways. The bytes are SSTORE2 chunks uploaded by `scripts/forge/Chunks.s.sol`.
- `make deploy` deploys `App` (`scripts/forge/DeployApp.s.sol`), builds the non-dev bundle, uploads
  it, then rebuilds the dev bundle for :3000.
- Any change under `app/` makes the deployed document stale until `make dapp-nodev && make chunks`.
- The gzip bootstrap in `App.html()` is load-bearing byte for byte and `test_gzipBootstrap` pins it.
  To allow a `<script>` with attributes, change the bootstrap first and re-measure in a real wallet.
- `make chain-doc` writes the document the chain returns to `app/chain/index.html` and hashes it,
  inflating the gzip payload so the hash is the page's and not the bootstrap wrapper's.
  `cast call … "html()(string)"` does not produce it: cast escapes the string.
- **`make chain-check` is the equality**: it builds the non-dev bundle, compares the inflated
  document on chain with it, and rebuilds the dev bundle whatever the result. A pass is the only
  evidence that the chain serves the page this tree builds.
- **`App`'s owner on the dev chain is anvil's *second* account**, not the deployer. One key deploys
  and another owns, so the project rehearses the split it has in production; `make chunks` signs
  with `OWNER_SEND`, not the deployer's flags.
- **`App` has no `addChunk`.** The chunks are written outside it with `SSTORE2.write`, so the page it
  serves does not move until the one `setChunks`, and a run that stops part-way leaves the old page up.
  `setChunks` and `lock()` both refuse a pointer that is not a chunk, and a chunk that holds no bytes.
- **`make chunks` cannot run where a vault owns `App`** -- there is no key to broadcast with. There, any
  funded key runs `make chunks-write`, every signer runs `make upload-calldata APP=0x… POINTERS=0x…,0x…`
  on their own checkout and compares the one call it prints, and `make upload-verify` with the same
  arguments says whether it landed. `App` would accept the pointers in the wrong order; that check is
  what does not.
- `make chunk-check` measures one chunk against this chain's code and gas limits before an
  upload; `make gateway-check` asks whether a browser pointed at a real gateway receives the page.
- `lock()` is one-way.

<!-- fragment: forge-audit -->
## Audits

- `make audit` runs two independent adversarial reviews (Codex, then Claude) and a rollup into
  `audits/<date>/AUDIT.md`. The method, prerequisites and provenance spec are `audits/README.md`.
- The scope is `audits/SCOPE`, one file per line. Every exclusion is written down with its reason,
  here or in a comment block in that file.
- Audits are append-only: a past `audits/<date>/` is never edited. A wrong finding is corrected in
  the next audit's `AUDIT.md`, marked as superseding.
- `audits/SKILL_PIN` is bumped in its own commit, never alongside an audit.
- `make audit` runs **blind**: the legs read a tree built from committed bytes that holds the scoped
  code and nothing that describes it, inside a bubblewrap sandbox that hides the rest of the machine.
  `BLIND=0` runs them in this checkout instead, and the record such a run leaves has no `BLIND.md` —
  say so when citing it. `SANDBOX=0` keeps the tree and drops the sandbox, and `BLIND.md` says so.
- **Tag the reviewed commit** with the command the run prints at the end. A rebase or a deleted
  branch otherwise leaves the reviewed source unreachable, and the record then names a commit nobody
  can fetch.
- **`make audit-check` before anything is tagged or deployed.** It fails when the scoped source at
  `HEAD` is not byte for byte what the newest audit reviewed; the two ways out are in
  `audits/README.md` § The reviewed source, and editing a past record is not one of them.
- **A test named in `SECURITY.md` must exist.** Names are read as `code` spans that look like forge
  test names, and `make check` fails when the suite does not have one — a claim with no test under
  it is worse than no claim.
