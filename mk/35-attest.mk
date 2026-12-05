# Where the records live. Overridden to a scratch directory to rehearse against a dev chain.
ATTEST_DIR ?= deployments

.PHONY: record attest addresses-check

# `forge build` first in all three: each reads out/'s artifacts, and a record or a comparison made
# from a stale build is a statement about some other tree.
record: libs tools ## Write deployments/<CHAIN_ID>.json from the broadcast logs and the chain at RPC
	@case "$(ATTEST_DIR):$(CHAIN_ID)" in deployments:31337|deployments:31338) \
	  echo "record: chain $(CHAIN_ID) is a dev chain — a tracked record is for a chain that outlives the session"; exit 1;; esac
	@forge build
	@node tools/attest.mjs --record --chain $(CHAIN_ID) --rpc $(RPC) --dir $(ATTEST_DIR)

attest: libs tools ## Prove each recorded chain holds the bytes this tree builds
	@forge build
	@node tools/attest.mjs --dir $(ATTEST_DIR)

# No chain. A project with no record yet has nothing to recompute, and says so.
addresses-check: libs tools ## Recompute each recorded CREATE2 address from this tree's init code
	@if ls $(ATTEST_DIR)/[0-9]*.json >/dev/null 2>&1; then \
	  forge build && node tools/attest.mjs --addresses --dir $(ATTEST_DIR); \
	else echo "addresses-check: no record under $(ATTEST_DIR)/ — nothing to recompute"; fi

check::
	@$(MAKE) --no-print-directory addresses-check
