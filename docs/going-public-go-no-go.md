# Going public · go/no-go

`docs/ROADMAP.md` § Going public, step 2. Readings taken 2026-12-05 against what GitHub holds for
`dnznlabs/state-collection` at `main` `67a92fa`.

**These readings are re-taken immediately before the flip, and the flip is the next action in that
session.** Refs appear whenever a branch is pushed or a pull request opens, so what goes public is the
state at the flip, not at this reading: between writing this and its review, GitHub went from 40
refs and 49 commits to 43 and 51.

**What goes public is more than `main`'s tree.** Every branch, tag and pull-request head on GitHub,
and every issue, PR body, comment and review, becomes readable. So each check below covers all of
them, not just the tree the roadmap names.

## Refs

- 40 refs on GitHub (`git ls-remote`): 20 branches including `main`, 19 `refs/pull/*/head` refs,
  and the tag `audit-2026-12-05`. Together they hold **49 commits with one root**, `9238a84`.
- The build-out history before the clean cut is not among them. It exists only in a local clone and
  a separate private archive, and none of its commits is reachable from a GitHub ref here.

## Nothing private in the tree or history, measured two ways

1. **The private term profile** (`BETTERLEAKS_CONFIG` set to the profile kept outside the repo;
   betterleaks at the hook's pin, which extends the default secret rules):
   - **Control first:** a copy of the profile's own term file, scanned with the profile, fired
     `disallowed-identity-terms` 4 times. The copy was deleted after.
   - Every commit on those refs, in git mode: **0 findings**.
   - `main`'s tree exported with `git archive` (167 tracked files, ~1.8 MB): **0 findings**.
2. **The names of every private repository in the org** (19 names, from
   `gh repo list dnznlabs --visibility private`, scoped to the org):
   - **Control first:** the same search over the local-only build-out history finds two of the
     names. So the search can find them; GitHub's refs just don't hold them.
   - Over every commit on those refs, diff and message: the only org-qualified names are this
     repository's own and `dnznlabs/gw44`, which is public.
   - The bare-name hits are ordinary words (`runner`, `drop`, `attest` as a tool name). `../shared`
     and the files that reach for it (`CLAUDE.md`, `Makefile`, `.envrc`, `AGENTS.md`,
     `scripts/post-commit.sh`) already appear in the same form in `rake` and `gw44`, which are
     public, so publishing them here discloses nothing new.

## Commit identity

The content scans read diffs and messages, not the author and committer fields, so those are
checked separately. Of the 51 commits on GitHub's refs, 49 are authored by the project's role
address. Two are authored by the Product Owner's personal address, both web merges:

- `baa0535`, the merge of #13, on `main`. It is the commit the Sepolia page's footer names, and
  `deployments/11155111.md` cites it.
- `refs/pull/27/merge`, GitHub's own test merge for #27. GitHub regenerates it, and it is not on
  `main`.

**Accepted, 2026-12-05.** Rewriting history to remove the address would change every hash after it,
including the commit the Sepolia page on chain names. Nothing on chain can follow the rewrite, so
it would break the record to remove an address that already appears in public repositories' history.
The cause is the GitHub account's commit email for web operations. **The order is: set the account's
commit email to noreply, then merge #27, then re-run the scans, then flip.** Setting it after merging
would leave #27's own merge commit carrying the old address.

## Issue and pull-request text

- **Scanned:** every issue and PR body, comment, review and review comment. That's about 115 kB in
  all. The private term profile found **0**.
- **Private repository names:** seven items named one, mostly in review notes. I edited all seven to
  remove them. A re-scan of bodies, titles, comments, reviews and review comments now finds **0**.
- **Accepted:** GitHub keeps edit history, so the earlier revisions of those seven items still show
  the names to anyone who opens them. They are repository names only, nothing inside those repos.
  Decided 2026-12-05 not to delete the revisions.
- The "Generated with Claude Code" footer is removed from all 12 issue and PR bodies that carried it.

## Then

`docs/ROADMAP.md` § Going public steps 3 to 6: limit pull requests to collaborators and read it back,
flip the visibility, switch on private vulnerability reporting, then read back the interaction limit,
the reporting flag, the Security tab and the `main` ruleset.

## Decision

Go, 2026-12-06, from the Product Owner: "you have my word".

## Done, 2026-12-06

Re-run immediately before the flip, against a fresh mirror of GitHub: 45 refs, 55 commits, one root
`9238a84`. The private term profile found 0 in every commit, in `main`'s tree (168 files) and in all
126 kB of issue and pull-request text, after its control fired 4 times. No private repository name
appeared in qualified form, and no footer remained. The personal address is on `baa0535` and on
`refs/pull/29/merge`, GitHub's test merge for #29, which is the same kind of ref as #27's.

Then, in that order and read back:

- `pull_request_creation_policy`: `collaborators_only`, set before the flip.
- Visibility `public`. An unauthenticated request for the repository answers 200.
- Private vulnerability reporting: `enabled` is `true`.
- Interaction limit: `collaborators_only`, inherited from the organisation (`"origin": "organization"`),
  **expiring 2027-05-27**.
- Ruleset `main`: `active`.

The Security tab's **Report a vulnerability**, seen from an account that is not a member, is left
for the Product Owner to check.
