# `App` — One Dollar Audit, engagement 1289

[`report.md`](report.md) **is the delivered report, untouched.** These are the bytes the auditor filed, with
nothing of ours added, so the content address below is the file's own. This file is the callout for
it: where it came from, what it covered, and how to check the copy.

| | |
|:--|:--|
| Hosted report (HTML) | <https://leftclaw.services/result/1289.html> |
| Delivered markdown, on IPFS | `bafkreifpely6eu24inivt6gu3id3a2i2v6fqzcmnzxiuqf2f255wl63r7a` — <https://bafkreifpely6eu24inivt6gu3id3a2i2v6fqzcmnzxiuqf2f255wl63r7a.ipfs.community.bgipfs.com/> |
| Engagement record | <https://www.onedollaraudit.com/audit/1289> · payment [tx](https://basescan.org/tx/0x6faf8e24be60d5f04df0c2c9a4c3372777f6af8344f77aa8b420b481be218314) on Base |
| Target | `App` [`0xf0543Be66EcDA90F698e7Fb8290aEB25F6D4DE5C`](https://etherscan.io/address/0xf0543Be66EcDA90F698e7Fb8290aEB25F6D4DE5C#code), Ethereum mainnet (1) |
| Commissioned | 2026-12-05 18:02:32 CST; completed 2026-12-06 00:57:44Z, pulled 2026-12-06T01:06Z |
| Severity counts, as filed | 0 Critical · 0 High · 1 Medium · 6 Low · 6 Informational |
| Vendor | One Dollar Audit (LeftClaw Services). An AI auditor, $1 per engagement; it calls its own work "an AI first-pass, not a Big-4 replacement" |

**Checking this copy** takes one fetch and one compare, and the content address is of `report.md` itself:

```sh
curl -sS -L "https://bafkreifpely6eu24inivt6gu3id3a2i2v6fqzcmnzxiuqf2f255wl63r7a.ipfs.community.bgipfs.com/" | cmp - report.md && echo identical
# or, without the gateway: CIDv1, raw codec, sha2-256 of report.md == bafkreifpely6eu24inivt6gu3id3a2i2v6fqzcmnzxiuqf2f255wl63r7a
```

**No disposition is recorded here; none of it is the auditor's to make.** The index for this
filing is [`INDEX.md`](../../INDEX.md). The rules for filing an external review are in
[`audits/README.md`](../../../../README.md) § External commissioned reviews. Every finding's
disposition is in [`SECURITY.md`](../../../../../SECURITY.md) § Commissioned external review.
