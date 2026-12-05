#!/usr/bin/env bash
# Clone, build, configure and run an ERC-5219 gateway in front of this project's on-chain `App`:
# ethstorage/web3url-gateway, the software behind w3link.io. Run it through devbox, from anywhere in
# the repo:
#
#   devbox run -- make gateway
#   GATEWAY_PORT=9000 devbox run -- tools/gateway.sh
#
# The chain it serves is a parameter, defaulting to the dev chain, so the same build at the same pin
# can be pointed at a public node for one chain -- which is what you want when a hosted gateway is
# serving a document you think is stale and you need a second opinion:
#
#   GATEWAY_CHAIN_ID=11155111 GATEWAY_RPC=https://ethereum-sepolia-rpc.publicnode.com \
#     GATEWAY_PORT=8799 devbox run -- tools/gateway.sh
#
# Named `GATEWAY_*` and deliberately not `CHAIN_ID`/`RPC`: those two are `mk/10-forge.mk`'s, and a
# shell set up for a testnet deploy exports them -- so sharing the names would silently aim the dev
# stack's gateway at that testnet.
#
# THIS IS NOT A `procs/` PROCESS, on purpose. `make serve` must not need Go or the network: a
# project that only wants its page served locally should not pay a 70 MB toolchain fetch and a clone
# for a gateway it is not looking at. Run it by hand, in its own terminal, when you want it.
#
# Idempotent and incremental: the clone happens once, the checkout is a fixed pin, and the build is
# skipped while the binary is newer than the pinned tree. Everything it writes lands in `cache/`,
# which the forge-anvil fragment's `.gitignore` block already covers, so a run leaves
# `git status --porcelain` empty.
#
# The toolchain, measured rather than assumed: at this pin `go.mod` says `go 1.27.3`, and the
# `go@1.27` this fragment's `devbox` file adds resolved to exactly 1.27.3 here, so the build needs
# no toolchain fetch at all. That is a coincidence of two versions and not a guarantee -- if
# nixpkgs' `go@1.27` moves below what `go.mod` asks for, `GOTOOLCHAIN=local` would refuse with
# `go.mod requires go >= …` and the default `GOTOOLCHAIN=auto` will fetch the named toolchain (tens
# of MB, once, into GOMODCACHE) and compile with that. Either way the first build on a fresh
# machine needs the network, for the clone if not for the toolchain.
#
# This script execs the server in the foreground.
set -euo pipefail

# The gateway's `main` as of 2026-10-23. Pinned, deliberately not tracking `main`: the HTML block it
# injects and the subdomain parsing `gateway-check.sh` relies on are both properties of a revision,
# and that check reports a size a silent upgrade would move.
#
# THE WHOLE 40 CHARACTERS, and a refusal below for anything shorter. This was an abbreviated
# 12-character hash handed to `git checkout`, where a hash is the LAST thing resolved: a branch, a
# tag or any other ref named `c5826718855a` in that repository would be checked out instead, and
# the run would look exactly the same. A full object name has no such ambiguity -- and the checkout
# is read back below rather than assumed, because a pin that silently did not take is a build of
# some other tree reporting this one's figures.
GATEWAY_PIN=${GATEWAY_PIN:-c5826718855a9ece2b71abfee2f4e548a83b9d16}
GATEWAY_REPO=${GATEWAY_REPO:-https://github.com/ethstorage/web3url-gateway}

case $GATEWAY_PIN in
  [0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f]) ;;
  *) echo "gateway: GATEWAY_PIN=$GATEWAY_PIN is not a 40-character commit." >&2
     echo "gateway: git checkout resolves a ref of that name before an abbreviated hash, so a short pin can" >&2
     echo "gateway: build a different tree and report these figures. Pass the full object name." >&2
     exit 2;;
esac

GATEWAY_PORT=${GATEWAY_PORT:-8787}
ANVIL_PORT=${ANVIL_PORT:-8545}

# Both default to the dev chain's, and `ANVIL_PORT` stays inside the default rather than being baked
# in, so overriding the port still moves the RPC.
GATEWAY_CHAIN_ID=${GATEWAY_CHAIN_ID:-31337}
GATEWAY_RPC=${GATEWAY_RPC:-http://127.0.0.1:$ANVIL_PORT}

# The template's `[name2chain]` alias takes the chain id too, and has to: the pin validates that
# table at startup, and an alias naming a chain `[chainConfigs]` does not carry is fatal rather than
# inert --
#   level=fatal msg="Chain short name anvil is defined, but its chain is not"
# -- so `anvil` there reads as "the chain this local gateway serves", which is the only chain it
# ever has, rather than becoming a third parameter.

# `devbox run --` ignores the working directory and runs from the project root, and process-compose
# has its own notion of one. Neither is trusted: the root is derived from where this file sits.
root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
cd "$root"

src=cache/web3url-gateway
bin=cache/gateway-server
conf=cache/gateway.toml

mkdir -p cache

if [ ! -d "$src/.git" ]; then
  echo "gateway: cloning $GATEWAY_REPO into $src"
  git clone -q "$GATEWAY_REPO" "$src"
fi
git -C "$src" checkout -q "$GATEWAY_PIN"
# Read back, not assumed: see the pin's comment above.
at=$(git -C "$src" rev-parse HEAD)
if [ "$at" != "$GATEWAY_PIN" ]; then
  echo "gateway: asked for $GATEWAY_PIN and $src is at $at" >&2
  exit 2
fi

# Rebuild only when the checkout is newer than the binary. `git checkout` touches the files it
# changes, so a pin bump moves the tree's mtime and this notices.
if [ ! -x "$bin" ] || [ -n "$(find "$src" -name '*.go' -newer "$bin" -print -quit)" ]; then
  echo "gateway: building $bin from $src at $GATEWAY_PIN"
  (cd "$src" && go build -o "../gateway-server" ./cmd/server)
fi

# No envsubst in devbox, so sed. The port, the chain and its RPC vary; everything else about the
# config is a property of the gateway's own behaviour and lives in the tracked template.
#
# sed reads `&` in a replacement as the whole match and `|` as the delimiter, and an RPC URL can
# carry either in an API key. Escaped, so the config holds the URL that was passed.
esc_rpc=$(printf '%s' "$GATEWAY_RPC" | sed -e 's/[\\&|]/\\&/g')
sed -e "s|\$GATEWAY_PORT|$GATEWAY_PORT|g" \
    -e "s|\$GATEWAY_CHAIN_ID|$GATEWAY_CHAIN_ID|g" \
    -e "s|\$GATEWAY_RPC|$esc_rpc|g" \
    procs/gateway.toml.tmpl >"$conf"

# WHAT THE LISTENER ACTUALLY IS, because the line that used to be here said `http://127.0.0.1` and
# the server binds every interface. At this pin `cmd/server/main.go` is
#
#   http.ListenAndServe(":"+config.ServerPort, limitedHandler)
#
# with no bind-address setting in the config and none among its flags, so there is nothing to point
# at the loopback: `ServerPort` is concatenated after a colon, and any host put in it makes an
# address the Go resolver rejects. Binding to loopback would mean patching the pinned tree, which
# is the one thing the pin exists to prevent -- `gateway-check.sh` measures an injected block whose
# size is a property of this revision. So the line says what it does instead, and says it before
# the server starts rather than in a comment nobody reads at the time.
#
# This matters more than an open port usually does: the gateway makes `eth_call` to $GATEWAY_RPC on
# behalf of whoever asks, so anything that can reach this port can read the chain at that RPC
# through it -- including a loopback-only dev node that is otherwise reachable from nowhere.
#
# The gateway then logs `Serving on http://localhost:8652` itself, which is the line this one
# contradicts and cannot remove. Ours comes first, and says which of the two is the listener.
cors=$(sed -n 's/^CORS = "\(.*\)"$/\1/p' "$conf")
echo "gateway: chain $GATEWAY_CHAIN_ID at commit $at, RPC $GATEWAY_RPC"
echo "gateway: listening on 0.0.0.0:$GATEWAY_PORT and [::]:$GATEWAY_PORT -- EVERY interface, CORS ${cors:-unset}"
echo "gateway: locally that is http://127.0.0.1:$GATEWAY_PORT ; anything that can reach the port can eth_call $GATEWAY_RPC through it"
exec "$bin" -config "$conf"
