# Going public · go/no-go

`docs/ROADMAP.md` § Going public, step 2. Readings taken 2026-12-05 against what GitHub holds for
`dnznlabs/state-collection` at `main` `67a92fa`.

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
2. **The names of every private repository in the org** (49 names, from `gh repo list`):
   - **Control first:** the same search over the local-only build-out history finds two of the
     names. So the search can find them; GitHub's refs just don't hold them.
   - Over every commit on those refs, diff and message: the only org-qualified names are this
     repository's own and `dnznlabs/gw44`, which is public.
   - The bare-name hits are ordinary words (`runner`, `drop`, `attest` as a tool name). `../shared` is
     the unqualified sibling path ORG.md allows in tracked files.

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

`docs/ROADMAP.md` § Going public steps 3 to 5: flip the visibility, switch on private vulnerability
reporting, and read back the reporting flag, the Security tab and the `main` ruleset.

## Decision

From the Product Owner:
