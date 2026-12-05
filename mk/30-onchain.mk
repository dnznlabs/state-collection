.PHONY: chunks chunks-write chain-doc chain-check chunk-check upload-calldata upload-verify gateway gateway-check

LIBS += lib/solady

# The dev chain rehearses the split a real deployment has: one key deploys, a second owns `App`.
# Anvil's second account, as public and as worthless as the first. Only where nothing else chose an
# owner -- `$(origin OWNER)` is `file` for `mk/10-forge.mk`'s `OWNER ?= $(SENDER)` and nothing else,
# so an OWNER from the command line or the environment is the caller's and is left alone. `OWNER` is
# already exported there, and `mk/` files are included in name order, so `DeployApp.s.sol` reads
# this value.
ifeq ($(CHAIN_ID),31337)
ifeq ($(origin OWNER),file)
OWNER := 0x70997970C51812dc3A010C7d01b50e0d17dc79C8
endif
endif

# Who signs an owner-only call. Not `$(SEND_FLAGS)`: that one is the deployer's, and `make chunks` ends
# in `setChunks`, which is `onlyOwner`. A chain where a vault owns `App` has no key to put here at all --
# `make chunks-write` and `make upload-calldata` are the route there, and `make chunks` cannot run.
OWNER_SEND ?= --unlocked --sender $(OWNER)

# A recipe FRAGMENT, not a value. It was `$$($(DEPLOYED) | awk ...)` substituted into a command, and
# a lookup that fails inside a command substitution is discarded: make's `sh` runs without
# `pipefail`, so an unreadable log sent `APP=` to forge empty and the script ran against the zero
# address with exit 0. As a fragment the assignment carries its own status and the empty result has
# somewhere to be refused. Every target needing App starts its line with `$(APP_ADDR);` and reads
# `$$app`.
#
# `list=$$(...)` from one command substitution and not from a pipeline: the exit status of such an
# assignment is that command's own, so whatever `$(DEPLOYED)` becomes -- today's `jq`, or a reader
# that refuses a log it does not trust -- its refusal stops the recipe here.
APP_ADDR = list=$$($(DEPLOYED)) || exit 1; \
  app=$$(printf '%s\n' "$$list" | awk '$$1=="App"{print $$2}'); \
  [ -n "$$app" ] || { echo "$@: the broadcast log for chain $(CHAIN_ID) names no App"; exit 1; }

# Uploads app/dist, which has to be the non-dev bundle for THIS chain, read off the build's own
# build.json rather than inferred from the order two targets happen to run in. `make deploy` leaves
# the dev bundle in app/dist, and a dev bundle on chain reads through its ?rpc= override and never
# reaches a wallet; a `dapp-nodev` that refused for being over budget leaves the previous bundle
# there too, so "the build ran" is not the question. The field is the one the build wrote.
NONDEV_DIST = [ -f app/dist/build.json ] && jq -e '.dev == false and .chain == "$(CHAIN_ID)"' app/dist/build.json >/dev/null 2>&1 || \
  { echo "$@: app/dist is not a non-dev build for chain $(CHAIN_ID): run 'make dapp-nodev' and read its last line"; exit 1; }
chunks: ## Upload app/dist as gzipped SSTORE2 chunks
	@$(NONDEV_DIST)
	@$(APP_ADDR); \
	  APP=$$app forge script scripts/forge/Chunks.s.sol --rpc-url $(RPC) --broadcast --slow $(OWNER_SEND)

# `--app` explicitly: the tool has no lookup of its own, by design. One reader of the broadcast log
# per project, and it is `$(DEPLOYED)`.
chain-doc: ## Extract, inflate and hash the document html() returns
	@$(APP_ADDR); \
	  node tools/chain-doc.mjs --app $$app --rpc $(RPC) --chain $(CHAIN_ID)

# Is the page on chain the page this tree builds? The comparison needs the non-dev bundle, which is
# not what sits in app/dist after `make deploy`, so this builds it -- and rebuilds the dev one
# afterwards whatever happened, because `make serve`'s static server reads the same directory and
# would otherwise be left serving a bundle with no ?rpc= override. The comparison's status is what
# this target exits with; the rebuild's is not allowed to mask it.
#
# `$(APP_ADDR)` alone first, before a byte is built: a lookup that cannot name App is a refusal
# about the chain, and reporting it after a 30-second build buries it.
chain-check: ## Compare the document on chain with the page this tree builds
	@$(APP_ADDR)
	@$(MAKE) --no-print-directory dapp-nodev
	@$(APP_ADDR); \
	  node tools/chain-doc.mjs --app $$app --rpc $(RPC) --chain $(CHAIN_ID) --expect app/dist/index.html; \
	  rc=$$?; \
	  $(MAKE) --no-print-directory dapp; \
	  exit $$rc

# TX_GAS_CAP is passed only when set, so its default lives in one place -- the script -- and
# `make chunk-check TX_GAS_CAP=5000000` still reaches it.
chunk-check: ## Measure one chunk of MAX_CHUNK bytes against this chain's limits
	@SENDER=$(SENDER) RPC=$(RPC) MAX_CHUNK=$(MAX_CHUNK) $(if $(TX_GAS_CAP),TX_GAS_CAP=$(TX_GAS_CAP)) \
	  bash tools/chunk-check.sh

# The vault route, in order: `chunks-write` by any funded key, `upload-calldata` by every signer, and
# `upload-verify` once the vault has executed it. No owner is involved in the first: a chunk does nothing
# until App names it. `--slow`, so each creation lands before the next is sent and a run that stops has
# written a prefix of the document and nothing else.
chunks-write: ## Write the chunks for an App a vault owns, and change nothing it serves
	@$(NONDEV_DIST)
	@forge script scripts/forge/Chunks.s.sol --sig 'write()' --rpc-url $(RPC) --broadcast --slow $(SEND_FLAGS)

# APP and POINTERS are required ON THE COMMAND LINE and `$(APP_ADDR)` is deliberately not used: a signer's
# checkout did not write the chunks and may not have deployed App, so there is no log to read.
#
# The page is built here by `dapp-nodev`, the project's one build command with the project's own flags, and
# the dev bundle is put back whatever happened, as `chain-check` does and for its reason.
UPLOAD_CHECK = [ -n "$(APP)" ] && [ -n "$(POINTERS)" ] || { echo "$@: pass APP=0x... and POINTERS=0x...,0x... -- chunks-write prints the second"; exit 1; }; \
  $(MAKE) --no-print-directory dapp-nodev || exit 1; \
  node tools/upload-calldata.mjs --chain $(CHAIN_ID) --app $(APP) --pointers $(POINTERS) --rpc $(RPC)
upload-calldata: ## Check the chunks against this tree and print the one call a vault signs (APP=, POINTERS=)
	@$(UPLOAD_CHECK); rc=$$?; $(MAKE) --no-print-directory dapp; exit $$rc

upload-verify: ## After the vault executed it: does App serve this tree's page? (APP=, POINTERS=)
	@$(UPLOAD_CHECK) --live; rc=$$?; $(MAKE) --no-print-directory dapp; exit $$rc

# The ERC-5219 gateway. Exported like APP_PORT so tools/gateway.sh and tools/gateway-check.sh read
# the same port these targets do.
GATEWAY_PORT ?= 8787
export GATEWAY_PORT

# Run by hand, in its own terminal. Deliberately NOT a procs/ process: `make serve` must not need Go
# or the network, and a project that only wants its page served locally should not pay a toolchain
# fetch and a clone for a gateway it is not looking at.
gateway: ## Run the ERC-5219 gateway in the foreground (needs go, and the network on first build)
	bash tools/gateway.sh

# Against a hosted gateway instead of the local one:
#   APP=... RPC=... GATEWAY_BASE=https://... make gateway-check
gateway-check: ## Does a browser pointed at a real gateway receive the page html() returns?
	@bash tools/gateway-check.sh

# The chunks are cut from the non-dev bundle; the dev one is rebuilt last because the static server
# reads the same app/dist.
deploy::
	@$(MAKE) --no-print-directory dapp-nodev
	@$(MAKE) --no-print-directory chunks
	@$(MAKE) --no-print-directory dapp

# Not forge's out/: `forge build --force` and `forge clean` empty that directory, so a build running
# beside a check would delete the document the check is reading.
clean::
	rm -rf app/chain
