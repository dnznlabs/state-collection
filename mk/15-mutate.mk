# Not a CI step and not part of `check`: slither-mutate runs the whole suite once per compiling
# mutant. One run per contract, because a run that names several mutates one contract per source
# file and drops a second contract declared in the same file without saying so.
#
# A make recipe rather than a scripts/mutate.sh with a score mode: every line of this one has been
# seen both green and red on the scaffold, which a score mode's threshold has not.
MUTATE_CONTRACTS ?= $(shell grep -hoE '^[[:space:]]*(abstract[[:space:]]+)?contract[[:space:]]+[A-Za-z0-9_]+' src/*.sol 2>/dev/null | awk '{ print $$NF }')
# Above the suite's own wall time, or a slow mutant is scored as a timeout and not as caught.
MUTATE_TIMEOUT   ?= 300

.PHONY: mutate

# The tool edits src/ in place and restores on the way out: a killed run leaves a mutated file
# behind, so the tree is checked before and the summary says to check it after. Each contract's
# survivors land in their own directory because the tool empties its output directory first.
mutate: libs tools ## Mutation campaign over src/, one run per contract — minutes to hours
	@[ -z "$$(git status --porcelain -- src)" ] || { echo "mutate: src/ has uncommitted changes — commit or stash them first"; exit 1; }
	@[ -n "$(MUTATE_CONTRACTS)" ] || { echo "mutate: no contract found under src/"; exit 1; }
	@dir=audits/mutation/$$(git rev-parse --short HEAD); mkdir -p $$dir; \
	for c in $(MUTATE_CONTRACTS); do \
	  echo "mutate: $$c"; \
	  slither-mutate src --test-cmd 'forge test' --contract-names $$c \
	    --timeout $(MUTATE_TIMEOUT) --output-dir $$dir/$$c -v >$$dir/$$c.log 2>&1; \
	  grep -q "Done mutating $$c\." $$dir/$$c.log || \
	    { echo "mutate: $$dir/$$c.log has no 'Done mutating $$c.' line — the run did not mutate it"; exit 1; }; \
	done; \
	n() { cat $$dir/*.log | grep -c -- "--> $$1" || true; }; \
	caught=$$(n CAUGHT); uncaught=$$(n UNCAUGHT); timeout=$$(n TIMEOUT); nocompile=$$(n 'COMPILATION FAILURE'); \
	echo "mutate: $$caught caught of $$((caught + uncaught + timeout)) that compiled, $$uncaught uncaught, $$timeout timed out, $$nocompile failed to compile — $$(ls $$dir/*.log | grep -c '') log(s) in $$dir"; \
	[ -z "$$(git status --porcelain -- src)" ] || { echo "mutate: src/ is dirty after the run — a mutant was left behind"; exit 1; }
