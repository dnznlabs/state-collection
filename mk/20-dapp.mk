APP_PORT ?= 3000
# One SSTORE2 chunk, in bytes. The build reports against it and the upload cuts at it.
MAX_CHUNK ?= 24000
# The largest gzip a build may write. Raising it is a decision about gas: two chunks, 2 x MAX_CHUNK,
# because the one-chunk deficit was measured to sit outside the view layer (the alternative was
# deleting the docs page). Put this back to $(MAX_CHUNK) when the page fits one chunk again — the chunk row in
# test/build.test.mjs is what notices.
GZIP_BUDGET ?= 48000
# Only for a project with no App to read the version from. With scripts/forge/DeployApp.s.sol
# present the version is App's own constructor argument and this is never passed.
PAGE_VERSION ?= 0.1alpha
# Where the browser driver's injected wallet sends what it is asked. One entry per chain the page
# lists, as `<chainId>=<url>`; a bare URL is this project's own chain.
UAT_WALLET_RPC ?= $(RPC)
export APP_PORT MAX_CHUNK

BUILD_FLAGS = --chain $(CHAIN_ID) --max-chunk $(MAX_CHUNK) --budget $(GZIP_BUDGET) \
  $(if $(wildcard scripts/forge/DeployApp.s.sol),,--set VERSION=$(PAGE_VERSION))

UAT_FLAGS = --base http://127.0.0.1:$(APP_PORT) --rpc $(RPC) --from $(SENDER) \
  $(foreach u,$(UAT_WALLET_RPC),--wallet-rpc $(u))

.PHONY: dapp dapp-nodev uat uat-control

dapp: ## Build app/dist against the deployed addresses, dev overrides kept
	@node app/build.mjs --dev $(BUILD_FLAGS)

dapp-nodev: ## Same, without the dev overrides: the bundle that ships
	@node app/build.mjs $(BUILD_FLAGS)

# Needs the dev stack up ('make serve') and a browser: `npx playwright-core install chromium` once
# per machine, or UAT_CHROME naming a Chromium binary.
uat: ## Drive the served page in a real browser
	npm ci --prefix tools/uat
	node tools/uat/run.mjs $(UAT_FLAGS)

# A driver that cannot fail has shown nothing, so a `uat` pass is quoted beside this one or it is
# not evidence.
uat-control: ## The same rows at a page that cannot satisfy them: the run must fail
	npm ci --prefix tools/uat
	node tools/uat/run.mjs $(UAT_FLAGS) --control

test::
	bash tools/node-test.sh test/*.test.mjs

clean::
	rm -rf app/dist

deploy::
	@$(MAKE) --no-print-directory dapp
	@echo "dapp: http://localhost:$(APP_PORT)/?rpc=$(RPC)&from=$(SENDER)  (dev build: no wallet needed)"
