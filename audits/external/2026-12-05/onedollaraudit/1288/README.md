# `WardRenderer` — One Dollar Audit, engagement 1288

[`report.md`](report.md) **is the delivered report, untouched.** These are the bytes the auditor filed, with
nothing of ours added, so the content address below is the file's own. This file is the callout for
it: where it came from, what it covered, and how to check the copy.

| | |
|:--|:--|
| Hosted report (HTML) | <https://leftclaw.services/result/1288.html> |
| Delivered markdown, on IPFS | `bafkreihbkgldabnyxct7mrgu52r33bdh3r22qh64tugwxyles72kpftvyi` — <https://bafkreihbkgldabnyxct7mrgu52r33bdh3r22qh64tugwxyles72kpftvyi.ipfs.community.bgipfs.com/> |
| Engagement record | <https://www.onedollaraudit.com/audit/1288> · payment [tx](https://basescan.org/tx/0xf92d28012e84e5f61fce3648cd02cf2b56607f59e3ded8ec273d77e1e993e5f4) on Base |
| Target | `WardRenderer` [`0x6263A9276Ce0477b4b47c225C876a70De620d376`](https://etherscan.io/address/0x6263A9276Ce0477b4b47c225C876a70De620d376#code), Ethereum mainnet (1) |
| Commissioned | 2026-12-05 18:02:16 CST; completed 2026-12-06 00:36:20Z, pulled 2026-12-06T01:06Z |
| Severity counts, as filed | 0 Critical · 0 High · 0 Medium · 7 Low · 11 Informational |
| Vendor | One Dollar Audit (LeftClaw Services). An AI auditor, $1 per engagement; it calls its own work "an AI first-pass, not a Big-4 replacement" |

**Checking this copy** takes one fetch and one compare, and the content address is of `report.md` itself:

```sh
curl -sS -L "https://bafkreihbkgldabnyxct7mrgu52r33bdh3r22qh64tugwxyles72kpftvyi.ipfs.community.bgipfs.com/" | cmp - report.md && echo identical
# or, without the gateway: CIDv1, raw codec, sha2-256 of report.md == bafkreihbkgldabnyxct7mrgu52r33bdh3r22qh64tugwxyles72kpftvyi
```

**No disposition is recorded here; none of it is the auditor's to make.** The index for this
filing is [`INDEX.md`](../../INDEX.md). The rules for filing an external review are in
[`audits/README.md`](../../../../README.md) § External commissioned reviews. Every finding's
disposition is in [`SECURITY.md`](../../../../../SECURITY.md) § Commissioned external review.
