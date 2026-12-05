#!/usr/bin/env bash
#
# The coverage gate: `forge coverage` over the subset of the suite that survives the coverage
# binary, floored per `src/` file on lines and branches.
#
# The floors are in `coverage-floors`, one line per `src/` file, because a project's `src/` comes
# from several fragments and each appends its own. The exclusions are in `coverage-skip`, one test
# name per line.
#
# Why a subset is possible at all. `forge coverage --ir-minimum` recompiles at minimal optimisation
# and inserts per-line counters, so gas changes by construction, and a test that asserts a measured
# gas frame fails under it for that reason and no other. The membership test for `coverage-skip` is
# therefore not coverage but a paired control with no coverage in it: the test must fail
# `FOUNDRY_OPTIMIZER=false forge test --match-test <name>` and pass `forge test --match-test
# <name>`. A test added to that list without the pair in its PR is a bug in the list.
#
# No figure here is a test count. Coverage can enumerate fewer tests than `forge test` does — a
# reverting `setUp` contributes a suite failure and no per-test rows — so a count would compare two
# populations. The floors are line and branch percentages of the `src/` rows.
set -euo pipefail

cd "$(dirname "$0")/.."

fail() { echo "coverage-floor: $*" >&2; exit 1; }

[ -f coverage-floors ] || fail "no coverage-floors file beside the Makefile"

declare -A FLOOR_LINES FLOOR_BRANCHES
while read -r file lines branches _rest; do
    case "$file" in ''|\#*) continue ;; esac
    [ -n "${lines:-}" ] && [ -n "${branches:-}" ] || \
        fail "coverage-floors: '$file' needs a lines and a branches floor"
    FLOOR_LINES[$file]=$lines
    FLOOR_BRANCHES[$file]=$branches
done < coverage-floors

mapfile -t SKIP < <(grep -vE '^[[:space:]]*(#|$)' coverage-skip 2>/dev/null || true)

# A name that matches nothing is the failure this check exists for: `--no-match-test` with a
# pattern no test matches floors the whole suite and reads as a pass, so the list is compared with
# the project's own test names before coverage runs. The names come without their signature.
if [ ${#SKIP[@]} -gt 0 ]; then
    mapfile -t KNOWN < <(forge test --list --json | tail -1 | jq -r '.[]|.[]|.[]')
    [ ${#KNOWN[@]} -gt 0 ] || fail "forge test --list returned no test names"
    for name in "${SKIP[@]}"; do
        found=0
        for known in "${KNOWN[@]}"; do
            [ "$name" = "$known" ] && { found=1; break; }
        done
        [ "$found" -eq 1 ] || \
            fail "coverage-skip lists '$name', which is no test in this project"
    done
fi

echo "coverage-floor: ${#SKIP[@]} test(s) excluded"

# The trailing `\(` is load-bearing. `--no-match-test` matches the *signature*, so a bare `^(…)$`
# matches nothing at all — and a pattern that matches nothing floors the full suite and reads as a
# pass. Without the `\(`, a listed name would also exclude every test it is a prefix of.
ARGS=()
if [ ${#SKIP[@]} -gt 0 ]; then
    ARGS+=(--no-match-test "^($(IFS='|'; echo "${SKIP[*]}"))\\(")
fi

LOG="$(mktemp -t coverage-floor.XXXXXX)"
trap 'rm -f "$LOG"' EXIT

set +e
forge coverage --ir-minimum --report summary "${ARGS[@]+"${ARGS[@]}"}" 2>&1 | tee "$LOG"
FORGE_RC=${PIPESTATUS[0]}
set -e

[ "$FORGE_RC" -eq 0 ] || fail "forge coverage exited $FORGE_RC"

# The rows are only worth reading if every test that ran passed: a failing test still runs its
# lines up to the revert, so failures inflate the figures they are measured by.
# `test suites?`: a project with one test file gets "Ran 1 test suite", singular. And the `|| true`
# is load-bearing — under `set -e` with `pipefail` a grep that matches nothing kills the script at
# this assignment, so the message below would never be printed and the gate would fail mute.
RAN_LINE="$(grep -E 'Ran [0-9]+ test suites?' "$LOG" | tail -1 || true)"
[ -n "$RAN_LINE" ] || fail "no 'Ran N test suite(s)' line in the coverage output"
case "$RAN_LINE" in
    *' 0 failed,'*) ;;
    *) fail "coverage run reported failures — $RAN_LINE" ;;
esac

# Every `src/*.sol` must have produced a row. A file with no row is a red run that says so, not a
# green one that gates the files it happened to parse.
EXPECTED=$(ls src/*.sol | wc -l)
mapfile -t ROWS < <(grep -E '^\| src/' "$LOG" || true)
if [ "${#ROWS[@]}" -ne "$EXPECTED" ]; then
    echo "coverage-floor: parsed ${#ROWS[@]} src/ rows, but src/ holds $EXPECTED file(s):" >&2
    ls src/*.sol >&2
    printf '%s\n' "${ROWS[@]+"${ROWS[@]}"}" >&2
    exit 1
fi

RC=0
for row in "${ROWS[@]}"; do
    file=$(awk -F'|' '{gsub(/ /,"",$2); print $2}' <<<"$row")
    lines=$(awk -F'|' '{print $3}' <<<"$row" | grep -oE '[0-9]+\.[0-9]+' | head -1)
    branches=$(awk -F'|' '{print $5}' <<<"$row" | grep -oE '[0-9]+\.[0-9]+' | head -1)

    if [ -z "${FLOOR_LINES[$file]+set}" ]; then
        echo "coverage-floor: $file has a coverage row and no floor — add one to coverage-floors" >&2
        RC=1
        continue
    fi

    for pair in "lines:$lines:${FLOOR_LINES[$file]}" "branches:$branches:${FLOOR_BRANCHES[$file]}"; do
        IFS=: read -r what got floor <<<"$pair"
        if awk -v g="$got" -v f="$floor" 'BEGIN{exit !(g < f)}'; then
            echo "coverage-floor: $file $what $got% is under its floor of $floor%" >&2
            RC=1
        else
            echo "coverage-floor: $file $what $got% >= $floor%"
        fi
    done
done

exit $RC
