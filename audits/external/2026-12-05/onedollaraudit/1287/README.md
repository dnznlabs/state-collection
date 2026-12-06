# `State` — One Dollar Audit, engagement 1287

[`report.md`](report.md) **is the delivered report, untouched.** These are the bytes the auditor filed, with
nothing of ours added, so the content address below is the file's own. This file is the callout for
it: where it came from, what it covered, and how to check the copy.

| | |
|:--|:--|
| Hosted report (HTML) | <https://leftclaw.services/result/1287.html> |
| Delivered markdown, on IPFS | `bafkreibvxqwpbg4b2nz67v23dst533ek3soz7xkoqgtshjqlbwoy733xcm` — <https://bafkreibvxqwpbg4b2nz67v23dst533ek3soz7xkoqgtshjqlbwoy733xcm.ipfs.community.bgipfs.com/> |
| Engagement record | <https://www.onedollaraudit.com/audit/1287> · payment [tx](https://basescan.org/tx/0x7b76fe255e3e1df296d3046ade2d5004f9f9d157f77dc5bc035aee4e2bdfbcb9) on Base |
| Target | `State` [`0xF5F6a788a50D74BE48adc76102Cd63F5581Cf289`](https://etherscan.io/address/0xF5F6a788a50D74BE48adc76102Cd63F5581Cf289#code), Ethereum mainnet (1) |
| Commissioned | 2026-12-05 18:01:58 CST; completed 2026-12-06 00:26:53Z, pulled 2026-12-06T01:06Z |
| Severity counts, as filed | 0 Critical · 0 High · 2 Medium · 7 Low · 12 Informational |
| Vendor | One Dollar Audit (LeftClaw Services). An AI auditor, $1 per engagement; it calls its own work "an AI first-pass, not a Big-4 replacement" |

**Checking this copy** takes one fetch and one compare, and the content address is of `report.md` itself:

```sh
curl -sS -L "https://bafkreibvxqwpbg4b2nz67v23dst533ek3soz7xkoqgtshjqlbwoy733xcm.ipfs.community.bgipfs.com/" | cmp - report.md && echo identical
# or, without the gateway: CIDv1, raw codec, sha2-256 of report.md == bafkreibvxqwpbg4b2nz67v23dst533ek3soz7xkoqgtshjqlbwoy733xcm
```

**No disposition is recorded here; none of it is the auditor's to make.** The index for this
filing is [`INDEX.md`](../../INDEX.md). The rules for filing an external review are in
[`audits/README.md`](../../../../README.md) § External commissioned reviews. Every finding's
disposition is in [`SECURITY.md`](../../../../../SECURITY.md) § Commissioned external review.
