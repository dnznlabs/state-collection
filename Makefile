.PHONY: help init names parity

# The build, test, deploy and dapp targets are the fragments' and live in mk/*.mk, included at the
# end; this file holds only what is this project's own. `make help` lists both.

# The State payee on the dev chain: anvil's second account, deterministic, public and worthless.
# Deploy.s.sol reads it with vm.envAddress, which refuses an unset variable.
export PAYEE ?= 0x70997970C51812dc3A010C7d01b50e0d17dc79C8

# State's renounce transaction for the docs page. The fragment's build refuses an unsubstituted token,
# and the page reads this one as absent until a renounce is baked in: RENOUNCED=0x<tx hash>.
RENOUNCED ?= __RENOUNCED__

help:
	@echo "This project's own:"
	@echo "  make init          - Init Development"
	@echo "  make names         - Reverse-resolve NAMES_ADDR across ENS, WNS and GNS (mainnet, not in CI)"
	@echo "  make parity        - Solidity vs JS renderer parity gate"
	@echo "From the fragments (mk/*.mk):"
	@grep -hE '^[a-z][a-z0-9-]*:+ .*## ' mk/*.mk | sed -E 's/^([a-z0-9-]+):+.*## (.*)/  make \1 - \2/'

init:
	bash ../shared/scripts/init.sh

# Deliberately not $(RPC): the three name services live on mainnet, not on the dev chain the rest of
# this Makefile points at, so this target carries its own default. Not a gate and not in CI — it hits
# a public endpoint. NAMES_ADDR defaults to an address holding a name in all three at once, which is
# the case worth being able to see; override it with any address.
NAMES_RPC  ?= https://ethereum-rpc.publicnode.com
NAMES_ADDR ?= 0xA5C39a4DdB62038a58c00570519Cd0E9922D4968

names:
	@node tools/names-probe.mjs $(NAMES_ADDR) --rpc $(NAMES_RPC)

parity:
	forge test --match-contract Parity
	node test/parity.mjs

include $(sort $(wildcard mk/*.mk))

BUILD_FLAGS += --set RENOUNCED=$(RENOUNCED)

# The commit this page is built from, which app/commit.mjs refuses to name for a tree that is not it
# (the reasons are there). A refusal passes `null`, which COMMIT's shape refuses, so the build stops
# instead of printing a hash that lies. The dev bundle never ships, so `dapp` names HEAD with a warning.
# Neither does anything built for anvil, so there `dapp-nodev` does the same: `make serve` runs it, and
# has to start on the edits somebody is trying out. Every other chain still refuses.
APP_COMMIT = $(shell node app/commit.mjs $(COMMIT_FLAGS) || echo null)
dapp: COMMIT_FLAGS = --dev
ifeq ($(CHAIN_ID),31337)
dapp-nodev: COMMIT_FLAGS = --dev
endif
BUILD_FLAGS += --set COMMIT=$(APP_COMMIT)
