# State · roadmap

What is left between this tree and a finished collection, and what "done" means at each step. The
contracts, the renderer, the dapp and the runbook are built; what remains is running them on public
chains and then closing the doors.

Milestones run in order. A milestone is done when every criterion below it is met: a command someone
else can run and watch pass, or, where the criterion accepts a judgement, a written sign-off that says
so. A criterion that changes is amended here, in the same change as whatever moved it.

| Milestone | Goal | Status |
|:--|:--|:--|
| [Sepolia](#sepolia) | The audited tree deployed and run end to end on Sepolia from this repository, and a person accepts the product from a browser wallet | **done** 2026-12-05, accepted in writing by the Product Owner |
| [Mainnet](#mainnet) | The runbook Sepolia proved, executed on mainnet behind a written go/no-go. Ends live, correct and **owned by the Ops vault**, nothing locked | **done** 2026-12-05, recorded in `deployments/1.md` |
| [Locks and renounce](#locks-and-renounce) | `State`'s doors closed in order and its ownership renounced, after mainnet has been watched under real use; `App` stays with the Ops vault | not started |

**Going public is not a milestone** and is not tied to one; whenever it happens, it follows
[§ Going public](#going-public).

**Entry, before any of them: the final audit.** `make audit` on this repository, its record filed
under `audits/`, `SECURITY.md` written from it, and the reviewed commit tagged. From then on every
deploy passes RUNBOOK step 1b's audit gate, which refuses to run without that record: `make
audit-check` alone exits 0 in a tree with no record. A `src/` change after the audit is a new audit,
not a footnote.

## Sepolia

The contracts on Sepolia today were deployed from an earlier history and from source that has since
changed, so this is a fresh deployment, not a continuation.

1. **`RUNBOOK.md` executed on Sepolia from a commit that passes step 1b's audit gate**, every transaction
   in the filled § Record table committed as `deployments/11155111.md` with the deployment record.
2. **Verified source:** `tools/etherscan-check.mjs` ends `3 address(es) on chain 11155111 show this
   tree's source` (RUNBOOK step 6).
3. **The page is served two ways:** `https://thestate.dnzn.dev/` shows the footer commit recorded in
   § Record, with `deploy/gw44.json` naming the new `App`; and the chain-qualified `web3://` client of
   RUNBOOK step 6 prints `web3://: byte-identical to html()`.
4. **A mint from a browser wallet, not a script, by an account that is not the deployer**, and the
   gallery shows wards from two wallets with visibly different hands. A wallet on another network is
   refused at the button and at the press, and the network menu can switch it.
5. **The fee path proved end to end:** RUNBOOK § The payee proof passes all three checks against the
   new `State`, and the balance of every `State` this collection has left on Sepolia is swept and
   distributed (RUNBOOK step 2·0).
6. **The page on a phone:** every control on every route usable at phone width with no horizontal
   overflow, and a holder can burn a ward from its page and see the collection say so, measured in a
   browser against the Sepolia deployment.
7. **The terminal sequence rehearsed on a separate, throwaway deployment**, never the one above:
   `setContractURI` → `lockRenderer()` → `lockPayee()` → `renounceOwnership()` on `State` → the dapp
   rebuilt with `RENOUNCED` and re-uploaded → `App.lock()` → `renounceOwnership()` on `App`, each
   verified by a read before the next. What it teaches is written into
   [Locks and renounce](#locks-and-renounce), not into `RUNBOOK.md`, which stays lock-free.
8. **Every deviation from the runbook found on the run is folded back into `RUNBOOK.md`.**
9. **External rendering recorded:** whether a third-party indexer shows the collection and ward #1's
   image, with its response. A viewer that ignores a `data:` image is a finding, not a blocker.
10. **A person has used the dapp from a wallet and signed off, in writing.** A judgement, so a
    sign-off.

## Mainnet

The mainnet key is held and used only by the person running the launch, on their own machine. It
never sits on a host an autonomous agent runs on, and no agent signs with it unattended.

1. **A written go/no-go before the first transaction.** It names the payee, records `cast base-fee`
   against RUNBOOK § 1's table, and records two re-reads taken that day: `make chunk-check` on mainnet
   compared with § 1's table, because contract-creation pricing is what decides whether a local gas
   total holds; and RUNBOOK step 1b's audit gate passing at the commit being deployed. It also decides branch
   protection on `main`, which from here on is the source of immutable contracts.
2. **`RUNBOOK.md` executed in order**, every transaction hash recorded against its step and committed
   as `deployments/1.md` with the deployment record.
3. **`contractURI()` returns the final JSON**, byte-compared as RUNBOOK step 6 does.
4. **`html()` equals the artifact § Record names**, compared against the uploaded bytes and never a
   rebuild (`docs/design.md` § The bundle is a build, not a file).
5. **Verified source:** `tools/etherscan-check.mjs` passes for all three contracts on chain 1.
6. **The gateway serves mainnet:** `deploy/gw44.json` gains chain `1` with this `App` and makes it the
   default, `deploy/chains.json` gains a mainnet endpoint, and `https://thestate.dnzn.dev/` serves the
   mainnet document while Sepolia's moves to `https://thestate.dnzn.dev/11155111/`. Both load. This
   step comes after criterion 4, so the site never points at an unverified document, and before
   criterion 8: a bad document found here is fixed by a re-upload, which the deployer key can still
   send and the vault only by proposal.
7. **Nothing is locked and nothing renounced:** `rendererLocked()`, `payeeLocked()` and `App.locked()`
   all read `false`.
8. **Ownership moves to the ops multisig in the launch session, and is proved** (RUNBOOK step 7).
   The deployer key owns the contracts only for steps 4 and 5. Once step 6 and criterion 6 have
   passed, the vault
   `0x00c0e88778E3e3d17AcaaBC7550deC7Ab61F3790` is read as a contract with the expected signer set,
   then `transferOwnership` on both contracts, and `owner()` reads that vault on both. Sepolia's two
   contracts, deployed before this step existed, move in the same session as mainnet's. The two
   chains share every address (#19, ruled 2026-12-05), so a proposal's payload cannot say which chain
   it is for: every vault proposal names its chain id in its note, and each signer confirms the chain
   in the vault before signing. After it, every `setRenderer`,
   `setContractURI` and `setPayee` is a multisig proposal: custody is bought with response time, on
   purpose.

The one irreversible thing this milestone does is deploy immutable contracts: their addresses,
bytecode and chunk payload can afterwards only be abandoned, never changed. That is why the go/no-go
exists.

## Locks and renounce

Entered only once mainnet has been **watched**: real mints, real wallets, real indexers, and a final
fee destination. That is a judgement over time, not a runbook step, which is why this is its own
milestone. After it, nothing can change a ward, its art or its fees again, including a mistake made
here; only the page, which the Ops vault keeps. The order is `docs/design.md` § One-way doors; every
send is a multisig proposal, named by chain id as § Mainnet criterion 8 says. It matters most here:
`lockRenderer()`, `lockPayee()` and `renounceOwnership()` take no arguments, so the same proposal on
the other chain is the same bytes.

**The wait is deliberate, from 2026-12-05.** Launch day; the Product Owner is letting mainnet bake
before anything here is locked. What opens the gate is
[#1](https://github.com/dnznlabs/state-collection/issues/1) closing — whether any marketplace renders
`contractURI` — and not a date, because criterion 4 cannot answer whether the metadata is changing
while #1 is open.

1. **A written go/no-go**, separate from mainnet's, recording what was observed under real use and
   that nothing is left to change.
2. **The payee is final, and proved again** with RUNBOOK § The payee proof before `lockPayee()`.
   That proof judges a third party's `withdraw()` by the payee's balance delta, so it shows the ether
   **arrives**; it does not show the payee can move it **on**, and `withdraw()` has no second route, so a
   payee that cannot pay out is permanent once locked (commissioned review 1287 M-1). For the payee
   deployed at launch both halves are already proved on mainnet: arrival, and onward movement by
   `distribute(address(0))`, tx `0xf828270f…22a74` at block 26,567,208, which emptied it and split the
   swept 0.005 ETH 20/40/40 (`deployments/1.md` § Beyond the table). **Nothing is outstanding for
   today's payee. If `setPayee` changes it before `lockPayee()`, both halves are re-proved against the
   new payee.**
3. **Parity passes on the exact deployed path tables** before `lockRenderer()`: the art is fixed at
   that transaction, and a green `main` is not the same claim as the deployed renderer being the
   reviewed one.
   Two reads at that same transaction, because `lockRenderer()` checks neither: **`State.tokenURI`
   for a live id, read through `State`** immediately before the lock, and the renderer's
   **`extcodehash` published with the lock transaction** (1287 M-2 and L-1).
4. **The locks in order**, each verified by a read before the next: `setContractURI` if the metadata
   is changing at all, then `lockRenderer()`, then `lockPayee()`. Both lock reads end `true`.
   **Two product decisions come first, both the Product Owner's and both one-way:**
   [#30](https://github.com/dnznlabs/state-collection/issues/30), the traits that disagree with the
   image, because `lockRenderer()` freezes every trait; and
   [#1](https://github.com/dnznlabs/state-collection/issues/1), whether any marketplace renders
   `contractURI`, because `setContractURI` reverts `Locked()` once `rendererLocked` is true — the
   collection's name, description and image freeze with the renderer. Whether the metadata is
   changing at all is therefore unanswerable while #1 is open, and after the lock it cannot be
   revisited.
5. **`renounceOwnership()` on `State`, then the dapp rebuilt with `RENOUNCED=<that tx hash>` and
   re-uploaded** through a vault proposal (`RUNBOOK.md` § Updating the page once the vault owns `App`).
6. **Every hash recorded**, and the README updated to say `State` is immutable and unowned, and that
   the Ops vault owns the page.

**`App` is neither locked nor renounced** (ruled 2026-12-05). The Ops vault keeps it so the page can
be fixed; leaving it open freezes nothing about the wards.

**Rehearsed on Sepolia, 2026-12-05** (throwaway `State` `0x456dEEAE443EdFEb52A17bAC69D0C2cA3eA0B2B3`,
`App` `0x2Cc694764D0ee72Dbd76d4c714dE93903A514B44`), the whole sequence above, `App.lock()` included,
each step read back before the next. It ran the earlier plan, which also locked and renounced `App`.
What it showed:

- **A refusal changes meaning after a renounce.** While owned, a locked setter reverts `Locked()`
  (`0x0f2e5b6c`); once renounced, the same call reverts `Unauthorized()` (`0x82b42900`) because the
  owner check runs first. So the go/no-go verifies each door by reading its state (`rendererLocked`,
  `payeeLocked`, `locked`, `owner()`), never by which error a probe returns.
- **`lockRenderer()` refuses before `setContractURI`** (`NoContractURI()`, `0x854ea04c`), as
  `docs/design.md` says. The order cannot be got wrong silently.
- **The rebuild is the slow step.** It needs `make record`, a non-dev build with
  `RENOUNCED=<State's renounce tx>`, the chunk upload, and the chain-document equality. The page cannot be built before `State`'s renounce lands, because its hash is
  an input, so on mainnet the chunk writes, the signers' `make upload-calldata` comparison and the
  `setChunks` proposal are a second signing round after it. Plan both rounds as one session.

## Going public

Making this repository public is one-way: once public, it can be copied, cached and indexed, and
taking it private again does not unpublish anything. So it waits for a written go/no-go, and runs in
this order:

1. **Nothing private in the tree, measured two ways.** The secret scan with the private term
   profile (`BETTERLEAKS_CONFIG` set, `pre-commit run betterleaks-tree --hook-stage manual
   --all-files`), **and** a `git grep` for the names of every private repository. The term profile
   holds no repository names, so the scan alone does not cover them. Run each against a tree known
   to contain a hit first, so a clean result means something.
2. **The go/no-go, written**, citing both results and the commit they were taken at.
3. **Shut the door before the flip.** Nothing here handles outside contributions yet, so the repository
   goes public with pull requests limited to collaborators. Set it, then read back that
   `gh api repos/dnznlabs/state-collection --jq .pull_request_creation_policy` prints
   `collaborators_only`, the same as the public `rake`. The flip does not happen while it prints `all`.
4. **Flip the visibility:**
   `gh repo edit dnznlabs/state-collection --visibility public --accept-visibility-change-consequences`.
5. **Switch on private vulnerability reporting, the channel `SECURITY.md` names.** GitHub offers it
   only on a public repository, so this is the first thing after the flip:
   `gh api -X PUT repos/dnznlabs/state-collection/private-vulnerability-reporting`.
6. **Read everything back:**
   - `gh api repos/dnznlabs/state-collection/interaction-limits` prints `collaborators_only`. On `rake`
     it comes from the organisation (`"origin": "organization"`, expiring 2027-05-27), so this
     repository should inherit it at the flip. If it answers 404 or a looser limit, set a repository
     limit of `collaborators_only` for the longest duration at once. Either way, record the expiry:
     nothing announces when the limit lapses.
   - `gh api repos/dnznlabs/state-collection/private-vulnerability-reporting -q .enabled` prints
     `true`.
   - The Security tab shows **Report a vulnerability** to a signed-in account that is not a member.
   - `gh api repos/dnznlabs/state-collection/rulesets` still lists `main` as `active`.
