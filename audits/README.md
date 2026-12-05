# Audits

How this project audits its contracts. The method lives here, in prose, deliberately — it uses skills
underneath, but a reader must be able to see what was run and why without opening one.

Nothing here is a skill, and nothing here should become one until it has run twice. What is
specific to this project — the scope, the reasons for every exclusion, a known answer — lives in
`SCOPE`, `KNOWN_ANSWER.md` and the project's `AGENTS.md`, never in this file or the prompts.

## What an audit here is, and is not

An audit is **several independent adversarial reviews of the same code, captured separately, then
reconciled into one document**. Independence is the point: two harnesses, two labs, two sets of blind
spots. A single review that agrees with itself tells you nothing.

It is **not** a guarantee, and it does not replace the tests. Where a property can be asserted, a test
beats a finding — a finding gets fixed once, a test refuses to let it come back.

### What "reproducible" means here

**The inputs are recorded; the output is not deterministic.** Re-running an audit does not reproduce
it — these are language models, and two runs of the same prompt over the same code return different
prose and sometimes different findings. Saying otherwise would be the most expensive lie in this
directory.

What is reproducible is the *setup*: anyone can re-run the same models over the same commit with the
same scope and the same skill version, because every audit records all four. A later disagreement is
then about findings, not about what was run.

## Layout

```
audits/
  README.md                          this file — the method
  SCOPE                              the files audited, one per line — this project's own
  SCOPE.frontend                     the front-end pass's own list — § The front-end pass
  KNOWN_ANSWER.md                    optional — findings known before the audit, to grade the legs;
                                     one answer file per scope file, never shared between scopes
  SKILL_PIN                          the audit skill source, pinned to a commit
  prompts/
    leg.md                           the prompt each independent review receives
    rollup.md                        the prompt that reconciles the legs
    frontend-leg.md                  the prompt each front-end review receives
  <YYYY-MM-DD>/
    AUDIT.md                         the rollup — findings, severities, provenance
    BLIND.md                         what the legs read — written by a blind run, § Running blind
    SCOPE.sha256                     the reviewed-source record — § The reviewed source
    pashov/
      solidity-auditor/
        gpt-5.6-sol/                 leg 1 — full-report.md, run-1.md, scope.tsv
        opus/                        leg 2 — same shape
    frontend/                        the front-end pass, run by hand — AUDIT.md and one directory
                                     per leg, § The front-end pass
    transcripts/
      leg-1-codex.log                everything leg 1 printed, tool calls included
      leg-2-claude.jsonl             leg 2's stream-json, tool calls included
  external/
    <YYYY-MM-DD>/
      INDEX.md                       an index of that day's commissioned reviews — not a rollup
      <vendor>/
        <job>/
          report.md                  the delivered report, untouched
          README.md                  the callout: where it came from, what it covered, how to
                                     check the copy — § External commissioned reviews
```

`BLIND.md` and `SCOPE.sha256` are written by a blind run and are the normal case; a run with
`BLIND=0` produces neither, and its record says so by their absence.

The transcripts are the only evidence of what a leg read, so they are committed with the findings.
They land last, after the rollup, and never while a leg or the rollup could read them.

One directory per audit date. **Audits are append-only: a past audit is never edited**, because the
rollup of a later audit cites it. A finding that turns out to be wrong is corrected in the *next*
audit's `AUDIT.md`, marked as superseding, the same way decisions are.

`make audit` enforces that rather than trusting it: preflight refuses to start if `audits/<date>/`
already exists. A second run on the same date would otherwise merge into the first — the harvest
copies over a populated leg directory, so files only the earlier run wrote survive into the new
audit, and the rollup overwrites `AUDIT.md`. To re-run on a date that already has an audit, move the
existing directory aside, or pass `AUDIT_DATE`.

`<review-vendor>/<review-name>/<model>/` is the shape for every review, not just this one. A future
`slither/` or `pashov/x-ray/` slots in beside it without moving anything.

## Prerequisites

| | required | checked by |
|:--|:--|:--|
| `claude` | 2.1.268 or later | `claude --version` |
| `codex` | 0.158.0 or later, authenticated | `codex --version`, `codex login status` |
| audit skill | the commit in `SKILL_PIN` | `git -C ~/.cache/forge-audit/pashov-skills@<commit> rev-parse HEAD` |
| `bwrap` | bubblewrap, Linux, for a blind run; `SANDBOX=0` runs without it (§ The sandbox) | `scripts/audit-sandbox.sh --probe` |
| `forge` | on the PATH the run starts with — **run it as `devbox run -- make audit`** | the same probe |

Where both CLIs are subscription-authenticated, an audit costs rate limits and wall
clock, not money. Neither credential is pinned by the repo — `~/.codex` and `~/.claude` are the
user's. That is why the provenance block records the **observed** versions rather than asserting the
required ones.

The skill is cloned at the pinned commit rather than vendored: it is someone else's prose,
MIT-licensed, and 40-odd files of it in a repo that may go public is a footprint with no upside.
Pinning gets the reproducibility; vendoring only adds bulk. The clone lives in a machine cache,
`${XDG_CACHE_HOME:-~/.cache}/forge-audit/<owner>-<repo>@<commit>/` (`FORGE_AUDIT_CACHE` overrides the
root), one directory per pin and never inside a project.

### How each CLI finds the skill

**A symlink from the user skills directory to the pinned checkout. Measured 2026-09-28, on both
harnesses, before anything was built on top of it:**

```
~/.claude/skills/solidity-auditor -> ~/.cache/forge-audit/pashov-skills@<commit>/solidity-auditor
~/.codex/skills/solidity-auditor  -> ~/.cache/forge-audit/pashov-skills@<commit>/solidity-auditor
```

Each CLI, invoked non-interactively with no tools, was asked whether the skill was available and to
quote its description. Both answered `SKILL_PRESENT=yes` followed by the description's opening words
from the pinned `SKILL.md`, which is a stronger answer than "yes" — a name alone could be a guess,
the description could only have been read. Neither CLI has a flag for this and neither has a skills
subcommand; `$CODEX_HOME/skills/<name>` is the documented install path for Codex, and
`~/.claude/skills/<name>` the equivalent for Claude. `scripts/audit.sh` re-points both links on every
run, so a fresh clone needs no setup step.

Two consequences worth knowing before they bite:

- **The link follows the last run's pin.** It used to point into the project that ran last, so
  deleting that tree — a worktree, a blinded copy — broke the skill for every agent on the machine
  (2026-10-30). It now points into the cache, which no project owns. A project on a different pin
  still re-points it, always at a checkout that exists. The runner asserts the link resolves to a
  `SKILL.md` rather than assuming it does.
- **`~/.claude` and `~/.codex` belong to the OS user**, and on a machine with other agents they are
  shared. The runner adds one entry to each directory and never replaces either, and it refuses
  outright if `solidity-auditor` is already there as something other than a symlink.

## Scope

**The scope is `audits/SCOPE`: one repo-relative path per line, `#` comments and blank lines
ignored.** The runner reads it, names it to each leg, and records it in the provenance block as the
file list actually passed. It refuses to start without one, or with one that names a missing file.

**Scope is named file by file, never left to the skill's own file discovery.** Two reasons, both
measured on 2026-09-28:

**The skill's exclude pattern silently drops `src/lib/`.** It carries `-not -path '*/lib/*'`, aimed at
Foundry's dependency directory, and `src/lib/` matches it too. Running the skill's own `find` verbatim
returns **zero** files under `src/lib/`, so a library of packing or math code is invisible to a default
scan. The skill documents the escape: a file named explicitly is always scanned, wherever it lives,
and the exclude pattern does not apply to it.

**A file with a differential test does not need this kind of review.** Code that is pure
transformation — no auth, no value, no external calls — and is checked byte for byte against an
independent implementation in CI has a stronger guarantee than an adversarial read would give it, and
can be most of a default scan's lines. Leaving it out spends the legs on what holds authority and
value.

So the scope is everything with authority, value, packing or deploy arguments — deploy scripts
included, because they set constructor arguments, hand over ownership and seed state.

**Every exclusion is written down with its reason**, in a comment block in `audits/SCOPE` or in the
project's `AGENTS.md`, so the next reader does not have to re-derive it. "Covered by a parity test",
"declarations only", "not shipped" and "dependencies we did not write" are reasons; "not important" is
not.

## Running it

```
make audit
```

**`make audit` is blind by default**: the legs run in a tree built from committed bytes that holds
the scoped files and nothing that describes them (§ Running blind). Two variables control that:

- **`SHA=`** names the source to review and **defaults to `HEAD`**. It is a commit, not a branch
  tip to be resolved later — the record names what was read.
- **`BLIND=0`** runs the legs in this checkout, where they can read it: the task file, the previous
  `AUDIT.md`, the tests, the known answer. **The record then has no `BLIND.md`**, which is how a
  reader tells the two apart, and the run is worth less for exactly that reason. It is the escape
  hatch, not the setting.

**`audits/SCOPE` must be committed before `make audit`**, and so must `audits/SKILL_PIN`,
`audits/prompts/`, `scripts/audit.sh` and `scripts/audit-sandbox.sh`. A blind tree is built with `git show`, so an uncommitted
scope is a scope the tree cannot be built from; the run refuses rather than reviewing a stale one.

One pass per leg. The shell passes no pass-count flag: **`prompts/leg.md` requires the leg to pass
`--loop 1` to the skill**, and it is not optional — the skill's pass-count question otherwise stops
and waits for a human, and `make audit` has no human in it. The model question self-skips on a
runtime without `AskUserQuestion`; the pass question does not. Because it is an instruction to a
model rather than a flag in the runner, it is a thing to check in a leg's transcript rather than a
thing the runner guarantees.

Overridable, so a model choice is never relitigated in prose:

```
make audit CLAUDE_MODEL=opus CODEX_MODEL=gpt-5.6-sol
```

`opus` is an alias for the latest Opus rather than a pinned version string — the provenance block
records what it resolved to. The Codex leg runs at `model_reasoning_effort=high`; that is a `-c`
override, not a flag, and it is confirmed accepted rather than merely ignored.

`AUDIT_DATE` overrides the output directory the same way, and defaults to today. It is the escape
hatch for the append-only refusal above, not a routine setting: the date in the directory name is
the date the audit ran.

Order: **Codex leg, then Claude leg, then the rollup under `CLAUDE_MODEL`.** The rollup is a synthesis
— dedup across legs, severity reconciliation, deciding what agrees — so a model writes it, not the
shell. The shell's job is to run the legs, put the bytes in the right directory, and record what
happened.

**Leg 2 never sees leg 1.** Each leg's harvest is staged in the runner's scratch, outside the tree,
and both move into `audits/<date>/` only after leg 2 has finished. On 2026-10-30 leg 1 was harvested
into the tree before leg 2 ran there, and leg 2 grepped it; the rollup had to discount one cross-leg
agreement. The scratch is `mktemp -d` under `TMPDIR`, and the runner refuses a `TMPDIR` inside the
repo: the scratch holds the staged legs, both transcripts and the known answer.

`make audit` is complete when `audits/<date>/AUDIT.md` exists and every leg directory under it is
non-empty. **An empty leg directory is a failed audit, not a clean one** — a rollup assembled over
nothing would otherwise read as "no findings".

## Provenance

Every `AUDIT.md` opens with a block recording what ran. Observed values, captured at run time, never
copied from this file:

```
audit date        2026-09-28
code commit       <git rev-parse HEAD>  (dirty: yes/no)
scope             <the file list actually passed, one per line>
skill             pashov/skills @ <SKILL_PIN>  · solidity-auditor VERSION <n> · upstream <n|unreachable>
leg 1             codex <version> · <model as the session header reported it> · effort high · 1 pass
leg 2             claude <version> · <model> · 1 pass
tokens            <per leg, if the harness reports them>
agents run        leg 1 <n/N> · leg 2 <n/N>
known answer      <sha256 of the file, or NOT GRADED>
sandbox           <bubblewrap version, or none — the legs could read the whole machine>
```

`upstream` is the VERSION on the skill repo's default branch, read by the runner, which has network
the legs do not. The legs are told to skip the skill's own upstream check.

`agents run` is the skill's own `pass_<n>_agents` row from the `scope.tsv` that leg wrote, not a
count the runner takes: **a leg under N of N was not fully staffed**, and the rollup says which
agents it lost. A leg that wrote no `scope.tsv` reads `not reported`, which is not the same as zero.

`known answer` is the sha256 of the answer file the rollup was given, resolved before this block is
written so a run records whether it was graded at all. **`NOT GRADED` means no answer existed for
this scope** — not that the legs scored nothing — and the rollup's grading section then says only
that (§ The known answer).

`code commit` carries a dirty flag because an audit of an uncommitted tree cannot be re-run by anyone
else, and that fact belongs in the artifact rather than in someone's memory.

## Re-running one leg after a fix

A triage that changes a contract has audited bytecode that no longer ships, so the leg is re-run
against the final source. That is **not** an audit and it does not become one: one leg, over the
files that changed, with its own prompt recorded beside it.

```
audits/<YYYY-MM-DD>/
  AUDIT.md                 what this run was, and what it found — labelled a re-check, not a rollup
  leg-recheck-prompt.md    the prompt, verbatim, because it differs from prompts/leg.md
  pashov/solidity-auditor/<model>/
```

First done 2026-09-30, in the project this method came from; `scripts/audit.sh` does not do it,
and it should not be generalised into the runner until it has run twice. Four things it
has to get right, each learned from the run that established the shape:

- **Which leg.** The one from the *other lab than the engineer who wrote the change*. Independence is
  the only thing the two-leg method claims, and a re-check by the same family that authored the fix
  spends the cost without buying the claim.
- **A narrower prompt, recorded.** `prompts/leg.md` names the whole scope and describes a two-leg audit;
  using it for a one-file re-check would state three things that are not true of the run. Copy it,
  narrow it, and commit the copy — a prompt that is not on disk cannot be re-run.
- **Do not name the finding.** The leg is told a change was made and not what it closed. A leg told
  where to look measures nothing.
- **Check the tree after the run.** The leg runs with write access and is told not to fix anything;
  `git status --porcelain` is what turns that instruction into a fact.

- **Run it outside the repo** — `make audit-tree` builds and checks exactly that tree and runs
  nothing, so a hand-driven leg can be pointed at it (§ Running blind). This is the one that cost a
  whole run to learn. A leg started inside
  the checkout reads the checkout: on 2026-09-30 the first attempt grepped the task file 62 times, the
  previous `AUDIT.md` 60 times, and — because the engineer was writing the triage into the same tree
  while the leg was running — the triage itself. It then reported no findings, which is the result a
  leg that had simply agreed with a document it read would also report. **A prompt cannot make a leg
  blind to the filesystem it is pointed at.**

  The re-check that established this built the tree by hand. `make audit-tree` is the same thing,
  checked: the scoped files and the method files, `git init`-ed because `codex exec` refuses a
  non-repo, with every scoped file's `sha256` recorded on both sides so the provenance survives the
  different commit. That re-check's `AUDIT.md` carries both runs — the unblinded one is kept,
  labelled, because the contamination is itself the finding.

A re-check does **not** replace the next full audit, and its AUDIT.md says so in its first line. Two
legs from two labs over the whole scope is the method; this is a spot check on a diff.

## Running blind

**A prompt cannot make a leg blind to the filesystem it is pointed at.** A leg runs with write access
and no sandbox on reads, and asking it not to look is not a control: the first unblinded re-check
grepped the task file 62 times and the previous `AUDIT.md` 60 times, then reported no findings
(§ Re-running one leg after a fix). Blinding is done by filesystem instead — the legs are given a
tree that holds the scoped code and nothing that describes it — and `scripts/audit-blind.sh` builds
that tree, checks it, runs the audit in it and copies the result back. `make audit` does this by
default; `make audit-tree` builds and checks the tree and runs nothing.

**What the tree holds.** The scoped files and `foundry.toml` at the reviewed commit; `audits/SCOPE`,
`audits/SKILL_PIN`, both prompts and `scripts/audit.sh` at `HEAD`; a `.gitignore`; the dependencies
under `lib/`; and one commit of all of it, because `codex exec` refuses a directory that is not a
repository. Nothing else — no tests, no previous audit, no task file, no `README.md` of the
project's.

- **Every byte of the project in it comes from `git show`**, never from the working tree. An
  uncommitted edit is therefore not in the tree, which is also why the scope and the method files
  must be committed before a run.
- **`lib/` is copied from the checkout**, each dependency with its own `.git` left out, so the
  tree's single commit holds their bytes. It is copied rather than linked because a symlink to
  `lib/` is a way back: `<tree>/lib/..` is the project root, with the tests, the audits and the
  known answer in it.
- **A symbolic link anywhere in the tree is refused**, for that same reason and whoever made it.
  This is why `lib/` costs disk — the tree is as large as the dependencies are, and `BLIND_DIR=`
  puts it on another filesystem.

**What it refuses.** Twenty-two conditions, each named in the message that prints it. Before the tree is
built: the ref is not a commit in this repository; `audits/SCOPE` is not committed at `HEAD`; the
scope, the pin, the prompts or the runner differ from `HEAD`; the scope names no files; a scoped
file does not exist at the reviewed commit; `bwrap` is not installed or `scripts/audit-sandbox.sh` is
missing, unless `SANDBOX=0`; `BLIND_DIR` is inside the repository; **the tree already
exists — `make audit-tree` only**; the tree does not exist and `check` was asked for;
`audits/<date>/` already exists, because audits are append-only; the known answer's header was not
verified at this source. After the tree is built: a symbolic link; the known answer is inside the
tree; `out/` or `cache/` exists; a file that is neither scoped nor the runner's; the tree is not
clean; a scoped file does not hash to what the reviewed commit holds; the sandbox probe fails
(§ The sandbox). And after the legs have run,
against the record written before them: the known answer appeared during the run; a leg changed the
tree outside its own output directory; a scoped file changed; the tree's commit moved, so a leg
committed in it. Nothing is copied back when any of the last four fires.

**One case is not one of the twenty-two, and does not behave like them.** If `foundry.toml` is absent at
the reviewed commit, the build fails on git's own read of it: exit **128**, git's message
(`fatal: path 'foundry.toml' does not exist in '<sha>'`) and no `audit-blind:` line, leaving a
**partial tree** — the scoped files, a zero-byte `foundry.toml`, no commit and no `lib/`. Remove
that directory before re-running; it is not a built tree and the manifest check never reached it.

**Where the tree is.** `${XDG_CACHE_HOME:-~/.cache}/forge-audit/blind/<project>-<sha>`, and
`BLIND_DIR=` puts it elsewhere. It used to sit beside the checkout, which put every other repository
on the machine one `..` away from a leg.

### The sandbox

**A tree only blinds a leg that cannot walk out of it, and neither CLI's own sandbox stops reads.**
Codex's `workspace-write` limits where a leg writes, not what it reads; Claude under
`--dangerously-skip-permissions` limits neither. On 2026-12-04 a blind Codex leg read a private file
two directories above its tree, because a user-level instruction file in `~/.codex` told it to —
nothing in the project was involved, and the tree was exactly what it should have been.

So in a blind run every model — both legs and the rollup — is started by `scripts/audit-sandbox.sh`
inside a bubblewrap namespace holding:

- **read-write:** the tree, an empty home, and a private `/tmp`;
- **read-only:** `/usr`, `/etc`, `/nix`, the skill checkout, the CLIs themselves, and for the rollup
  the run's scratch (the provenance file);
- **nothing else.** Not the user's home, not the project, not the directory beside the tree, not the
  runner's `TMPDIR` where the other leg's output is staged.

The home holds each CLI's credentials and a link to the skill and nothing more, so no user-level
instruction file, hook, plugin, memory or session history reaches a leg. The environment is cleared
to `PATH`, `HOME`, `USER`, `TMPDIR`, the locale, `TERM` and `CODEX_HOME`; `PATH` keeps only the host
entries that resolve under `/usr` or `/nix`. Credentials are copied in, and copied back only when a
CLI refreshed them during the run. The network is shared, because the legs are API clients. Codex's
own sandbox still runs inside it.

**The probe runs before every blind run, `make audit-tree` included, and starts no model.** It enters
the namespace and asserts from inside that the tree, both CLIs, both logins, `forge` and DNS for both
APIs are there, that `BETTERLEAKS_CONFIG` is not set, and that the project, its parent, the tree's parent,
`~/.codex/AGENTS.md`, `~/.claude/settings.json` and `~/.claude/projects` are not visible. Any of that
untrue stops the run. It was proven to fail by binding the project in: two `FAIL` lines, exit 1.

**`SANDBOX=0` runs the legs without it**, where `bwrap` is not available (macOS). The tree is still
built and checked, the legs can read the rest of the machine, and `BLIND.md` and the provenance block
both say so.

**Remove the tree when the run is done.** Nothing removes it: `scripts/audit-blind.sh` leaves it on
disk after a successful run, deliberately, because it is the only copy of what the legs actually
read. **`make audit` reuses a tree that is already there** rather than refusing it — that refusal is
`make audit-tree`'s — so a second `make audit` at the same commit finds the first run's output still
inside and is refused by the manifest check:

```
audit-blind: <tree> holds files that are neither scoped nor the runner's: audits/<date>/AUDIT.md …
```

That is the right refusal for the wrong-looking reason, and it costs a reader ten minutes. The tree
is named in the run's own `tree` line and in `BLIND.md`; delete it once `audits/<date>/` is committed,
or pass `BLIND_DIR=` somewhere else.

**The known answer stays out of that tree.** The runner resolves it before the tree is checked and
reads it into the rollup prompt as text, so the rollup can grade legs that could not have read it.
The tree is checked for a file matching the name both before and after the run.

**What comes back with the run.** `audits/<date>/` is copied out of the tree, and two files are
added beside it:

- **`BLIND.md`** — what the legs read: the reviewed commit, the tree's own commit, every scoped
  file's `sha256` read from the reviewed commit and again from the files in the tree, and the tree's
  file list with `lib/` counted rather than listed.
- **`SCOPE.sha256`** — the reviewed-source record: the reviewed commit, when it was recorded, and
  the same hashes. `make audit-check` reads it afterwards (§ The reviewed source).

**The hashes, not the commit, tie the run to the source.** The tree's commit is not the project's
and never will be, so the two hash lists in `BLIND.md` are the join: they are read from two places
that should agree, and a reader can recompute both.

**Tag the reviewed commit.** The run ends by printing the command, and it is worth running:

```
git tag audit-<date> <the reviewed commit> && git push origin audit-<date>
```

A record names a commit, and a commit that nothing points at goes away — a rebase, a squashed merge
or a deleted branch leaves the reviewed source unreachable, and `make audit-check` then fails saying
it cannot find it rather than saying anything about the code. The tag is the only thing that keeps it
fetchable. Where `tag.gpgsign` is set, `git tag` wants a message: pass `-m`.

**An `audit-*` tag starts no job.** The audit workflow's push filter is `tags: ['*', '!audit-*']`,
which excludes them by name. The reason is ordering: the tagged commit is the reviewed source, and
the commit that files the review's own record comes *after* it — so at an `audit-*` tag the newest
record in the tree is the *previous* review's, and the frozen-source check would report the source
as changed wherever a scoped file moved between the two reviews. **The check runs on release tags**,
where that question is the right one to ask.

By GitHub's documented pattern rules `*` does not match `/`, so a tag with a slash in it —
`release/1.0` — is also outside this filter and starts no job. That follows from the rules as
documented and has not been tested here; a project that tags with slashes should check it before
relying on the job.

## The reviewed source

```
make audit-check
```

**Is the source at `HEAD` still the source that was reviewed?** It reads the newest
`audits/*/SCOPE.sha256` — newest by the record's own `# recorded` timestamp, validated as a UTC
timestamp before it is compared, never by directory name, because the date in a directory name can
be anything — and fails unless the commit that record names is an ancestor of `HEAD` and every file
it lists, plus every file `audits/SCOPE` names, is byte for byte what was reviewed.

Two things are read from different places, deliberately. **The records are read from the working
tree**, so a review filed moments ago counts before it is committed. **The source, and
`audits/SCOPE`, are read at `HEAD`** with `git show`, because what another reviewer can fetch is what
was committed — so an uncommitted edit to a scoped file is not a failure here. It judges `HEAD`, and
nothing else.

With no record in the tree it passes and says so, naming zero files checked: nothing has been
reviewed, which is a different statement from nothing having changed.

**When it fails, two ways out, and nothing else:**

1. **Another review of the source as it is now.** This is the honest one, and the default.
2. **A recorded comparison**, where only comments or metadata moved. The method: build both
   commits, strip the metadata tail from each contract's runtime bytecode, compare the remainder,
   and file the result as a **new dated directory** — its `SCOPE.sha256` from
   `scripts/audit-blind.sh hashes`, and an `AUDIT.md` whose opening line says it is a comparison and
   not a review. It then becomes the newest record and the check passes against it. A comparison
   that cannot show the bytecode equal is not this way out; it is the first one.

Neither way out is editing a past record. Audits are append-only, and a record that was edited to
make a check pass is a record of nothing.

**In CI** the check runs on a release-tag push and on request, and **not** on every pull request or
in `make check`: a project still in development changes `src/` between reviews on purpose, and a
gate that fails for the expected reason teaches people to ignore it. What is tagged is what was
reviewed, and that is the moment the question matters.

## The known answer

`audits/KNOWN_ANSWER.md` is **written by hand, before the run**, and it is the only evidence this
method produces about itself that is not an assertion. Everything else here is a claim that two
adversarial readings are worth having; whether a leg finds a bug somebody already found is a
measurement.

- **It is shown to the rollup alone.** The runner reads it and inlines it into the rollup prompt, so
  it never enters the tree the legs read; a blind run is checked for it before and after the legs
  (§ Running blind). A leg that could read the answer cannot be graded against it.
- **One file per scope file.** The Solidity scope and the front-end scope are different surfaces
  with different findings, and a finding one answer does not list is new only for the scope that
  answer covers. The front-end pass has its own (§ The front-end pass).
- **Its header is the reviewed-source record**, pasted from `scripts/audit-blind.sh hashes <sha>`
  minus the `# recorded` line. A run refuses to start while that header names anything but the
  source being reviewed, so **a stale answer stops the audit** instead of quietly grading one source
  against another source's findings. Re-verify the entries, then paste the new header; pasting the
  header alone is the one thing the refusal is there to prevent.
- **Three lists, and each answers a different question.** `Still in the code` is what a leg could
  have found, and the only list the legs are graded on. `Closed before this run` is what is gone,
  each entry naming the mechanism that closed it — a leg that reports one did not read the code it
  was given, and the rollup records that. `Earlier findings still in the code` is what an earlier
  audit already filed and this source still has, so the rollup files a match under its earlier name
  and never as new.
- **An answer can itself be wrong.** It was written by hand, from a reading that may have been
  mistaken, and the code moves under it. **Every entry is re-read against the source each run**, not
  inherited: an entry whose mechanism is not in the source any more belongs in another list, and one
  that was never right is corrected in the next answer rather than scored against a leg.

Without an answer file the provenance block records `NOT GRADED` and the rollup's grading section
says only that. A run with no answer is still an audit; it is just not a measurement of the method.

## The front-end pass

A project whose document is uploaded and served to strangers has a second surface, and it is not
Solidity. The front-end pass is the web-security sibling of the Solidity one: two independent
adversarial reviews of the shipped page and its build, reconciled with the same rollup prompt.

**When it runs: before the first upload, and again after any change to a file it covers.** An upload
is final — there is no patch, no redeploy of the same bytes and no cache to purge — so a review
after the fact is a review of something that cannot be changed.

**Its scope is `audits/SCOPE.frontend`**, separate from `audits/SCOPE` and in the same format. Two
rules decide what is in it, and both are in the file as comments:

- **Scope follows the imports of anything that writes into the shipped bundle.** The build script is
  in, and so is every module it imports: a value that reaches the page through the build is as
  interesting as one that reaches it through a chain read, and reviewing an injection point without
  its inputs leaves the injected value unread.
- **Every exclusion carries its reason**, as in `audits/SCOPE`. A file the build inlines verbatim,
  with no script and nothing substituted into it, is a reason; it also stops being one the moment
  the file gains either.

**It has its own answer file**, never the Solidity one (§ The known answer).

**Neither leg can launch a browser.** No headless runtime, no page to click: every finding is argued
from the source, and a claim that could only be confirmed by loading the page is derived from the
code or labelled unverified. That is also why `prompts/frontend-leg.md` requires each finding to name
the two things its fix must carry — **the node test** that would fail on the code as it is and pass
after the fix, and **the recorded browser steps** a person follows to see the effect and then to see
it gone.

**The runner does not run this pass, and these steps have not been run from this text.** The pass
has been run once by hand elsewhere; the sequence below is written from the method, not transcribed
from a run of it, and it stays prose until it has run twice — the same rule the single-leg re-check
is held to. **Three things a first run will have to settle**, each visible by reading the steps
against the rest of this file:

- **The tree of step 1 is not a repository**, and § Running blind records that `codex exec` refuses
  one. Either `git init` and commit it, as `scripts/audit-blind.sh` does, or use a harness that does
  not care.
- **`prompts/rollup.md` expects a block only the runner writes.** It reproduces a provenance block
  verbatim and reads a `## This run` section naming four paths. Running it by hand means composing
  both — and a provenance block composed by hand is exactly what that prompt forbids, so what a
  hand-run pass records about itself is an open question, not a solved one.
- **The prompt points at files the tree does not hold.** `prompts/frontend-leg.md` refers the leg to
  `audits/SCOPE.frontend` and to this file for its exclusions and its reasons, and a tree holding
  only the scoped files holds neither. The scope itself is substituted in, so the leg is not left
  without a file list; the references around it will dangle.

The steps, in order:

1. **Build a tree outside the repository** holding the scoped files, each read with
   `git show <sha>:<path>`, for the reason in § Running blind. Nothing else goes in it.
2. **Build each leg's prompt**, substituting the scope and that leg's output directory:

   ```
   SCOPE_TEXT="$(grep -vE '^[[:space:]]*(#|$)' audits/SCOPE.frontend)" OUTDIR=<an absolute directory outside the repo> \
     awk '$0 == "<!-- SCOPE -->" { print ENVIRON["SCOPE_TEXT"]; next } $0 == "<!-- OUTDIR -->" { print ENVIRON["OUTDIR"]; next } { print }' \
     audits/prompts/frontend-leg.md
   ```

   Those two values are the only substitutions, and a marker line left in the output means the
   prompt reached a model with a placeholder where its scope should be. Check for one.
3. **Run each harness in that tree, with its own output directory** outside the repository, so
   neither leg can read the other's report — the reason is in § Running it.
4. **Reconcile with `prompts/rollup.md`**, the same prompt the Solidity pass uses.
5. **File it under `audits/<date>/frontend/`**: the reconciled `AUDIT.md` and one directory per leg
   holding its `full-report.md`. Append-only, like every other audit directory.

## External commissioned reviews

A review bought from a third party is not a leg and does not go through `make audit`. It is filed
because an outside reading of the same code is evidence, and because the alternative is a link in a
chat log. The rules are few and all of them are about not overstating what arrived.

**Layout.** `audits/external/<date>/<vendor>/<job>/`, one directory per engagement. Not the dated
tree: `audits/<date>/` means a run of this project's own method with a rollup, and a vendor's report
is neither. **The day's `INDEX.md` is an index, not a rollup**, and it opens by saying so, because
there are no legs to reconcile.

**`report.md` is the delivered file, untouched, and the callout is its sibling `README.md`.** That
way the committed file carries the vendor's own content address, and checking the copy is one
compare against the hosted original with no extraction recipe for a reader to trust. The callout
carries, at minimum: the hosted report, the delivered file's content address, the engagement record,
the target addresses and the chain, when it was commissioned and when it was pulled, the vendor's
own severity counts as filed, who the vendor is, and the one command that checks the committed copy.
Run that command, against the file as committed, before committing it.

**A vendor's report is not a disposition.** Nothing under `audits/external/` accepts, rejects or
fixes anything; dispositions live in the project's `SECURITY.md`, with the citation that settles
each one. An external auditor reads deployed verified source and has neither the tests nor the
decision log, so a finding may already be answered — say so with the citation, and **never read the
auditor's silence as agreement**.

## Adding a review

A new review type is a new directory under `audits/<date>/` and a new leg in the runner. It does not
need a new document. It needs: a name, what it reads, what it writes, and a line in the next
`AUDIT.md` rollup. If it cannot state those four, it is not ready to be a leg.

## Known limits

- **Two legs from two labs is the whole independence claim.** Both are language models trained on
  overlapping public Solidity; correlated blind spots are likely and unmeasured. The mitigation is
  method diversity — property tests, a static analyser, a human reading the diff — not more models.
- **The sandbox is Linux only.** `SANDBOX=0` on another system leaves a leg able to read outside its
  tree, the other leg's staged output in `TMPDIR` included; the transcripts are what would show it.
- **`/etc` and `/nix` are visible inside the sandbox**, read-only, because the CLIs and their tools
  need them. Nothing project-specific should live in either.
- **A leg is only graded against a known answer**, and an ungraded run says nothing measurable
  about either leg — § The known answer for what to write, where it is kept and why it never reaches
  the tree.
- **A mutation campaign runs alone.** `make mutate` is a measurement of the test suite, and a
  campaign beside another build on the same box turns mutants into compilation failures. A
  non-compiling mutant leaves the denominator entirely, so a contended run reports a *higher* score
  over a much smaller population: the failure mode flatters the suite rather than failing loudly.
  Run it with nothing else on the box, and where that cannot be promised, check that every
  compilation failure in the log is a mutation-induced compiler error rather than an environmental
  one before quoting the figure.
- **The skill self-reports a version and warns when it is behind.** That warning fires against
  upstream `main`, not against `SKILL_PIN`, so it will eventually tell you to upgrade a deliberate pin.
  The provenance block's `upstream` field is where that shows. Upgrading is a decision, not a chore: bump `SKILL_PIN` in its own commit so an audit's findings can
  be attributed to a skill version.
