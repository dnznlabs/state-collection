#!/usr/bin/env bash
#
# Is the source at HEAD still the source that was reviewed? Reads the newest
# audits/*/SCOPE.sha256 (written by scripts/audit-blind.sh) and fails unless the commit it names is
# an ancestor of HEAD and every file it lists, and every file audits/SCOPE names, is byte for byte
# what was reviewed.
#
# Two things are read from different places, deliberately. The records — audits/*/SCOPE.sha256 —
# are read from the working tree, because a review filed moments ago should count before it is
# committed. The source, and audits/SCOPE, are read at HEAD with `git show`, because what another
# reviewer can fetch is what was committed; so an uncommitted edit to a scoped file, or to the
# scope, is not a failure here.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

fail() {
  printf 'audit-check: %s\n' "$*" >&2
  printf 'audit-check: two ways out: (1) another review of the source as it is now; or (2) if only\n' >&2
  printf '  comments or metadata moved, a recorded comparison showing the runtime bytecode is equal with\n' >&2
  printf '  the metadata tail stripped, filed as a new audits/<date>/ with its own SCOPE.sha256\n' >&2
  printf '  (scripts/audit-blind.sh hashes) and an AUDIT.md that says it is a comparison, not a review.\n' >&2
  exit 1
}

# Newest by the record's own `# recorded` line, never by directory name: AUDIT_DATE can be anything.
# The line is validated before it is compared, because the comparison is a string comparison: any
# word sorts above a timestamp, so `# recorded tomorrow` would win every time and be believed.
RECORD=""; NEWEST=""
for f in audits/*/SCOPE.sha256; do
  [ -f "$f" ] || continue
  when="$(sed -n 's/^# recorded //p' "$f" | head -1)"
  [ -n "$when" ] || fail "$f has no '# recorded' line"
  [[ "$when" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$ ]] \
    || fail "$f has a '# recorded' line that is no UTC timestamp (%Y-%m-%dT%H:%M:%SZ): $when"
  if [[ "$when" > "$NEWEST" ]]; then NEWEST="$when"; RECORD="$f"; fi
done
if [ -z "$RECORD" ]; then
  echo "audit-check: no audits/*/SCOPE.sha256 in this tree — nothing has been reviewed, 0 files checked"
  exit 0
fi

SHA="$(sed -n 's/^# reviewed commit //p' "$RECORD" | head -1)"
[ -n "$SHA" ] || fail "$RECORD has no '# reviewed commit' line"
git cat-file -e "${SHA}^{commit}" 2>/dev/null \
  || fail "reviewed commit ${SHA:0:12} ($RECORD) is not in this clone — fetch its tag, or the history is shallow"
git merge-base --is-ancestor "$SHA" HEAD \
  || fail "reviewed commit ${SHA:0:12} ($RECORD) is not an ancestor of HEAD — it was rebased away or never merged"

# Presence first, then the hash. Reading a path that is not at HEAD inside the pipeline instead
# makes `git show` fail, and under `pipefail` and `set -e` the whole script dies with git's own
# 128 and prints nothing, which is the one outcome a reviewer cannot act on.
n=0; bad=""; gone=""
while read -r want path; do
  n=$((n + 1))
  if git cat-file -e "HEAD:$path" 2>/dev/null; then
    have="$(git show "HEAD:$path" | sha256sum | cut -d' ' -f1)"
    [ "$have" = "$want" ] || bad="$bad $path"
  else
    gone="$gone $path"
  fi
done < <(grep -E '^[0-9a-f]{64}  ' "$RECORD")
[ "$n" -gt 0 ] || fail "$RECORD lists no file"
[ -z "$gone" ] || fail "reviewed at ${SHA:0:12} ($RECORD) and absent at HEAD:$gone"
[ -z "$bad" ] || fail "changed since the review at ${SHA:0:12} ($RECORD):$bad"

if git cat-file -e HEAD:audits/SCOPE 2>/dev/null; then
  new="$(LC_ALL=C comm -23 \
    <(git show HEAD:audits/SCOPE | grep -vE '^[[:space:]]*(#|$)' | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' | LC_ALL=C sort) \
    <(grep -E '^[0-9a-f]{64}  ' "$RECORD" | cut -c67- | LC_ALL=C sort))"
  [ -z "$new" ] || fail "in audits/SCOPE and never reviewed ($RECORD): $(echo $new)"
fi
echo "audit-check: $n scoped file(s) at HEAD match the review of ${SHA:0:12} ($RECORD)"
