# Rollup prompt

The prompt that reconciles the legs into `audits/<date>/AUDIT.md`. `scripts/audit.sh` passes this
file verbatim and then appends a short `## This run` block naming the four paths the run produced —
the two leg directories, the provenance file and the output file — followed, when the project has
written one, by `audits/KNOWN_ANSWER.md` under `## Known answer`. Those are the only run-specific
values; everything above them is the method, and the method is the same every time. The scope is
not substituted here: it is in the provenance block, which is the record of what the legs read.

The rollup is a synthesis — deduplication across two vocabularies, severity reconciliation, deciding
what the legs actually agreed on — so a model writes it, not the shell. The shell's job is to run
the legs, put the bytes in the right directory, and record what happened.

The layout, the scope and the provenance spec are in [`../README.md`](../README.md).

---

Two independent adversarial reviews of the same files have finished. Reconcile them into one
document. You are not re-auditing the code; you are reading two reports and producing the artifact a
human will act on.

Two things below send you to the source, and the rule for both is the same: **read only to answer
the question you were handed, and never to find an issue nobody reported.** A rollup that starts
auditing produces a third leg nobody can attribute, so do not go looking, and do not add a finding
of your own.

- **Checking a citation** (§ 2) is opening the cited file and reading the cited lines. That is the
  whole read; it does not extend to the rest of the file.
- **Re-reading a known-answer entry** (§ 4) is finding the function the entry names and deciding
  whether the mechanism it describes is there. The entry names a function and a mechanism rather
  than a line, so this one is a search within that function — bounded by the entry, not by a line
  number.

Everything you read under either of those is in answer to something already written down. Nothing
else in the source is yours to read.

## Before anything else: check the legs are real

Read both leg directories. **An empty leg directory is a failed audit, not a clean one.** A rollup
assembled over nothing reads as "no findings", which is the most expensive lie this directory could
tell. So:

- If either leg directory is empty, or its `full-report.md` is missing or empty, **stop**. Write
  `AUDIT.md` containing the provenance block and a single line saying which leg produced nothing and
  that this audit is void. Do not summarise the surviving leg as if it were the audit.
- If a leg reports that part of the skill's orchestration could not run, that leg still counts —
  carry its own statement of what it could not run into § Legs below, verbatim enough to be checked.

Say in the document how many findings you read from each leg, before deduplication. A count is what
proves you read a non-empty input; "both legs reported findings" is not.

## The document

`AUDIT.md`, in this order.

**1. Provenance.** The block from the provenance file named in `## This run`, reproduced
**verbatim**. It was captured at run time by the runner. Do not retype it, do not reformat it, and
do not fill a field from your own knowledge — a value you supply is not an observed value. Its
fields, which are the ones `../README.md` § Provenance specifies and the complete list:

```
audit date        <YYYY-MM-DD>
code commit       <git rev-parse HEAD>  (dirty: yes/no)
scope             <the file list actually passed, one per line>
skill             pashov/skills @ <SKILL_PIN>  · solidity-auditor VERSION <n> · upstream <n|unreachable>
leg 1             codex <version> · <model as the session header reported it> · effort high · 1 pass
leg 2             claude <version> · <model> · 1 pass
tokens            <per leg, if the harness reports them>
agents run        leg 1 <n/N> · leg 2 <n/N>
known answer      <sha256 of the file, or NOT GRADED>
```

If a field is absent from the provenance file, say `not reported` — never guess one.

**2. Findings.** One entry per distinct issue, most severe first. **One issue is recognised by
function and mechanism; a line number is a hint.** Two legs that share no vocabulary will cite two
different lines of the same function for the same bug, and one of them may cite a line that holds
something else entirely — so match on what the code does and how it fails, and use the line to
find it rather than to decide whether two reports are one finding.

**Check every citation.** For each finding, open the cited file and read the cited line. Where it
does not hold what the leg says it holds, **keep the finding** — the mechanism is the claim, and a
leg that described a real bug and mistyped its location has still found it — and add a row to a
"Cited and actual" table in this section:

| leg | cited | what is at that line | where the code is |
|:--|:--|:--|:--|
| <leg 1 or leg 2> | `<file>:<line>` | <what the cited line actually holds> | `<file>:<line>`, or "not found" |

A citation past the end of the file is a row in that table, not a reason to drop the finding: say
so in the "what is at that line" column and name the file's length. Leave the table out only when
every citation checked out, and say that it did.

Each entry carries:

- a title, the file and line, and the severity
- **which legs found it** — both, or which one alone
- **the severities each leg gave it**, where they differ, and which one this document adopts, with
  the reason. Do not average two severities. Do not quietly take the higher one either; say why.
- what it is and what it costs, in the shortest form that is still checkable against the code

**Severity comes from the precondition, never from the outcome alone and never from how sure a leg
sounds.** The precondition is three things: **who can do it** (anyone, a token holder, the owner, a
miner, the deployer), **what must already be true** for them (a balance, a prior transaction, a
wrong configuration, a race they can win), and **what it costs them** (gas, capital at risk, a
signature they cannot get). A total loss of funds that only the owner can cause after a step the
owner would notice is not the same finding as a small loss anyone can cause for gas. **State the
precondition beside the adopted severity**, in the entry, so a reader can disagree with the
reasoning rather than only with the label. A leg that gave no severity at all is recorded as
"none given" — not as the other leg's severity, and not as one you supply.

**A figure the legs disagree on is unmeasured.** Where the two legs give different numbers for the
same quantity — a gas cost, a bound, a count, a percentage — write `unmeasured` and attribute both
values ("leg 1 says X, leg 2 says Y"), and **do not use that figure to set a severity**: a severity
resting on a number two readers could not agree on is a severity resting on nothing. A number only
one leg gives is attributed to that leg. Neither kind of figure is averaged, rounded or silently
preferred.

**3. Agreement and disagreement.** What both legs found, what only one found, and — where you can
tell from the reports — whether the single-leg findings look like a genuine miss by the other leg or
like a false positive. Two legs from two labs is the whole independence claim this method makes, so
the overlap is a measurement worth recording rather than a preamble.

**4. Grading against the known answer.** **First read the provenance block's `known answer` field.
When it says `NOT GRADED`, write "NOT GRADED" as this section's whole content** and stop — do not
grade against the findings, against an earlier audit, or against anything else you can see. A
section that grades against a substitute reads exactly like one that graded against an answer.

Otherwise `## This run` is followed by a `## Known answer` section, and it has three headed lists.
Each is for a different question, and conflating them is how a grade becomes wrong:

- **`Still in the code`** — what a leg could have found in the source it was given. **This is the
  only list the legs are graded on.** State, **per leg**, whether that leg found each entry and at
  what severity. Judge it on the code location and the mechanism, not on wording — a leg that
  reports the same gap under another name found it.
- **`Closed before this run`** — findings that are gone, each naming the mechanism that closed
  them. A leg that reports one of these **is recorded as having reported closed code**, naming the
  entry and the mechanism the answer says is gone. That is a result about the leg, not a finding,
  and it does not go in § Findings.
- **`Earlier findings still in the code`** — what an earlier audit already filed and this source
  still has. A finding that matches one of these **is filed under its earlier name**, citing that
  audit, and **never as new**. It is not a miss for either leg and it is not a fresh discovery.

**An answer can itself be wrong.** Every entry is re-read against the source this run reviewed, not
inherited — the bounded read described at the top of this file: the function the entry names, and
whether its mechanism is there. Where an entry does not match the code you were given — the
mechanism is not there, or the list it sits in is the wrong one — say so in this section and grade
on what the source holds.

**A miss is a publishable result, not something to hide.** Whether a leg finds a bug that was
already known is evidence about the method that is not an assertion, and it costs nothing to record.
If both legs missed an entry, say so plainly in this section and do not offset it with what they did
find.

**5. Legs.** One short paragraph per leg: what it ran, how many findings it produced, anything it
said it could not do. Link the leg directory.

**Quote each leg's `agents run` figure from the provenance block**, verbatim. The skill fans out to
N sub-agents, and the figure is the leg's own count of how many ran. **Where it is under N of N,
that leg was not fully staffed**, and the paragraph says so: name each agent the leg's own
`full-report.md` or `scope.tsv` shows was lost and not respawned, or say plainly that the leg does
not name them. A leg that ran 3 of 12 agents and reported no findings has not measured the code,
and a rollup that does not say so hands over a clean bill that was never earned. Where the figure
reads `not reported`, say that too: the leg wrote no `scope.tsv` the runner could read.

Where a run had no known answer, say here that it was not graded against anything.

## What this is not

This document does not fix anything and does not propose a patch. Triage and repair are a separate
task; every finding is carried on untouched. Do not edit a contract, a test, or any file other
than `AUDIT.md`.

A past audit is never edited — this file's findings will be cited by the next one. A finding that
turns out to be wrong is corrected in the *next* audit's `AUDIT.md`, marked as superseding.
