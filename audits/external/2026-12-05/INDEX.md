# Commissioned external reviews — 2026-12-05

**Three $1 engagements with One Dollar Audit (LeftClaw Services), one for each mainnet contract.**
Each delivered report is filed untouched at `onedollaraudit/<job>/report.md`, with its callout in the
sibling `README.md`. Elanik commissioned them at Denizen's request on 2026-12-05 between 18:01 and
18:03 CST, paying from `0x5A158aF8DC28FE756dB81Ef669e4Db2536bBC50d` on Base. All three were delivered
within the hour and pulled here at 2026-12-06T01:06Z. Tracked in
[#28](https://github.com/dnznlabs/state-collection/issues/28).

**This is an index, not a rollup.** It is deliberately not an `AUDIT.md`: that name means a run of
this project's own two-leg method, reconciled into one set of findings, and there are no legs here.
See [`audits/README.md`](../../README.md) § External commissioned reviews for the rules. Every
finding's disposition is in [`SECURITY.md`](../../../SECURITY.md) § Commissioned external review,
not here.

## The three engagements

| job | target (chain 1) | severity counts, as filed | filed | hosted | IPFS CID |
|:--|:--|:--|:--|:--|:--|
| [1287](https://www.onedollaraudit.com/audit/1287) | `State` `0xF5F6a788…f289` | 0C · 0H · **2M** · 7L · 12I | [`report.md`](onedollaraudit/1287/report.md) · [callout](onedollaraudit/1287/README.md) | [html](https://leftclaw.services/result/1287.html) | `bafkreibvxqwpbg4b2nz67v23dst533ek3soz7xkoqgtshjqlbwoy733xcm` |
| [1288](https://www.onedollaraudit.com/audit/1288) | `WardRenderer` `0x6263A927…d376` | 0C · 0H · 0M · 7L · 11I | [`report.md`](onedollaraudit/1288/report.md) · [callout](onedollaraudit/1288/README.md) | [html](https://leftclaw.services/result/1288.html) | `bafkreihbkgldabnyxct7mrgu52r33bdh3r22qh64tugwxyles72kpftvyi` |
| [1289](https://www.onedollaraudit.com/audit/1289) | `App` `0xf0543Be6…DE5C` | 0C · 0H · **1M** · 6L · 6I | [`report.md`](onedollaraudit/1289/report.md) · [callout](onedollaraudit/1289/README.md) | [html](https://leftclaw.services/result/1289.html) | `bafkreifpely6eu24inivt6gu3id3a2i2v6fqzcmnzxiuqf2f255wl63r7a` |

None of the three reports has a Critical or High finding. Each `report.md` is the delivered file
**untouched**, so every CID above is that file's own content address (CIDv1, raw codec, sha2-256),
verified locally. Each callout's `curl … | cmp - report.md` was run against the committed file and
printed `identical`.

## What they read

Every engagement read the **verified source at the deployed address**, not this repository. 1287
used Sourcify's exact match; 1288 and 1289 used Etherscan, because Sourcify had no match. No tests,
spec, `RUNBOOK.md`, `docs/ROADMAP.md` or decision log were available to the auditor, and each report
says so. Three things follow:

1. **The code they reviewed is immutable.** A finding cannot be patched at these addresses. It is
   operational guidance, a new deployment (for the renderer, a `setRenderer` before
   `lockRenderer()`), or accepted.
2. **A finding may already be answered here, and the auditor could not know that.** Several repeat
   leads from this project's own review ([`audits/2026-12-05/AUDIT.md`](../../2026-12-05/AUDIT.md)).
   Where a test pins a property or the roadmap settles a question, the disposition cites it.
3. **They read live state.** Each report pins the block it read. At that block, `rendererLocked`,
   `payeeLocked` and `App.locked` were all `false`, which the reports use to bound every Medium.

## The items to read first

- **1287 M-1: `lockPayee()` can make a payee that cannot receive permanent.** `withdraw()` has no
  second route.
- **1287 M-2: `lockRenderer()` freezes the renderer's address, not its behaviour.** A proxy, a
  mutable dependency, or a contract created and destroyed in one transaction all pass its two
  checks.
- **1289 M-1: a chunk that self-destructs in its creation transaction passes `_requireChunk`.**
  `lock()` can then freeze a pointer that is emptied, or redeployed with different bytes, when the
  transaction ends. The auditor reproduced it on anvil against the deployed runtime bytecode.
- **1288 L-1 to L-5: traits that do not describe the image.** Two of them were reproduced against
  the mainnet renderer while filing; see [#30](https://github.com/dnznlabs/state-collection/issues/30).

## Provenance

| | |
|:--|:--|
| Vendor | One Dollar Audit, by LeftClaw Services: an AI auditor, paid $1 per engagement, escrowed on Base (service type 4 on `0xb2fb486a9569ad2c97d9c73936b46ef7fdaa413a`) |
| Method, as the vendor states it | `deep-audit v3` / "two-phase audit v3": x-ray pre-scan, context agents, checklist agents, then 12 blind attack agents, reconciled with a coverage gate. Each report's own header carries its agent counts |
| Stage at delivery | `audit-pass-2-pashov`, status `complete`, read from each job's API record |
| What the vendor says about itself | "an AI first-pass, not a Big-4 replacement" |
| Independence from this project's own review | different vendor and harness, no access to this repository; both are language models, so their blind spots may still be correlated |
| Pulled by | Elanik, 2026-12-06T01:06Z, from each job's IPFS link, CIDs verified locally |

**Append-only, like every audit here.** Nothing in this directory is edited later. A correction goes
in the next filing, or in the next audit's `AUDIT.md`, marked as superseding.
