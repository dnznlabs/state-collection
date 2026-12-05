#!/usr/bin/env bash
# Regenerate test/fixtures/abi/ from cast. The fixtures are the oracle test/abi.test.mjs asserts
# against, so they come from a tool that is not app/src/eth.js: an encoder compared with itself
# proves nothing. Run through devbox, from the project root:
#
#   devbox run -- bash tools/abi-vectors.sh
#
# Idempotent: a second run leaves `git status --porcelain` empty. Commit what it writes and never
# hand-edit a .hex file: change the case here and regenerate.
set -euo pipefail

CAST=${CAST:-cast}
root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
out=$root/test/fixtures/abi
mkdir -p "$out"
write() { printf '%s\n' "$2" >"$out/$1.hex"; }

# Anvil's second and third dev accounts: public, deterministic, worthless.
A1=0x70997970C51812dc3A010C7d01b50e0d17dc79C8
A2=0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC

# One case per shape the codec has: no arguments, a dynamic array beside a static, dynamic bytes,
# a string, an array of strings beside an array of tuples of strings, and a tuple return.
write increment.calldata "$("$CAST" calldata 'increment()')"
write setChunks.calldata "$("$CAST" calldata 'setChunks(address[],bool)' "[$A1,$A2]" true)"
write addChunk.calldata "$("$CAST" calldata 'addChunk(bytes)' 0x00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff0011)"
write setVersion.calldata "$("$CAST" calldata 'setVersion(string)' 'v0.2')"
write request.calldata "$("$CAST" calldata 'request(string[],(string,string)[])' '["a","index.html"]' '[("k","v")]')"
write request.return "$("$CAST" abi-encode 'f(uint16,string,(string,string)[])' 200 '<p>hi</p>' '[("Content-Type","text/html")]')"
write number.return "$("$CAST" abi-encode 'f(uint256)' 7)"
write neg.return "$("$CAST" abi-encode 'f(int256,bytes32,address)' -- -2 0x1111111111111111111111111111111111111111111111111111111111111111 $A1)"

sigs=(
  'number()'
  'increment()'
  'html()'
  'request(string[],(string,string)[])'
  'addChunk(bytes)'
  'setChunks(address[],bool)'
  'setVersion(string)'
  'lock()'
  'chunkCount()'
)
: >"$out/selectors.txt"
for sig in "${sigs[@]}"; do
  printf '%s %s\n' "$sig" "$("$CAST" sig "$sig")" >>"$out/selectors.txt"
done
printf 'abi-vectors: wrote %s files to %s\n' "$(ls -1 "$out" | wc -l | tr -d ' ')" "${out#"$root"/}"
