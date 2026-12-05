# RUNBOOK — deploying State

One ordered list, parameterised by network. It runs against Sepolia first, is amended by what that
run finds, and the amended document is what runs against mainnet. There is no per-network copy of
these steps on purpose: two copies drift, and the Sepolia run exists to improve the document mainnet
then executes.

It ends with the collection **live, correct and owned by the Ops vault**. Read § Not in this runbook before
looking for the step that closes a door.

Authority for anything this document leaves ambiguous: [`docs/design.md`](docs/design.md) for the
one-way doors, the gas window, the payee and the artifact; `AGENTS.md` § Conventions for what counts
as a check.

## Not in this runbook

No door closes on launch day and ownership is not renounced on launch day. `State`'s doors and its
renounce are a later step, taken after mainnet has been watched under real use, with its own document;
`App` stays with the Ops vault and is never locked. The order they must close in is
[`docs/design.md` § One-way doors](docs/design.md#one-way-doors).

So: the words `lockRenderer`, `lockPayee` and `renounceOwnership` appear in this file **only in this
section**. Step 6 reads all three states back and requires them `false`, and that passes by those
transactions never being sent.

```
grep -iE 'lockrenderer|lockpayee|renounce' RUNBOOK.md | grep -vc '[R]ENOUNCED'   # 4, every hit in this section
```

The second `grep` is **case-sensitive on purpose**. Step 2d's build passes the page a token spelled
`RENOUNCED`, uppercase wherever it appears, and that token is not a renounce instruction; the words
this section keeps out of the steps are never uppercase. Case is what separates the two. The bracket
matches the same word and keeps this command line from excluding itself, so it counts as one of the 4.

## 0 — variables

Every command below is run from the repository root, in **bash**, with these exported. Nothing else in
the document is parameterised, and nothing below hard-codes a value that belongs here. Bash
specifically because one gate reads `${PIPESTATUS[0]}`: an exit code measured off the end of a pipe is
`tee`'s, not the command's.

```sh
# the chain
export RPC=<full https URL>          # no alias; every command passes --rpc-url "$RPC"
export RECORD_RPC=<public https URL> # no key in it: it is written into the published record (2d)
export CHAIN_ID=11155111             # 11155111 Sepolia · 1 mainnet · 31337 anvil

# the key that signs. $SIGNER names the wallet and nothing else: forge script and cast send spell
# an address selector differently, and one variable reaches both. Left unquoted at every use,
# because it can be more than one word.
export DEPLOYER=<signing address>    # owner() of both until step 7; the DNZN Deployer key, as on Sepolia (#19)
export SIGNER="--account <name>"     # a keystore on the operator's own machine; asks at each send
#     Sepolia and anvil only, to ask once: SIGNER="--account <name> --password-file <a mode-600 file>",
#     deleted afterwards. Not on mainnet: no key's password sits on disk during that run.
#     Never `export ETH_PASSWORD`: foundry reads it as a password *file* path, so the password is
#     printed in a "does not exist" error, and every later `cast call` then demands a --keystore.
#   A Ledger instead:         SIGNER="--ledger"   — UNVERIFIED: no rehearsal has had a device attached.
#   anvil:                    SIGNER="--private-key <anvil account 0's private key>"
#   Mainnet: the key lives only on the operator's own machine, never on a host an autonomous agent
#   runs on, and the operator enters its password for the run. The keystore form is what Sepolia
#   proved; choosing --ledger instead makes verifying it against the device part of the go/no-go.

# the fee destination — see below
export PAYEE=0xB611Ff193DA8Fa9391C0A3DAa29C3c9a0F4D5199

export APP_VERSION=v1.0
export ETHERSCAN_API_KEY=<key>       # step 6 only

# forge's gas for its own sends. Empty on mainnet and anvil; on Sepolia, see 2a.
export GAS_X=                        # Sepolia: GAS_X="--gas-estimate-multiplier 800"

# filled in by step 2, not by hand
export RENDERER= STATE= APP= BLOCK=
```

**0a. The wallet is the deployer — before anything is broadcast.**

```sh
cast wallet address $SIGNER    # must print $DEPLOYER
[ "$(cast wallet address $SIGNER)" = "$DEPLOYER" ] \
  && echo "signer is $DEPLOYER" \
  || { echo "STOP: signer is not $DEPLOYER"; false; }
```

**If it prints anything else, stop.** On a mismatch the block exits non-zero, so a wrapper that
checks `$?` stops here; pasted or sourced, the next block still runs, and the `STOP` line is the
gate. With no address selector in `$SIGNER`, both tools sign with the
account the wallet offers, and that account becomes `owner()` of both contracts. This read is what
replaces the selector: it shows the account that will actually sign, where a selector only stated the
intent. On a Ledger it is the device's current account, so run it with the device on the app the
broadcast will use.

**`PAYEE` is one value for both networks and is deliberately not per-network.** It is a
fee-distribution contract at `0xB611Ff193DA8Fa9391C0A3DAa29C3c9a0F4D5199`, the same address on
Sepolia and on mainnet ([`docs/design.md` § The payee](docs/design.md#the-payee)). That property is
what removes the most likely way to deploy mainnet carrying a Sepolia value: there is no second
constant to pick the wrong one of. Its checked properties — it accepts a bare ETH transfer, it is one
address on both networks with the same beneficiary table, and its payout is permissionless while its
table changes only through its own delayed self-call — are in that section. If mainnet's go/no-go
rules for a different address, this is the one line that changes, and § The payee proof is what must
then be re-run against it.

## 1 — the gas window

**The three thresholds are fixed. The ceiling is computed, never quoted.**

| `cast base-fee` | do |
|:--|:--|
| **≤ 10 gwei** | **go** |
| 10 – 30 gwei | **hold** — wait, or take Branch B |
| **> 30 gwei** | **stop** |

```sh
cast base-fee --rpc-url "$RPC"                       # wei
cast base-fee --rpc-url "$RPC" | awk '{print $1/1e9" gwei"}'
```

Those three come from `MAX × FEE` = 256 × 0.005 = **1.28 ETH**, the most the collection can ever
gross: 10 gwei caps the launch at about a tenth of that ceiling, 30 gwei at a third
([`docs/design.md` § The gas window](docs/design.md#the-gas-window)).

The **never-above crossover** — where the deploy costs more than the collection can ever take in — is
not a number:

```sh
# launch_total_gas comes from step 1d, measured locally. It holds only while the target chain prices
# contract creation as anvil does, which is the check below.
node -e 'console.log(1.28e18 / Number(process.argv[1]) / 1e9 + " gwei")' "$LAUNCH_TOTAL_GAS"
```

**Do not hard-code it, and check the chain's gas schedule before trusting a local measurement.** Writing
the page is most of the launch, and what it costs is the chain's price for creating a contract. Sepolia's
is about 7× mainnet's since its 2026-10-06 fork (step 2a). Measured 2026-12-04, the creation of one
24,000-byte chunk of `0xff`, as `make chunk-check` estimates it and `Chunks.s.sol` sends it:

| chain | fork id | gas |
|:--|:--|--:|
| mainnet, block 26,559,708 | `0x07c9462e` | 5,287,279 |
| Sepolia, block 12,272,124 | `0x6c1d9423` | 37,622,322 |

anvil estimates 5,244,489, so on mainnet's present schedule a local total is right, and it is several-fold
too low the day mainnet takes Sepolia's. Run `make chunk-check RPC="$RPC"` at the go/no-go and compare it
with the first row.

The crossover also moves every time the bundle grows and every time anything in `src/` changes. During
development it moved six times in under two months, from 95.9 gwei down to 79.6. A runbook quoting a
figure is wrong by the time it runs. The fixed thresholds sit far below any of them, which is why they
are the part that needs no recomputing.

`> 30 stop` covers every case where the computed crossover and a remembered one could disagree, so no
run is ever approved on the strength of the formula alone.

**And the stop is a pause, not a decision to retake**: if gas is high, wait until it is not. There is no deadline on any of these sends, so a high base fee postpones the run
and nothing else; it does not want a recalculation, an approval or a smaller document. For scale, the
launch cost **about $6** at the 0.065 gwei base fee of 2026-12-01 with ETH at $1,698, against roughly
$2,000 at 25 gwei. The question at the go/no-go is "is gas cheap today", and the answer is obvious at
these distances.

## 2 — the steps

### Step 1 — preflight

Nothing is broadcast in this step. It produces the gas figure the window is read against and the
artifact hash the whole deploy is verified against.

**1a. The toolchain, asserted rather than assumed.** `devbox.json` pins `foundry@1.7.1` and
`nodejs@24`; a bare shell takes the host's. The pin is not cosmetic — an unpinned `forge` reports 114
lint findings on clean code, and an unpinned `node` gzips the bundle to **different bytes** and
charges different gas for them (`AGENTS.md` § Conventions).

```sh
devbox shell                          # or: direnv allow, once, and every shell is already inside
node --version                        # must print v24.12.0
node -p process.versions.zlib         # must print 1.3.1
forge --version | head -1             # must print forge Version: 1.7.1-dev
git submodule update --init            # the libs are pinned submodules; forge install would move them
```

Record the node and zlib versions in § Record. They are two of the four facts that identify the
artifact; the address set, which step 2 supplies, is the third, and the commit the page is built from
is the fourth — the page carries it (`__COMMIT__`, from `node app/commit.mjs`), so the same tree at two
commits that change nothing under `app/` gzips to different bytes.

**1b. The gates.**

```sh
forge build --force 2>&1 | tee /tmp/build.log
echo "build exit=${PIPESTATUS[0]}"                       # must be 0 — forge's status, not tee's
grep -E 'Compiling [0-9]+ files' /tmp/build.log          # must print, and record the file count
grep -c 'warning\[' /tmp/build.log                       # must be 0

forge test
echo "test exit=$?"                                      # must be 0, and record the test count

forge test --match-contract Parity && node test/parity.mjs
echo "parity exit=$?"                                    # must print: parity ok · 31 fixtures · 10 wings

make fmt
echo "fmt exit=$?"                                        # must be 0

git status --porcelain | wc -l                            # must be 0 — a dirty tree has no provenance
git rev-parse HEAD                                        # record: this is the commit being deployed
```

`--force` so the warning assertion runs over a full compile rather than a warm `out/` that prints
nothing; the file count is what proves the input was not empty. Run the two parity halves in that
order — `--force` wipes `out/parity`, and `node test/parity.mjs` fails until the Solidity half
rewrites the fixtures.

**The audit gate — and it needs a record to be one.** `make audit-check` fails when the scoped source
at `HEAD` is not what the newest audit reviewed, but with **no** record in the tree it prints
`nothing has been reviewed, 0 files checked` and exits 0. So this block asserts that a record exists,
and leaves choosing it to the script — the newest by its own `# recorded` line, never by directory
name:

```sh
if ! ls audits/*/SCOPE.sha256 >/dev/null 2>&1; then
  echo "STOP: no audit record — audit-check would pass having checked nothing"; false
else
  make audit-check     # must print: audit-check: <n> scoped file(s) at HEAD match the review of <sha> (<record>)
fi
echo "audit gate exit=$?"
```

Copy the record path and the reviewed commit from that line into § Record. A `src/` change after that
commit fails `audit-check`, and the way out is a new audit, not this step.

**1c. Build the artifact — once.**

The bundle cannot be built until the addresses exist, and the addresses do not exist until step 2.
So step 1c runs **after step 2b** and before step 5; it is written here because it is part of
preflight's measurement, and § Record carries the order actually executed. 1a and 1b run before the
first transaction.

**It therefore runs twice, and only one of the two artifacts is ever uploaded.** The rehearsal chain
in 1d builds one against anvil's addresses, which is what gives that run's `Chunks.s.sol` row its
gas; the real run builds another against the addresses from the real steps 2a and 2b, and **that** is the
artifact whose sha256 goes in § Record and which step 5 uploads and verifies. They are different
bytes with different hashes, by exactly the mechanism that makes the address set one of the three
facts identifying a bundle. Clear `app/dist/` between the two runs, so that a build which silently
failed cannot leave the rehearsal's artifact behind to be uploaded:

```sh
rm -rf app/dist && test ! -e app/dist/index.html.gz && echo 'app/dist cleared'
```

**1d. The launch total, measured for this launch.** Each row has a command; none is inherited.

**Measured on a fresh local chain at the commit step 1b recorded, before the first real
transaction.** Four of the five rows below read a broadcast receipt or a minted ward, and on a first
run against a given network none of those exist yet — so an operator filling this table on the
target chain would have to send the `Deploy.s.sol` and `DeployApp.s.sol` broadcasts, **more than half the launch's gas**,
before reading the window that broadcast is gated on. Deploy gas does not depend on the chain, so a
local chain is a valid source for all five rows:

```sh
anvil --port 8699 --silent &                       # a throwaway chain at this commit
#   then run steps 2a, 2b, 2d's build, 3, 4 and 5 against it — same commands, the real $PAYEE — with
#   only these four substituted, and 0a run first:
#     RPC=http://127.0.0.1:8699   CHAIN_ID=31337   DEPLOYER=<anvil account 0>
#     SIGNER="--private-key <anvil account 0's private key>"
#   ward #1's design is the owner's choice; for the gas figure any design that validates is enough.
```

Take the five rows from **that** run's receipts, sum them, and decide go / hold / stop. Then kill the
chain and start the real run at step 1a. The rehearsal is free, it exercises 1c's build before the
build matters, and it is the only way the window gates the transaction it exists to gate.

**How good the estimate is, stated so nobody re-derives it.** The only term that differs between the
local run and the target chain is the dapp bundle, because the substituted addresses differ and the
gzip follows the address text. Two independent realistic address triples agreed within 3 bytes; at ±10 bytes that is ±2,200 gas on ~16.1M, about **0.014 %**. It cannot move a
decision whose nearest threshold is 30 gwei against a computed crossover near 80. The figures that go
in § Record are the **real** run's receipts; these are the go/no-go's.

| Row | How | Depends on |
|:--|:--|:--|
| `Deploy.s.sol` | sum of `gasUsed` over the three transactions in `broadcast/Deploy.s.sol/$CHAIN_ID/run-latest.json` | the constructor arguments — faintly **payee-dependent**, so measure with the real `PAYEE` |
| `DeployApp.s.sol` | `gasUsed` of the one transaction in `broadcast/DeployApp.s.sol/$CHAIN_ID/run-latest.json` | its constructor arguments, `OWNER` and `APP_VERSION` |
| ward #1 mint | `forge test --gas-report`, `mint` row, `max` column | nothing |
| `setContractURI` | `≈ 72050 + 704 × URI bytes`, and the URI's length is known the instant the call is built — step 4 measures it | **ward #1's design**: 845–5,184 bytes of SVG across the 31 fixtures, a 6.1× spread |
| `Chunks.s.sol` | sum of `gasUsed` over `broadcast/Chunks.s.sol/$CHAIN_ID/run-latest.json` | the bundle, and the bundle depends on the compressor |

```sh
# on the rehearsal chain for 1d, and again after each real broadcast for § Record
for L in broadcast/Deploy.s.sol/$CHAIN_ID/run-latest.json broadcast/DeployApp.s.sol/$CHAIN_ID/run-latest.json \
         broadcast/Chunks.s.sol/$CHAIN_ID/run-latest.json; do
node -e 'const b=require("./"+process.argv[1]);let t=0n;
b.transactions.forEach((x,i)=>{const g=BigInt(b.receipts[i].gasUsed);t+=g;
console.log((x.contractName||x.function||x.transactionType).padEnd(32),g.toString(),b.receipts[i].transactionHash)});
console.log("commit",b.commit,"TOTAL",t.toString())' "$L"; done
```

**Read the `commit` key it prints.** `broadcast/*/run-latest.json` records the commit it was produced
at, and during development one stale receipt supplied every figure in a published gas table for weeks
before anybody read that field. If it is not the hash step 1b recorded, the figures are someone else's.

`$LAUNCH_TOTAL_GAS` is the sum of the five rows, from the rehearsal chain. Compute the crossover from
it, read `cast base-fee` **against `$RPC`, the real network**, and only then decide go / hold / stop.
The gas figure is local; the gas price never is.

### Step 2 — `Deploy.s.sol` and `DeployApp.s.sol`

Two scripts, two broadcasts, in this order: `Deploy.s.sol` sends `WardRenderer` → `State` →
`setRenderer` (three transactions, `Deploy.run`), then `DeployApp.s.sol` sends `App` (one transaction,
`DeployApp.run`).

**2·0. Replacing a `State` that is already on this chain? Empty it first.** On a first deploy there is
none, and this step is skipped. A redeploy leaves the old `State` holding its mint fees, and once the new
address is everywhere nothing names the old one.

```sh
export OLD_STATE=<the State being replaced>
OLD=$(cast balance "$OLD_STATE" --rpc-url "$RPC")
if ! [[ "$OLD" =~ ^[0-9]+$ ]]; then echo "STOP: the balance could not be read — run this block again"; false
elif [ "$OLD" = 0 ]; then echo "old State holds nothing — go on to 2a"
else echo "STOP: old State holds '$OLD' wei — sweep it before 2a"; false; fi
```

**On `STOP … sweep it`, all three of these, and then this block again until it says go on:**

1. `export STATE=$OLD_STATE`, then § The payee proof's block. It is the sweep.
2. § The payee proof's `distribute(address(0))`. Without it the fees have left `State` and reached nobody.
3. `export STATE=`, so nothing below can read the old address as the new one. Step 2c fills it in.

The old `State` can still be minted from, and that fee would need the same sweep again. Put `OLD_STATE` in
§ Record so it can be found.

**2a. Send `Deploy.s.sol`.**

```sh
PAYEE=$PAYEE OWNER=$DEPLOYER \
  forge script scripts/forge/Deploy.s.sol --rpc-url "$RPC" --broadcast --slow $GAS_X $SIGNER
```

**`--slow` is not optional.** Without it forge sends the three transactions without waiting for each
receipt, and pinned forge 1.7.1 then files their hashes under the wrong transactions in the log.
Measured on anvil, 40 runs without the flag and 40 with it: 34 of the first 40 logs were misfiled, and
none of the second 40. `tools/broadcast.mjs` now refuses such a log (34 of 34, where
the check before it accepted 24 of them). The two trades it cannot see need two `CREATE2`s or two calls to
one contract in one broadcast, and no script here sends either. But a refused log on launch day is still a
launch with no usable record, and `--slow` is what prevents one: it waits for each receipt before the next
send.

**`$GAS_X` is empty except on Sepolia, and there it is not optional either.** forge sets each
transaction's gas limit from its own simulation × 1.3, and pinned forge 1.7.1 prices contract
creation by the mainnet schedule. Sepolia has run a later fork since 2026-10-06 (`eth_config` fork id
`0x6c1d9423`) that charges about **7.2×** as much to create a contract: Sepolia's own
`eth_estimateGas` for `WardRenderer` is 32,758,945 against 4,578,870 on mainnet. Run as written, 2a's
first transaction ran out of gas at forge's 5,904,155 limit and reverted. A multiplier of 800 covers the 7.2×. Leave it empty on mainnet: there the simulation is right, and the
same multiplier would ask for more gas than a mainnet transaction may carry.

`PAYEE` is read by `vm.envAddress` (`scripts/forge/Deploy.s.sol:13`), which rejects an **unset** variable and
not a **wrong** one. No on-chain guard distinguishes a checksummed wrong payee from a right one —
`_checkPayee` (`src/State.sol:275`) rejects only `address(0)` and `address(this)`. That residual is
what § The payee proof exists for.

**2b. Send `DeployApp.s.sol` — once the endpoint has seen all of 2a.**

```sh
# A load-balanced endpoint can answer 2b's simulation from a node that has not seen 2a's last send,
# and forge then signs a nonce already used: "nonce too low: next nonce 3, tx nonce 2" on Sepolia.
SETTLED() { local want=$1 n; for i in $(seq 30); do
  n=$(cast nonce "$DEPLOYER" --rpc-url "$RPC") && [ "$n" -ge "$want" ] && { echo "nonce $n"; return; }
  sleep 2; done; echo "STOP: the endpoint is still behind (nonce ${n:-unread}, want $want)"; false; }
SETTLED $(node -e 'console.log(require("./"+process.argv[1]).transactions.length)' \
  broadcast/Deploy.s.sol/$CHAIN_ID/run-latest.json)
OWNER=$DEPLOYER APP_VERSION=$APP_VERSION \
  forge script scripts/forge/DeployApp.s.sol --rpc-url "$RPC" --broadcast $GAS_X $SIGNER
```

`OWNER` is required here too (`vm.envAddress` in `DeployApp.run`); `APP_VERSION` falls back to `v1.0`
when unset, so pass it rather than rely on the fallback. `App` is in this broadcast's own log, not
`Deploy.s.sol`'s, which is why step 2c reads two.

**If 2b fails on the nonce, nothing was sent:** the address forge printed holds no code. Run `SETTLED`
and 2b again; `App` lands at the next nonce's address instead. Run `SETTLED` with the nonce you expect
before every later send from `$DEPLOYER` too — steps 4 and 5 sit right behind a send of their own.

**2c. Read the addresses back out of the two broadcast records, checksummed.**

```sh
B=broadcast/Deploy.s.sol/$CHAIN_ID/run-latest.json
BAPP=broadcast/DeployApp.s.sol/$CHAIN_ID/run-latest.json
ADDR() { node -e 'const{transactions:t}=require("./"+process.argv[1]);
  const c=t.find(x=>x.transactionType==="CREATE"&&x.contractName===process.argv[2]);
  if(!c)process.exit(1);console.log(c.contractAddress)' "$1" "$2"; }

export RENDERER=$(cast to-check-sum-address "$(ADDR "$B" WardRenderer)")
export STATE=$(cast to-check-sum-address "$(ADDR "$B" State)")
export APP=$(cast to-check-sum-address "$(ADDR "$BAPP" App)")
export BLOCK=$(node -e 'const{receipts:r}=require("./"+process.argv[1]);
  console.log(Math.min(...r.map(x=>parseInt(x.blockNumber,16))))' "$B")
printf 'RENDERER %s\nSTATE    %s\nAPP      %s\nBLOCK    %s\n' "$RENDERER" "$STATE" "$APP" "$BLOCK"
```

**Checksummed, not lowercase.** The broadcast log is lowercase, and these exports are what the later
steps and § Record quote. The bundle does not take them: the build checksums each address it reads
from the log itself (`app/build.mjs`'s header comment), because the address is substituted as text and
the same deployment spelled two ways gzips to two sizes and two hashes. `BLOCK` is the first block the
deploy landed in. The dapp's docs page starts its event search at `State`'s own creation block, which
the build reads from the log and prints as `__STATE_BLOCK__`.

**2d. Confirm all three hold code**, because the broadcast record outlives the chain and a restarted
node leaves it naming addresses with nothing at them.

```sh
for v in RENDERER STATE APP; do eval a=\$$v
  printf '%-9s %s code bytes %s\n' "$v" "$a" "$(( ($(cast code $a --rpc-url "$RPC" | wc -c) - 3) / 2 ))"
done                                    # each must be > 0
cast call "$STATE" "renderer()(address)" --rpc-url "$RPC"   # must equal $RENDERER
cast call "$STATE" "payee()(address)"    --rpc-url "$RPC"   # must equal $PAYEE
cast call "$STATE" "owner()(address)"    --rpc-url "$RPC"   # must equal $DEPLOYER
cast call "$APP"   "owner()(address)"    --rpc-url "$RPC"   # must equal $DEPLOYER
```

Record all three addresses, `BLOCK`, and the four transaction hashes (three from 2a, one from 2b) in
§ Record.

**Then run step 1c now** — the bundle needs these addresses. Off a dev chain the build checks every
address against `deployments/$CHAIN_ID.json` and refuses to run without it (`app/build.mjs`, *"a build
for chain … is checked against its deployment record"*), so write the record from the two logs first:

```sh
make record RPC="$RECORD_RPC" CHAIN_ID="$CHAIN_ID"   # must print: attest: wrote deployments/<CHAIN_ID>.json — 3 contract(s)
node app/build.mjs --chain "$CHAIN_ID" --set RENOUNCED=__RENOUNCED__ --set COMMIT="$(node app/commit.mjs)"
#   no --dev: the query overrides are stripped, which is what the chain must get
ls -l app/dist/
sha256sum app/dist/index.html.gz app/dist/index.html
wc -c < app/dist/index.html.gz
grep -c "$STATE" app/dist/index.html          # must be ≥ 1 — proves the file was searched and substituted
grep -c '__APP__\|__CHAIN_ID__\|__COMMIT__\|__STATE__\|__STATE_BLOCK__\|__VERSION__\|__WARDRENDERER__' app/dist/index.html   # must be 0
grep -c '__RENOUNCED__' app/dist/index.html   # must be 1, on purpose — below
```

The build takes no addresses on its command line: it reads `State`, `WardRenderer`, `App`, their
creation blocks and `App`'s version argument from the two broadcast logs of steps 2a and 2b, and the
chain id from `--chain`, printing each value with its source. `COMMIT` is the commit this page is
built from, which the page's footer prints; the build does not read it itself, so it is passed from
`app/commit.mjs`, as `Makefile` does. That script refuses, and the build then stops on `COMMIT`'s
shape, when a tracked file differs from `HEAD` or an untracked file sits under `app/`; the deployment
record and the broadcast logs this step has just written are untracked and do not stop it. `RENOUNCED` is the one token no log
supplies, and it is set to its own name deliberately, as `Makefile` does on every build: the page
reads that literal as "not yet", and a transaction hash replaces it only after a step that is in
§ Not in this runbook. **So one `__RENOUNCED__` left in the bundle is correct; any other token is not.**

**The positive grep is not decoration.** The build refuses an unsubstituted token — it exits 1 with
`build: nothing to substitute for …` naming each one, and writes nothing. Searching for the real
`State` address proves the file the negative greps inspected is this build's output, substituted with
this deployment's addresses, rather than an empty, missing or leftover one.

Record the gzip's **sha256, its byte count, and the node and zlib versions from step 1a** in § Record.
Those four together are the artifact. **Build once. Never rebuild to verify** — the same tree gzips to
different bytes under a different compressor, so a rebuild performed in order to check the deploy can
fail a *correct* deployment, and a false red on launch day gets resolved either by aborting a good
deploy or by waving the check through
([`docs/design.md` § The bundle is a build, not a file](docs/design.md#the-bundle-is-a-build-not-a-file)).

### Step 3 — ward #1 is minted

**Before `setContractURI`, and before anybody else mints.** Two reasons, both properties of the first
transaction rather than of the metadata step after it: `tokenId` 1 goes to whoever mints first, and
`Hand.derive` reads the minter's address (`src/lib/Hand.sol:24`), so the collection wears the hand of
whichever key sends this. It must be the key whose hand the collection should wear.

The design is chosen by eye in the dapp's designer, which packs it into the mint call
(`app/src/index.html:587`) and displays the `uint64` nowhere. So **ward #1 is minted from the dapp**,
not from this runbook. The command form is here only for the anvil rehearsal and for reading the value
back:

```sh
export DESIGN=<uint64>          # only ever a value read back off the chain, never one typed in here
cast call "$STATE" "validate(uint64)(uint8)" "$DESIGN" --rpc-url "$RPC"   # must be 0
cast send "$STATE" "mint(uint64)(uint256)" "$DESIGN" --value 0.005ether \
  --rpc-url "$RPC" $SIGNER
```

Confirm it exists and is ward #1:

```sh
cast call "$STATE" "totalMinted()(uint256)" --rpc-url "$RPC"      # must be 1
cast call "$STATE" "record(uint256)(uint256)" 1 --rpc-url "$RPC"  # must be non-zero
cast call "$STATE" "ownerOf(uint256)(address)" 1 --rpc-url "$RPC" # must be the intended holder
```

A zero `record(1)` is the one ordering mistake this runbook can make; step 4's script refuses to run
on it (`tools/contract-uri.mjs:83`) rather than rendering a plausible image of nothing.

Record the mint's transaction hash and `gasUsed`.

### Step 4 — the collection metadata

`record(1)` read, the image rendered from it, `setContractURI` sent. **All three inputs to `preview`
come off the chain** — nobody types a design or an address into this step. That makes it impossible
for the image to depict a ward that does not exist, where computing it in advance made that merely
unlikely.

```sh
node tools/contract-uri.mjs --state "$STATE" --renderer "$RENDERER" --rpc "$RPC" --json
```

That prints the decoded `design`, `mintIndex` and `minter` for the record, and the URI. Everything but the
image comes from `docs/contract-uri.json`, including `external_link`, which is
`https://thestate.dnzn.dev/`. It can be changed by another `setContractURI` until the renderer is
locked. Then send it:

```sh
if ! URI=$(node tools/contract-uri.mjs --state "$STATE" --renderer "$RENDERER" --rpc "$RPC"); then
  echo "contract-uri failed — nothing sent"; false
elif [ -z "$URI" ]; then
  echo "empty URI — nothing sent"; false
else
  echo "URI bytes: ${#URI}"
  node -e 'console.log("setContractURI ≈ "+Math.round(72050+704*Number(process.argv[1]))+" gas")' "${#URI}"
  cast send "$STATE" "setContractURI(string)" "$URI" --rpc-url "$RPC" $SIGNER
fi
```

**Both guards on `$URI` are load-bearing and neither is a style preference.** The script's
verification writes to stderr and the URI to stdout, so on a failed check stdout is empty — but
command substitution does not propagate a non-zero exit, and `cast send` with an empty string
argument would succeed and store an empty collection URI. The `!` catches the exit code and the
`-z` test catches the empty capture.

**The send is inside the `else`, and that is the guard.** A `{ …; false; }` after `||` stops nothing
in a block that is pasted or sourced: the next line runs anyway. Measured on anvil, the earlier form of
this block printed both `nothing sent` lines and then sent `setContractURI("")` with status 1, emptying
a 2,579-byte collection URI. Inside the `if`, a failed
guard leaves the send unreachable and the block exits non-zero.

**Verification is on by default** and must not be switched off: `--no-verify` exists only so the check
can be disabled deliberately rather than forgotten. On the normal path the script reads `tokenURI(1)`
and asserts the image it computed is **byte-equal** to the one the contract's own metadata carries,
printing `contract-uri: verified — image is byte-equal to tokenURI(1)'s, N bytes` to stderr. That
equality is the guarantee this step exists for. It is a full byte comparison because a wrong
`mintIndex` changes the hand deep inside the SVG: in a deliberately-reddened run both images were 2,274
bytes and shared their first 64 characters, so a length check, a prefix check or an
eyeballed head would all have passed a wrong ward.

`setContractURI` is sent **before the renderer is ever locked** — it reverts once that door closes
(`src/State.sol:251`), which would leave the collection with no name, description or image on any
marketplace, permanently. Nothing closes that door in this runbook; see § Not in this runbook.

Record the transaction hash, `gasUsed`, and the URI's byte count.

### Step 5 — `Chunks.s.sol`, once the UI is stable

This step uploads the artifact built in step 1c/2d. Nothing between that build and this upload may
touch `app/`: any change under `app/` makes the built bundle stale, and a stale bundle uploaded here
makes every later statement about `html()` false.

```sh
APP=$APP GZIP=true forge script scripts/forge/Chunks.s.sol --rpc-url "$RPC" --broadcast --slow $GAS_X $SIGNER
```

The script prints `payload bytes`, one `chunk <i> <address>` line per chunk, and `html() bytes`.
`payload bytes` must equal the `wc -c` recorded in step 1c. 24,000 bytes per chunk (`MAX_CHUNK`'s
default in `scripts/forge/Chunks.s.sol`), so the chunk count is `ceil(gzip / 24000)`.

**If the script halts part-way, re-run this step in full.** The chunks are written outside `App`, and only
the final `setChunks` changes what it serves, so a run that stops before it leaves the previous document
up, whole. The chunks it wrote are orphaned and cost only their gas.

**If this stops with `the payload is empty`, look at the build, not at the chain.** It is a zero-length
`app/dist/index.html.gz`, refused before anything is sent. `CodelessChunk`
is the sibling error, and it is about the chain: a chunk did not land where the script predicted, because
the signing key sent something else in between. Nothing `App` serves has moved. Re-run the step.

Then check what the chain serves against the artifact:

```sh
node tools/chain-doc.mjs --app "$APP" --rpc "$RPC" --chain "$CHAIN_ID"
node -e 'const fs=require("node:fs"),{createHash}=require("node:crypto");
const d=fs.readFileSync("app/chain/index.html","utf8");
const m=d.match(/atob\("([A-Za-z0-9+\/=]+)"\)/);
if(!m) throw new Error("no gzip payload in html() — the document is not gzipped");
const b=Buffer.from(m[1],"base64");
console.log("payload "+b.length+" bytes  sha256 "+createHash("sha256").update(b).digest("hex"))'
sha256sum app/dist/index.html.gz
```

The two sha256s must be equal, and the two byte counts must be equal. **That is the comparison that says
the chain serves this page** — against the bytes that were uploaded, from the bundle built in step 1c, with no rebuild
anywhere in the path.

`html()` is **not** the artifact: it is a ~700-byte bootstrap wrapping `Base64.encode` of the payload
(`App.html`'s gzip wrapper), so `tools/chain-doc.mjs`'s own `sha256` line hashes the wrapper and is a
different figure with a different purpose. The payload extracted
out of the wrapper is what equals the gzip.

An independent second instrument on the same claim, reading the chunks' code directly rather than
`html()`'s base64 — worth running because the two share no decoding path:

```sh
N=$(cast call "$APP" "chunkCount()(uint256)" --rpc-url "$RPC")
[ "$N" -gt 0 ] || { echo "chunkCount is 0 — nothing uploaded"; false; }
: > /tmp/onchain.gz
for i in $(seq 0 $((N-1))); do
  P=$(cast call "$APP" "chunks(uint256)(address)" "$i" --rpc-url "$RPC")
  echo "chunk $i -> $P"
  cast code "$P" --rpc-url "$RPC" | sed 's/^0x00//' | xxd -r -p >> /tmp/onchain.gz
done
wc -c < /tmp/onchain.gz
cmp /tmp/onchain.gz app/dist/index.html.gz && echo 'chunk code: byte-identical to the artifact'
gunzip -c /tmp/onchain.gz | wc -c      # must equal the raw byte count from step 1c
```

The leading `00` is SSTORE2's one-byte prefix. The `gunzip` line is the check that the stored bytes are
a valid gzip of the expected size rather than merely the right length.

Record the chunk pointers, every transaction hash — one contract creation per chunk, then `setChunks` — and
the `html()` byte count. Take the hashes from § 1d's loop, which prints each receipt's own: this
script's log has been seen with two of its `transactions[].hash` swapped.

### Step 6 — verification reads, and Etherscan

Nothing is sent here except the verification requests.

```sh
cast call "$STATE" "name()(string)"            --rpc-url "$RPC"   # "State"
cast call "$STATE" "symbol()(string)"          --rpc-url "$RPC"   # "WARD"
cast call "$STATE" "renderer()(address)"       --rpc-url "$RPC"   # == $RENDERER
cast call "$STATE" "payee()(address)"          --rpc-url "$RPC"   # == $PAYEE
cast call "$STATE" "owner()(address)"          --rpc-url "$RPC"   # == $DEPLOYER
cast call "$STATE" "totalMinted()(uint256)"    --rpc-url "$RPC"   # 1 or more
cast call "$STATE" "rendererLocked()(bool)"    --rpc-url "$RPC"   # must be false
cast call "$STATE" "payeeLocked()(bool)"       --rpc-url "$RPC"   # must be false
cast call "$APP"   "locked()(bool)"            --rpc-url "$RPC"   # must be false
cast call "$APP"   "owner()(address)"          --rpc-url "$RPC"   # == $DEPLOYER
cast call "$APP"   "gzipped()(bool)"           --rpc-url "$RPC"   # true
cast call "$APP"   "version()(string)"         --rpc-url "$RPC"   # == $APP_VERSION
cast call "$APP"   "chunkCount()(uint256)"     --rpc-url "$RPC"   # the number of chunks step 5 printed
```

Every one carries its return types. A bare `cast call` exits 0 on undecoded hex and proves nothing
(`AGENTS.md` § Conventions).

**The collection URI, compared byte for byte rather than eyeballed.** `cast` prints a Solidity string
literal with escapes, so its character count is not the stored byte count — 2,574 printed characters
for a 2,559-byte URI in one rehearsal. Compare the bytes:

```sh
node tools/contract-uri.mjs --state "$STATE" --renderer "$RENDERER" --rpc "$RPC" > /tmp/uri.expected
cast call "$STATE" "contractURI()(string)" --rpc-url "$RPC" --json \
  | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>process.stdout.write(JSON.parse(s)[0]))' \
  > /tmp/uri.onchain
wc -c /tmp/uri.expected /tmp/uri.onchain
cmp /tmp/uri.expected /tmp/uri.onchain && echo 'contractURI: byte-identical to the verified string'
```

Both sides are derived from chain state — this re-derives nothing from a document and is not the
rebuild step 5 prohibits. `tokenURI(1)` is covered by step 4's verification, which asserted its image
equals the one in this URI.

**Etherscan.** `WardRenderer` takes no constructor arguments; the other two do.

```sh
forge verify-contract "$RENDERER" src/WardRenderer.sol:WardRenderer \
  --chain "$CHAIN_ID" --etherscan-api-key "$ETHERSCAN_API_KEY" --watch
sleep 20
forge verify-contract "$STATE" src/State.sol:State \
  --chain "$CHAIN_ID" --etherscan-api-key "$ETHERSCAN_API_KEY" --watch \
  --constructor-args "$(cast abi-encode 'constructor(address,address)' "$PAYEE" "$DEPLOYER")"
sleep 20
forge verify-contract "$APP" src/App.sol:App \
  --chain "$CHAIN_ID" --etherscan-api-key "$ETHERSCAN_API_KEY" --watch \
  --constructor-args "$(cast abi-encode 'constructor(address,string)' "$DEPLOYER" "$APP_VERSION")"
```

**Those commands submit. They do not prove whose source Etherscan shows.** `--watch` exits 0 on
`is already verified` as well as on a fresh verification, and Etherscan answers that for any address whose
code it can match to source it already holds. **The pass is this read, of the page a holder sees:**

```sh
forge build
node tools/etherscan-check.mjs --chain "$CHAIN_ID" WardRenderer="$RENDERER" State="$STATE" App="$APP"
```

It must end `etherscan-check: 3 address(es) on chain <CHAIN_ID> show this tree's source` and exit 0. It
compares every source file Etherscan shows with the one in this checkout, byte for byte, and the compiler,
optimizer, EVM version and pipeline with this build's. So run it at the commit that was deployed. Against
a verified contract built from a different `src/State.sol`, it refuses with `src/State.sol is not the file
in this tree`. The constructor arguments it prints
are not judged: the reads at the top of this step are what check them.

The `sleep`s are not decoration: Etherscan's free key allows 3 calls a second, and run back to back the
second and third calls failed `Max calls per sec rate limit reached`, exit 1,
the second after its submission had been accepted. Re-run a failed one. If `OWNER` was set to anything
other than `$DEPLOYER` in step 2a or 2b, both encodings take that value instead.

**The two ways a browser reaches the page,** on Sepolia and mainnet.

*This project's own gateway.* Load `https://thestate.dnzn.dev/`. **The pass is the footer's commit equal to
the artifact's in § Record**, which a cached or older page does not show. The gateway is gw44, which reads
`html()`, and the `App` it serves is the one `deploy/gw44.json` names. This is a smoke test and not a byte
comparison: `curl` gets only the gateway's shell, and the document is assembled in the browser, so that
evidence is a browser capture and no `cmp` here can replace it.

*A `web3://` client, with no gateway at all.* **Install it once, in the Sepolia run, and keep the directory.**
Its dependencies float, so an install on launch day would run code no rehearsal has run:

```sh
export W3=$HOME/.cache/state-web3     # the same directory on both networks
npm install --prefix "$W3" --ignore-scripts --silent web3protocol@0.6.3     # Sepolia only, never on mainnet
```

**The pass is the last line, `web3://: byte-identical to html()`:**

```sh
cast call "$APP" "resolveMode()(bytes32)" --rpc-url "$RPC" | cast to-ascii   # 5219
node tools/chain-doc.mjs --app "$APP" --rpc "$RPC" --chain "$CHAIN_ID"       # writes app/chain/index.html
cat > "$W3/get.mjs" <<'JS'
import { Client } from 'web3protocol';
import { getDefaultChainList } from 'web3protocol/chains';
const [app, id, rpc] = process.argv.slice(2), chains = getDefaultChainList();
chains.find(c => c.id === Number(id)).rpcUrls = [rpc];
const r = await new Client(chains).fetchUrl(`web3://${app}:${id}/`);
if (r.httpCode !== 200) throw new Error(`web3:// answered ${r.httpCode}`);
for await (const part of r.output) process.stdout.write(part);
JS
node "$W3/get.mjs" "$APP" "$CHAIN_ID" "$RPC" > "$W3/page.html" \
  && cmp "$W3/page.html" app/chain/index.html && echo 'web3://: byte-identical to html()'
```

It goes through `resolveMode()` and the ERC-5219 `request()`, which the gateway above never calls for the
document. **Never drop the chain from a `web3://` address:** a bare `web3://<APP>/` resolves on chain 1.
Our addresses follow the deployer's nonce, so the same key deploying in the same order lands at the same
address on every chain, and the bare form then serves the other chain's copy with no error to notice.

**No third-party gateway is read here.** This step used to run `make gateway-check` against `w3link.io`. It
failed on every public-chain run because that host could not reach a Sepolia endpoint, and nothing
this project ships depends on it. The target stays, for the local gateway `make gateway` runs.

### Step 7 — ownership to the Ops vault, in the same session

The deployer key owns both contracts only for the steps that need an owner: steps 4 and 5. Once step 6
has read everything back and the gateway serves this chain's document (`docs/ROADMAP.md` § Mainnet,
criterion 6, a fix there being a re-upload this key can still send), ownership moves to the Ops vault before the session closes, and from then on
every owner-only write is a vault proposal (§ Updating the page once the vault owns `App`). The vault
is the same address on every chain, so this step is the same on Sepolia.

```sh
export VAULT=0x00c0e88778E3e3d17AcaaBC7550deC7Ab61F3790
cast keccak "$(cast code "$VAULT" --rpc-url "$RPC")"  # must be 0xba9b297e80ca08951c199101e23f1b9f03cdb60dfb26980dab8a93c6a624ee73
cast call "$VAULT" "ownerCount()(uint256)" --rpc-url "$RPC"   # must be 4
cast call "$VAULT" "threshold()(uint256)"  --rpc-url "$RPC"   # must be 2
cast call "$VAULT" "getOwners()(address[])" --rpc-url "$RPC"  # must be the four owners the go/no-go recorded
```

**Any mismatch stops here.** The codehash pins the 45-byte proxy and the implementation it delegates
to, the same on mainnet and Sepolia; a length check would pass any minimal proxy. An address with no code, or a vault with other owners, would take
ownership with nobody able to act for it. `owners()` is not a function on this vault: it returns `0x`,
which reads as a failure rather than a missing function. Use `getOwners()`.

```sh
cast send "$STATE" "transferOwnership(address)" "$VAULT" --rpc-url "$RPC" $SIGNER
cast send "$APP"   "transferOwnership(address)" "$VAULT" --rpc-url "$RPC" $SIGNER
cast call "$STATE" "owner()(address)" --rpc-url "$RPC"   # must equal $VAULT
cast call "$APP"   "owner()(address)" --rpc-url "$RPC"   # must equal $VAULT
```

Record both hashes in § Record, each with its chain id: on chains where the same key deployed in the
same order (#19) the two sends are byte-identical, and only the chain tells them apart. If a read still shows `$DEPLOYER`, re-read before sending again: a
load-balanced RPC can answer from a node behind the receipt.

### Step 8 — stop

The collection is live, the metadata is correct, the document is on chain, the contracts are verified
and the Ops vault owns both. **Nothing is locked.** That is the end state of a launch, and § Not in
this runbook is where the rest went.

Fill in anything still blank in § Record before closing the session.

## Updating the page once the vault owns `App`

Step 5 needs `App`'s owner key, so it works until ownership moves to a multisig vault and not after.
From then on an update is one small vault transaction, and the key that writes the chunks has no say
over the page.

```sh
# 1. any funded key, at the commit being uploaded, with a clean tree
make dapp-nodev   CHAIN_ID="$CHAIN_ID" RPC="$RPC"
make chunks-write CHAIN_ID="$CHAIN_ID" RPC="$RPC" SEND_FLAGS="$GAS_X $SIGNER"     # prints POINTERS=0x…,0x…

# 2. a few blocks later, every signer, on their own checkout of that commit
make upload-calldata CHAIN_ID="$CHAIN_ID" RPC="$RPC" APP="$APP" POINTERS=<from 1>

# 3. propose the printed `to`, `value` and `calldata` on the vault, sign, wait out its delay,
#    run step 2 once more, then execute

# 4. after it executed
make upload-verify CHAIN_ID="$CHAIN_ID" RPC="$RPC" APP="$APP" POINTERS=<from 1>
```

**Step 2 is the review.** The vault shows addresses, which say nothing about the page, and `App` accepts
the right chunks in the wrong order. The command prints the call only when the bytes on chain are the page
that checkout builds, so a signer who runs it and gets the same calldata has checked the page. One who
does not has checked nothing.

**Why the wait and the second run:** a chunk reorged out after step 1 makes `setChunks` revert
`CodelessChunk`. Nothing served moves, and it still costs a proposal and the delay.

A page is built from the deployment record and the broadcast logs as well as the tree, so a signer needs
both committed. Off a dev chain the build stops without them.

## Branch B — the split run

A named branch, not advice to improvise on the day. Take it when `cast base-fee` reads **10–30 gwei**
at step 1, or when the window closes part-way through.

`Chunks.s.sol` is the largest divisible item — about a third of the launch at step 1d's figures, and
read from there rather than quoted here — and it already runs separately, "once the UI is stable".
Nothing forces same-day completion now that no door closes at launch: `setPayee` and
`setContractURI` both stay live, so a partial launch is not a half-finished one-way door.

| | Steps | Leaves |
|:--|:--|:--|
| **B1 — now** | 1, 2, 3, 4, then 6 **less** the `html()` and `chunkCount` reads | contracts live, ward #1 minted, metadata correct, document **not** on chain |
| **B2 — later** | 5, then the deferred reads in 6 | complete |

Two conditions on B2, and they are the whole risk of splitting:

- **The artifact is the one the real run's 1c built**, against the real steps 2a and 2b's addresses — not
  the rehearsal chain's. Do not rebuild it in B2. If `app/` has moved in the interval, that is a new
  artifact and a new hash, and § Record gets a second row rather than an edited one.
- **Re-read `cast base-fee` at B2.** It is a fresh go/hold/stop decision against the same table, on
  the remaining gas rather than the whole launch.

Between B1 and B2 the contracts are live and `html()` returns an empty document. Anyone loading
`web3://<APP>:<CHAIN_ID>/` sees nothing. That is visible and recoverable; it is not a failed deploy.

## The payee proof

The payee is protected **both ways**: a contract guard — `_checkPayee` in `src/State.sol` — *and* a
behavioural proof of control, which is this. The guard rejects
`address(0)` and `address(this)`; it cannot catch a checksummed, plausible, **wrong** address, and
`vm.envAddress` cannot either. This is the only end-to-end check that the fee path works.

It is nearly free on Sepolia. The proof is kept because it proves the path, not because a lock is
waiting on it.

Three checks, in order. The third is the load-bearing one.

```sh
export THIRD=<address>          # neither owner nor payee, holding gas and nothing else
export THIRD_SIGNER="--unlocked"   # or --account <name> / --ledger, for that account
cast call "$STATE" "owner()(address)" --rpc-url "$RPC"    # must not be $THIRD
cast call "$STATE" "payee()(address)" --rpc-url "$RPC"    # must be $PAYEE, and not $THIRD

B=$(cast balance "$STATE" --rpc-url "$RPC"); P=$(cast balance "$PAYEE" --rpc-url "$RPC")
echo "before the send, at latest: State $B  payee $P"
# a balance at one block, asked again while the node that answers has not reached that block
AT() { local v end=$((SECONDS+30)); while [ $SECONDS -lt $end ]; do
  v=$(cast balance "$1" --block "$2" --rpc-url "$RPC" 2>/dev/null) && [[ "$v" =~ ^[0-9]+$ ]] && { echo "$v"; return; }
  sleep 3; done; echo unread; }

if ! [[ "$B" =~ ^[1-9][0-9]*$ && "$P" =~ ^[0-9]+$ ]]; then
  echo "State holds nothing, or a read failed — this would prove nothing; nothing sent"; false
else
  TX=$(cast send "$STATE" "withdraw()" --rpc-url "$RPC" --from "$THIRD" $THIRD_SIGNER --json)
  N=$(node -e 'const r=JSON.parse(process.argv[1]);
if(r.status==="0x1")console.log(parseInt(r.blockNumber,16))' "$TX" 2>/dev/null)
  if ! [[ "$N" =~ ^[1-9][0-9]*$ ]]; then
    echo "withdraw: NO SUCCESSFUL RECEIPT — look the send up before sending again. It returned: $TX"; false
  else
    B0=$(AT "$STATE" $((N-1))); P0=$(AT "$PAYEE" $((N-1)))
    B1=$(AT "$STATE" "$N");     P1=$(AT "$PAYEE" "$N")
    echo "block $((N-1)): State $B0  payee $P0"
    echo "block $N: State $B1  payee $P1"

    node -e 'const a = process.argv.slice(1);
if (!a.every(v => /^[0-9]+$/.test(v))) {
  console.log("withdraw: NOT JUDGED — a balance could not be read; the send itself succeeded"); process.exit(1); }
const [p0,p1,b0,b1] = a.map(BigInt);
const ok = b0 > 0n && (p1 - p0) === b0 && b1 === 0n;
console.log("payee delta", (p1-p0).toString(), "swept", b0.toString(), "State after", b1.toString());
console.log(ok ? "withdraw: whole balance, to the payee, and nowhere else"
              : "withdraw: FAILED — see the three numbers above");
process.exit(ok ? 0 : 1)' "$P0" "$P1" "$B0" "$B1"
  fi
fi
echo "payee proof exit=$?"
```

**The send and the verdict are inside the `else`, and that is the guard** — the form step 4's URI
guards take, for the same reason: a `{ …; false; }` after `||` stops nothing in a block that is pasted
or sourced. In the earlier form, a zero balance printed the warning, sent `withdraw()` anyway, and the
verdict compared `0` with `0` and printed the success line with exit 0. The test also refuses a read
that did not return a number: `BigInt("")` is `0n`, so a failed first read of an empty `State` is the
same false pass by another route. Either way the block prints `payee proof exit=1` and sends nothing.

**The verdict reads the receipt's own block and the one before it, never `latest`.** On Sepolia a sweep
that worked once printed `FAILED`: the receipt was in block 12,248,843, and the reads after it, on the same
load-balanced endpoint, were answered from 12,248,842. A node that has not reached the block is asked again
for about 30 seconds a read. So there are two "before" figures, and each printed line says which block it is
from: `latest` decides whether to send, and the block before the receipt is what the verdict uses. Two
things this does not settle. A reorg can still undo a block `cast send` waited one confirmation for, and
another mint or transfer in the receipt's own block moves the figures, which fails as `FAILED` and is
settled by reading that block's transactions.

**Arbitrary precision and an explicit verdict, rather than `$((P1-P0))` and a `&&` chain.** Two
reasons, and the first is the one that matters:

- **A `&&` chain has no failing branch.** A `[ test ] && [ test ] && echo success` chain prints the
  success line or prints nothing, so a red reads as an operator who forgot to run the command. On the
  only end-to-end check that the fee path works, on launch day, a failure has to announce itself and
  set an exit code.
- **The payee's balance can exceed bash's integer range, and whether that matters is not an argument
  worth having twice.** Bash arithmetic expansion is signed 64-bit, so 2^63−1 wei = 9.223 ETH is the
  ceiling on an operand, and the payee's whole balance is an operand. As it happens the wrap is
  **common-mode and cancels**: the subtraction is modular, and the true delta is capped at
  `MAX × FEE` = 1.28 ETH so it always fits the signed range. Measured at payee balances of 9.2, 9.5,
  50 and 200 ETH, `$((P1-P0))` returns the correct delta every time. So the bash form was not wrong —
  it was *correct for a reason the reader has to reconstruct*, and one concurrent inbound transfer
  larger than 9.223 ETH between the two reads breaks the reconstruction while the arithmetic stays
  silent about it. `BigInt` removes the argument rather than winning it.

1. **A third account that is neither owner nor payee calls the permissionless `withdraw()`.** It needs
   no owner key — that is the point. The non-zero balance is the guard that stops this passing against an empty
   contract, where every assertion below is satisfied for free.
2. **The payee's balance increases by the full contract balance**, and `State` is left at zero. Both
   halves: a partial sweep and a sweep somewhere else fail different clauses.
3. **The destination is confirmed at the payee's own end, and the money is pushed out of it.** Checks
   1 and 2 are read from the sender's side of the transfer. Confirming only that `withdraw()` did not
   revert would pass for a contract that accepts ether and cannot pay it out — which fails the same
   way as a wrong address, one step later. So, at the distribution itself:

   ```sh
   cast code "$PAYEE" --rpc-url "$RPC" | wc -c                 # non-empty: a clone, not an EOA
   cast call "$PAYEE" "owner()(address)" --rpc-url "$RPC"      # the distribution's owner
   cast call "$PAYEE" "beneficiaries()((address,uint96,string,string)[])" --rpc-url "$RPC"
   cast balance "$PAYEE" --rpc-url "$RPC"                      # the swept amount has arrived

   # then push it out. distribute() is permissionless; address(0) is the native-asset sentinel.
   cast send "$PAYEE" "distribute(address)" 0x0000000000000000000000000000000000000000 \
     --rpc-url "$RPC" --from "$THIRD" $THIRD_SIGNER
   ```

   Read each beneficiary's balance at the receipt's block and at the block before it, with `AT` above, and
   check the deltas against its `bps`. **No
   multisig is needed for either half:** `receive()` accepts the push and `distribute(address)` is
   external and ungated, so the whole proof is one operator's. Changing the table is the part that is
   not — it goes through the contract's own `propose`/`applyQueued` with a delay that is **per
   chain**: 86,400 s on Sepolia and 604,800 s on mainnet when last read.

**On anvil, check 3 is not available.** The distribution holds no code on a fresh local chain, so the
sweep lands at a codeless address and the contract-payee half of the proof cannot be exercised. The
anvil rehearsal covers checks 1 and 2 only. Sepolia is where check 3 first runs for real, and it is
the main reason the Sepolia run exists.

## Record

Filled in as the steps execute, not reconstructed afterwards; a launch is recorded when this table is
complete. **The committed table stays blank:** a run fills a copy, committed beside its deployment
record as `deployments/$CHAIN_ID.md`, so a rehearsal's values are never the first thing a mainnet
operator reads here.

**Mainnet's addresses equal Sepolia's on purpose** (#19, ruled 2026-12-05): the same key deploys in
the same order, so one address names the collection on both chains. It is not a bug, and it is why
every hash below is read with its chain id.

| | Step | What | Value |
|--:|:--|:--|:--|
| | 1a | node / zlib / forge | |
| | 1b | commit deployed · files compiled · tests · parity · audit record and its reviewed commit | |
| | 1d | base fee at go/no-go (on `$RPC`) · launch total gas, **and which chain it was measured on** · crossover | |
| 1 | 2a | `WardRenderer` CREATE | tx: · gas: · addr: |
| 2 | 2a | `State` CREATE | tx: · gas: · addr: |
| 3 | 2a | `setRenderer` | tx: · gas: |
| 4 | 2b | `App` CREATE | tx: · gas: · addr: |
| | 2·0 | `OLD_STATE`, if one was replaced: swept tx · distribute tx · balance after | |
| | 2c | first block (`BLOCK`) | |
| | 1c | artifact: gzip sha256 · gzip bytes · raw bytes · node · zlib · addresses · commit | |
| 5 | 3 | ward #1 mint | tx: · gas: · design: · holder: |
| 6 | 4 | `setContractURI` | tx: · gas: · URI bytes: |
| 7 | 5 | chunk CREATE ×N | tx: · gas: · pointers: |
| 8 | 5 | `setChunks` | tx: · gas: |
| | 5 | `html()` bytes · payload sha256 (must equal the artifact's) | |
| 9 | 6 | `etherscan-check`'s last line, and its exit code | |
| 10 | payee proof | `withdraw()` by a third party | tx: · swept: · payee delta: |
| | 6 | `rendererLocked` / `payeeLocked` / `App.locked` / both `owner()` | all false · both $DEPLOYER |
| | 7 | the vault: codehash · `ownerCount` · `threshold` · `getOwners` | |
| 11 | 7 | `transferOwnership` on `State` | chain id: · tx: · `owner()` after: |
| 12 | 7 | `transferOwnership` on `App` | chain id: · tx: · `owner()` after: |

A row with a blank transaction hash is a step that did not run.

**On a real network the record and the broadcast logs are committed — after the launch, never before.**
`.gitignore` keeps real-network broadcast logs deliberately and does not ignore `deployments/` at all,
so both are tracked paths. Commit them in one commit of their own once step 5 has verified the
document. Not earlier: step 1c builds through `app/commit.mjs`, which refuses when a **tracked** file
differs from `HEAD`, so a `deployments/$CHAIN_ID.json` that is already committed makes the `make record`
of a re-run halt the very build it is run to enable. What committing buys is
[`attest.yml`](.github/workflows/attest.yml) — a weekly proof that every recorded chain still holds the
bytes this tree builds — and that is also a standing obligation: a later `src/` change either
redeploys that chain or drops its record.

**The logs go in with the record, not before it.** They are the irreplaceable half — `make record`
derives the record *from* them (`tools/attest.mjs --record` fails with *"the logs under `broadcast/`
create nothing on chain …"*) and `app/build.mjs` refuses to build off a dev chain without a record —
so it is tempting to commit them early for safekeeping. Do not: `app/commit.mjs`'s modified-file check
is **whole-tree** (`git diff --name-only HEAD --`, `app/commit.mjs:30`), not scoped to `app/` the way
its untracked check is, so a committed `run-latest.json` is a tracked modification the moment the next
broadcast rewrites it, and step 1c's build refuses exactly as it would for the record.

So Sepolia's logs and record both wait until `src/` freezes for the mainnet run — not while `src/` is
still moving and a redeploy is still possible. Until then they live untracked, and keeping a second copy
is someone's named job rather than a habit.

**And once they are tracked, every later broadcast on that chain commits them before step 1c builds.**
The order becomes: broadcast 2a and 2b → `make record` → commit the rewritten logs and the regenerated
record → then step 1c's build. Skipping that commit halts the build mid-launch.

**`app/commit.mjs` is not loosened to exclude `broadcast/`** — the obvious fix, and it is wrong. The
build *reads* those logs for every address, creation block and `App`'s version argument
(`app/build.mjs:16`, `tools/broadcast.mjs`), so excluding them would let the page's footer print a
commit whose logs differ from the ones that produced the page. That is the guarantee the refusal
exists for.
