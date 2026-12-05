# Transcripts

The runner writes each reviewer's full transcript to `transcripts/`. They are kept off this record
for two reasons. Leg 2's (`leg-2-claude.jsonl`, 2.5 MB) is over the repository's 500 KB file limit.
Both carry the absolute paths of the machine that ran them.

Neither is needed to read the record. Each leg's findings are its own `full-report.md` under
`pashov/solidity-auditor/`, and `AUDIT.md` is reconciled from those. Both transcripts passed a scan
for secrets and for the maintainer's private term list before this record was filed. Both are kept
outside the repository.
