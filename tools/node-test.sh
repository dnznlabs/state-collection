#!/usr/bin/env bash
# Run the node suite, keep its exit status, and fail on any test that was not run.
#
# `node --test` exits 0 when a test skips, so a skip is invisible to `make` and to a green tick.
# It does the same for `{ todo: true }`, and there the body runs and its failure is discarded as
# well: a todo test that throws reports `pass N / fail 0 / todo 1` and exits 0. Two spellings of
# the same silent pass, so both are counted here.
#
# `set -o pipefail` is load-bearing: without it the pipeline reports only awk's status and a real
# test failure passes. That is also why this is a script and not a recipe line: make's default
# shell may be dash, which has no pipefail.
#
# Usage: tools/node-test.sh test/*.test.mjs
set -o pipefail
set -u

node --test "$@" 2>&1 | awk '
  { print }
  # Anchored on the tail alone. node prints a three-byte glyph before "skipped N", and whether `.`
  # matches it depends on the awk and the locale.
  /skipped [0-9]+$/ { skipped = $NF }
  /todo [0-9]+$/ { todo = $NF }
  END {
    if (skipped + 0 > 0) {
      printf "\nmake test: %d test(s) skipped. A skip is a silent pass: run them, or delete them.\n", skipped
    }
    if (todo + 0 > 0) {
      printf "\nmake test: %d test(s) marked todo. A todo is a silent pass, and its failure is discarded: finish them, or delete them.\n", todo
    }
    if (skipped + 0 > 0 || todo + 0 > 0) {
      exit 1
    }
  }
'
