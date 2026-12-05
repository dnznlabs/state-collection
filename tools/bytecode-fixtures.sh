#!/usr/bin/env bash
# Writes the runtime bytecode of each contract listed in test/fixtures/bytecode/fixtures, with the
# provenance that makes a fixture checkable: endpoint, chain, block, the block's timestamp, and
# each file's byte count and codehash.
#
#   RPC=<url> devbox run -- tools/bytecode-fixtures.sh                 # at the chain's head
#   RPC=<url> BLOCK=<n> devbox run -- tools/bytecode-fixtures.sh       # pinned, so a second run changes nothing
#
# A pinned BLOCK is an archive read, and some public endpoints refuse one more than a few hundred
# blocks back. The endpoint that answered is recorded for that reason.
set -euo pipefail

: "${RPC:?bytecode-fixtures: set RPC to the endpoint to read from}"
OUT="$(cd "$(dirname "$0")/.." && pwd)/test/fixtures/bytecode"
LIST="$OUT/fixtures"

chain=$(cast chain-id --rpc-url "$RPC")
block="${BLOCK:-$(cast block-number --rpc-url "$RPC")}"
# The block's own timestamp, not today's date: it does not change between runs of a pinned block.
observed=$(date -u -d "@$(cast block "$block" --field timestamp --rpc-url "$RPC")" '+%Y-%m-%d %H:%M:%SZ')

rows=""; n=0
while read -r path addr what; do
  case "$path" in ''|'#'*) continue ;; esac
  mkdir -p "$OUT/$(dirname "$path")"
  code=$(cast code "$addr" --block "$block" --rpc-url "$RPC")
  [ "$code" != "0x" ] || { echo "bytecode-fixtures: no code at $addr on chain $chain at block $block" >&2; exit 1; }
  printf '%s\n' "$code" > "$OUT/$path"
  bytes=$(( (${#code} - 2) / 2 ))
  rows="$rows| \`$path\` | $what | \`$addr\` | $bytes | \`$(cast keccak "$code")\` |"$'\n'
  printf '%-30s %s  %7d bytes\n' "$path" "$addr" "$bytes"
  n=$((n + 1))
done < "$LIST"
[ "$n" -gt 0 ] || { echo "bytecode-fixtures: $LIST lists no fixture" >&2; exit 1; }

cat > "$OUT/PROVENANCE.md" <<DOC
# Bytecode fixtures: provenance

Written by \`tools/bytecode-fixtures.sh\` from \`fixtures\` beside this file. Runtime bytecode,
fetched with \`cast code\`. A test that etches one asserts its codehash and length first.

- Chain: \`$chain\`
- Block: \`$block\`
- Observed: $observed (the block's own timestamp, so a pinned block reproduces this file)
- RPC: \`$RPC\`

| fixture | contract | address | bytes | codehash |
|:--|:--|:--|--:|:--|
$rows
Regenerate pinned to this block, and the tree stays clean:

\`\`\`
RPC=$RPC BLOCK=$block devbox run -- tools/bytecode-fixtures.sh
\`\`\`
DOC
echo "wrote $OUT/PROVENANCE.md (chain $chain, block $block, $n fixture(s))"
