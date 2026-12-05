#!/bin/bash
#
# Is one chunk of MAX_CHUNK bytes inside every limit on THIS chain?
#
#   bash tools/chunk-check.sh
#   env: SENDER (required), RPC, MAX_CHUNK, TX_GAS_CAP
#
# `make chunk-check` passes SENDER, RPC and MAX_CHUNK from the makefile.
#
# The code limit alone is not the question. A chunk that fits in a contract can still be an upload
# nobody can send: the gas may be more than the chain will take in one transaction or more than a
# block has room for beside anything else. Those are properties of the chain and of the day, so they
# are measured here against the chain the upload is going to rather than read off a constant.
#
# Three limits, each with the command that measured it:
#
#   code limit     the chunk plus SSTORE2's 1-byte STOP prefix, against EIP-170's 24,576 bytes.
#                  Arithmetic, not a chain reading: it is the same on every EVM chain.
#   block          `cast estimate` against half the latest block's gas limit. Half, not all of it:
#                  a transaction needing more than half a block is one no builder can place beside
#                  another of its kind, and the block gas limit moves.
#   transaction    the same estimate against TX_GAS_CAP, the per-transaction cap of the chain or of
#                  the sender's infrastructure. 16,777,216 is the default because it is the cap
#                  several public endpoints enforce regardless of the block.
#
# The chunk it measures is MAX_CHUNK bytes of 0xff. Not the project's own payload: gzip output is
# incompressible and calldata gas is charged per zero and non-zero byte, so 0xff is the worst case
# and the figure is an upper bound for any payload of that size. A reading taken on the real bundle
# would be a different number every build.
#
# What is estimated is the contract creation `Chunks.s.sol` sends, which any funded key can send. A
# node that refuses the estimate is reported as a refusal rather than passed over, because an absent
# figure is not a figure inside a limit.

set -uo pipefail

RPC="${RPC:-http://127.0.0.1:8545}"
MAX_CHUNK="${MAX_CHUNK:-24000}"
TX_GAS_CAP="${TX_GAS_CAP:-16777216}"
CODE_LIMIT=24576

fail=0
note() { printf 'ok    %s\n' "$1"; }
bad() { printf 'FAIL  %s\n' "$1"; fail=$((fail + 1)); }
is_num() { case "${1:-}" in '' | *[!0-9]*) return 1;; *) return 0;; esac; }

[ -n "${SENDER:-}" ] || { echo "chunk-check: SENDER is not set; 'make chunk-check' passes it"; exit 1; }
is_num "$MAX_CHUNK" && [ "$MAX_CHUNK" -gt 0 ] ||
  { echo "chunk-check: MAX_CHUNK \"$MAX_CHUNK\" is not a positive integer"; exit 1; }
is_num "$TX_GAS_CAP" || { echo "chunk-check: TX_GAS_CAP \"$TX_GAS_CAP\" is not a positive integer"; exit 1; }

# The chain first, before any figure: a limit is a limit on one chain, and a reading
# filed against the wrong one is worse than no reading. `eth_chainId` off the node itself, never the
# makefile's CHAIN_ID, which is what the caller believes rather than what answered.
chain=$(cast chain-id --rpc-url "$RPC") || {
  echo "chunk-check: no chain at $RPC -- 'make serve' starts one"
  exit 1
}
echo "chunk-check  chain $chain via $RPC, sender $SENDER"

# 1. The code limit. SSTORE2 writes one STOP byte in front of the data, so the contract it deploys is
#    one byte longer than the chunk.
code=$((MAX_CHUNK + 1))
if [ "$code" -gt "$CODE_LIMIT" ]; then
  bad "code limit: $code bytes is over the $CODE_LIMIT-byte limit (chunk $MAX_CHUNK plus SSTORE2's prefix byte)"
else
  note "code limit: $code of $CODE_LIMIT bytes"
fi

# The creation code `SSTORE2.write` deploys: 10 bytes that return the rest, then the STOP byte and the
# chunk. A copy by hand of the prologue in solady v0.1.26's src/utils/SSTORE2.sol: nothing fails here if
# that changes, so compare the two when the submodule moves. Two hex characters per byte, built by padding and translating rather than by a loop or a
# 24,000-argument `seq`.
payload=$(printf '%*s' $((MAX_CHUNK * 2)) '' | tr ' ' 'f')
initcode=$(printf '0x61%04x80600a3d393df300%s' "$code" "$payload")

# 2 and 3. One estimate, two limits. Logged to a file and the status taken off `cast` itself: a
#    pipeline's `$?` is the last command's, and the whole point here is whether cast succeeded.
est_log=$(mktemp)
trap 'rm -f "$est_log"' EXIT
cast estimate --from "$SENDER" --rpc-url "$RPC" --create "$initcode" >"$est_log" 2>&1
est_rc=$?
gas=$(tr -d '[:space:]' <"$est_log")
if [ "$est_rc" -ne 0 ] || ! is_num "$gas"; then
  # A refusal, not a pass, and one failure rather than two: the node would not price this call, so
  # both gas limits are unmeasured for the same single reason and counting it twice would overstate
  # how many distinct limits this chunk breaks.
  # The node's own words, flattened to one line and stripped of anything unprintable: a revert
  # reason arrives as bytes, and a raw control character in a line a person is meant to read is how
  # a refusal gets mistaken for a broken script.
  why=$(tr -cd '[:print:]\n' <"$est_log" | tr '\n' ' ' | cut -c1-200)
  bad "gas: the node at $RPC refused to estimate a $MAX_CHUNK-byte chunk, so neither gas limit was measured: $why"
else
  limit_hex=$(cast block latest --json --rpc-url "$RPC" | jq -r '.gasLimit')
  block_limit=$(cast to-dec "$limit_hex" 2>/dev/null || echo "$limit_hex")
  half=$((block_limit / 2))
  pct=$((gas * 100 / block_limit))
  if [ "$gas" -gt "$half" ]; then
    bad "block: $gas gas is $pct% of the $block_limit block gas limit, over half"
  else
    note "block: $gas gas is $pct% of the $block_limit block gas limit"
  fi
  if [ "$gas" -gt "$TX_GAS_CAP" ]; then
    bad "transaction: $gas gas is over the cap of $TX_GAS_CAP"
  else
    note "transaction: $gas gas of the $TX_GAS_CAP cap"
  fi
fi

if [ "$fail" -ne 0 ]; then
  echo "chunk-check: $fail limit(s) broken at $MAX_CHUNK bytes"
  exit 1
fi
echo "chunk-check: $MAX_CHUNK bytes is inside every limit"
