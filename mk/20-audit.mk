# Two independent adversarial reviews of the files in audits/SCOPE, captured separately and reconciled
# into audits/<date>/AUDIT.md. The method is audits/README.md; the prompts are audits/prompts/, in
# prose, deliberately outside the runner.
#
# Models are variables so neither is relitigated in prose. CLAUDE_MODEL is an alias for the latest
# Opus rather than a pinned version string — the provenance block records what it resolved to.
CLAUDE_MODEL ?= opus
CODEX_MODEL  ?= gpt-5.6-sol

# Blind is the default: the legs run in a tree built from committed bytes that holds the scoped
# files and nothing that describes them (audits/README.md § Running blind). SHA is the source to
# review and defaults to HEAD. BLIND=0 runs the legs in this checkout, where they can read it.
# SANDBOX=0 runs a blind audit's legs outside the namespace scripts/audit-sandbox.sh builds, so
# they can read the rest of the machine; BLIND.md then says so.
BLIND   ?= 1
SHA     ?= HEAD
SANDBOX ?= 1

.PHONY: audit audit-tree audit-check security-tests

audit: ## Two independent adversarial security reviews of audits/SCOPE, reconciled
	@if [ "$(BLIND)" = 0 ]; then \
	  CLAUDE_MODEL=$(CLAUDE_MODEL) CODEX_MODEL=$(CODEX_MODEL) bash scripts/audit.sh; \
	else \
	  CLAUDE_MODEL=$(CLAUDE_MODEL) CODEX_MODEL=$(CODEX_MODEL) SANDBOX=$(SANDBOX) bash scripts/audit-blind.sh run $(SHA); \
	fi

audit-tree: ## Build and check the blind tree for SHA; run nothing
	@SANDBOX=$(SANDBOX) bash scripts/audit-blind.sh build $(SHA)

audit-check: ## Fail unless the scoped source at HEAD is what the newest audit reviewed
	@bash scripts/audit-check.sh

security-tests: libs tools ## Fail if SECURITY.md names a test the suite does not have
	@bash scripts/security-tests.sh

# check:: is double-colon in forge-anvil's mk/10-forge.mk, so this recipe runs after its last one.
# audit-check is deliberately not here: a project still in development changes src/ between reviews
# on purpose, and it runs on a release-tag push and on request instead (.github/workflows/audit.yml,
# whose tag filter excludes the audit-* tags a run prints, for the reason given there).
check:: ## (appended) every test SECURITY.md names exists
	@$(MAKE) --no-print-directory security-tests
