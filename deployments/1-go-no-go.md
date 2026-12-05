# Mainnet (1) · go/no-go

`docs/ROADMAP.md` § Mainnet, criterion 1. Readings taken 2026-12-05 at block 26,566,844 from `main` at
`9557982`, clean tree. Each is re-taken on the day of the run if that is not the same session.
Drafted in the operator's session; every reading was re-measured independently by Lakos in the review
of #21. The Product Owner signs below.

| Reading | Value | Required | |
|:--|:--|:--|:--|
| Payee | `0xB611Ff193DA8Fa9391C0A3DAa29C3c9a0F4D5199`, codehash `0x74dd556839650b513669dc3b7d38a4a968b2dd31bbb3bbf70bceeaf59cb551d1` on mainnet and on Sepolia | the address `RUNBOOK.md` § 0 names, the same code on both chains | ok |
| `cast base-fee` | 0.326 gwei | ≤ 10 gwei: go (RUNBOOK § 1) | go |
| `make chunk-check` on mainnet | 24,000 bytes: 5,287,279 gas, 8% of the 59,941,408 block limit, under the 16,777,216 transaction cap | equal to § 1's mainnet row, 5,287,279 | equal |
| Audit gate (`make audit-check`) | `11 scoped file(s) at HEAD match the review of 9238a8458917` | passes at the commit deployed | ok |
| Deployer `0x9dD7fD36bdE18339eF619fAa30Bd372B1D5fdf1A` | nonce 0 · funded at blocks 26,566,867 and 26,566,926 | nonce 0 | ok |
| Deployer balance against the go window | 0.17664812 ETH (topped up at block 26,566,926) covers the launch at up to `0.17664812e18 / 16881469 / 1e9` ≈ 10.46 gwei | balance ≥ step 1d's launch total gas × 10 gwei, re-checked on the day with that day's total | ok |
| Ops vault `0x00c0e88778E3e3d17AcaaBC7550deC7Ab61F3790` | codehash `0xba9b297e80ca08951c199101e23f1b9f03cdb60dfb26980dab8a93c6a624ee73` · `ownerCount` 4 · `threshold` 2 | RUNBOOK step 7's pin | ok |
| Vault owners (`getOwners`) | `0x5A158aF8DC28FE756dB81Ef669e4Db2536bBC50d`, `0x2BEC51ee68882054Ed8F343f97B90278e8D6A0E8`, `0x357836fFcB45307FA7ff2A574F505753c961902B`, `0xcB83dC24453f008e986e27f331935DF6120EB6C6` | the set step 7 compares against | recorded |

**Gas.** The chunk reading equals § 1's mainnet row to the unit, so mainnet still prices contract
creation as anvil does, and RUNBOOK step 1d's local total holds there. Step 1d, rehearsed on anvil
at `9557982` (node 24.12.0, zlib 1.3.1, forge 1.7.1, the real payee's code etched in, ward #1 the
design Sepolia's wears):

| Row | gas |
|:--|--:|
| `Deploy.s.sol` | 6,639,355 |
| `DeployApp.s.sol` | 1,359,847 |
| ward #1 mint | 139,712 |
| `setContractURI` (2,552 URI bytes) | 1,865,299 |
| `Chunks.s.sol` (30,744 gzip bytes) | 6,877,256 |
| **total** | **16,881,469** |

Every broadcast log reads `commit` `9557982`. The crossover is `1.28e18 / 16881469 / 1e9` = 75.8 gwei,
and at today's base fee the run costs about `16881469 × 0.326e9` ≈ 0.0055 ETH. Re-measured on the day
if `main` has moved under `src/` or `app/`.

**Funding.** RUNBOOK § 1 says go up to 10 gwei, so the key must cover the launch at 10 gwei, with
priority fee on top: about `16881469 × 10e9` ≈ 0.17 ETH. Running out partway is worse
than a stalled run, because a failed send shifts every later address off Sepolia's. Unspent ETH stays
in the key.

**Branch protection on `main`.** The repository ruleset "main" is active on the default branch:
a pull request is required, the `ci` check must pass, and deletion and force-pushes are refused. The one bypass
is the admin role, in pull-request mode: an admin may merge a pull request past the rules, never push
around them. Decided 2026-12-05.

**Addresses.** The deployer's mainnet nonce is 0, so the run lands at Sepolia's addresses:
`WardRenderer` `0x6263A9276Ce0477b4b47c225C876a70De620d376`, `State`
`0xF5F6a788a50D74BE48adc76102Cd63F5581Cf289` and `App` `0xf0543Be66EcDA90F698e7Fb8290aEB25F6D4DE5C`.
That is intended (#19, ruled 2026-12-05). A failed send shifts every later address; RUNBOOK step 2's
`SETTLED` checks are what keep the order.

**Open, and not a gate for this run:**

- #1: no marketplace has yet rendered the collection. Mainnet indexers are a gate before any lock.
- #14: MetaMask mobile refuses the mint. Tested on mainnet before any lock.

## Decision

Go, 2026-12-05, from the Product Owner: "Go for mainnet".
