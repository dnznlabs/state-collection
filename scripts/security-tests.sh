#!/usr/bin/env bash
#
# Every test SECURITY.md names must exist. A test name there is evidence for a claim; a name that
# is no test in the suite is a claim with nothing under it. Names are read as `code` spans whose
# text begins like a forge test name — test, invariant or table followed by an upper-case letter or
# an underscore — optionally behind a Contract. or Contract:: prefix. So `testing`, `tests/` and
# `table` are prose and are not read as names, and `testFuzz_x(uint256)` is.
#
# Two things are dropped before the comparison, and nothing else is:
#   - an argument list in parentheses, because `forge test --list --json` prints bare names while a
#     run's own output and the rows of .gas-snapshot carry the arguments: a reader copying either
#     into SECURITY.md is naming a test, and a skipped name is worse than a wrong one;
#   - the contract prefix, because that JSON keys the contract separately and a claim is about the
#     test, not where it lives.
# A span that begins like a name and is still no name after that is an error naming the span: it is
# a claim this script cannot check, and silence would report it as checked.
# The suite is `forge test --list --json`, never a count of lines.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

DOC="${1:-SECURITY.md}"
if [ ! -f "$DOC" ]; then
  echo "security-tests: no $DOC in this project — 0 names checked"
  exit 0
fi
suite="$(forge test --list --json | tail -1 | jq -r '.[] | .[] | .[]' | LC_ALL=C sort -u)"
[ -n "$suite" ] || { echo "security-tests: forge test --list --json named no test" >&2; exit 1; }
names=""; junk=""
while IFS= read -r span; do
  core="$(printf '%s' "$span" | sed -E 's/^[A-Za-z0-9_]+(\.|::)(test|invariant|table)([A-Z_])/\2\3/')"
  case "$core" in test[A-Z_]*|invariant[A-Z_]*|table[A-Z_]*) ;; *) continue ;; esac
  core="$(printf '%s' "$core" | sed -E 's/\([^)]*\)$//')"
  if printf '%s' "$core" | grep -qE '^[A-Za-z0-9_]+$'; then
    names="$names$core"$'\n'
  else
    junk="$junk$span"$'\n'
  fi
done < <(grep -oE '`[^`]+`' "$DOC" | sed -e 's/^.//' -e 's/.$//')
if [ -n "$junk" ]; then
  echo "security-tests: $DOC quotes a name this script cannot read as a test name:" >&2
  printf '%s' "$junk" | sed 's/^/  /' >&2
  exit 1
fi
quoted="$(printf '%s' "$names" | sed '/^$/d' | LC_ALL=C sort -u)"
n="$(printf '%s' "$quoted" | grep -c '' || true)"
missing="$(LC_ALL=C comm -23 <(printf '%s\n' "$quoted" | sed '/^$/d') <(printf '%s\n' "$suite"))"
if [ -n "$missing" ]; then
  echo "security-tests: $DOC names tests the suite does not have:" >&2
  printf '  %s\n' $missing >&2
  exit 1
fi
echo "security-tests: $n test name(s) quoted in $DOC, all in a suite of $(printf '%s\n' "$suite" | grep -c '') distinct name(s)"
