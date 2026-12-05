#!/usr/bin/env bash
#
# Builds the tree a blind audit runs in, checks it, runs scripts/audit.sh there and copies the
# result back. A prompt cannot keep a leg from reading the filesystem it is pointed at, so the legs
# get a tree that holds the scoped code and nothing that describes it.
#
#   scripts/audit-blind.sh hashes [<sha>]   print the reviewed-source record for <sha>
#   scripts/audit-blind.sh build  [<sha>]   build and check the tree; run nothing
#   scripts/audit-blind.sh run    [<sha>]   build, check, audit, copy audits/<date>/ back
#
# <sha> defaults to HEAD. Every byte of the project in the tree comes from `git show`, never the
# working tree. The dependencies under lib/ are copied from the checkout, because a symlink to
# lib/ is a way back: <tree>/lib/.. is the project root, with test/, audits/ and the known answer
# in it. No symbolic link is allowed anywhere in the tree for the same reason.
#
# A tree only blinds a leg that cannot walk out of it, so the legs also run in the namespace
# scripts/audit-sandbox.sh builds, which holds the tree and nothing else of the machine. SANDBOX=0
# runs them without it, and BLIND.md then says the legs could read the whole machine.
set -euo pipefail

REPO_ROOT="$(git rev-parse --show-toplevel)"
cd "$REPO_ROOT"

die()  { printf 'audit-blind: %s\n' "$*" >&2; exit 1; }
info() { printf '   %s\n' "$*"; }

MODE="${1:-}"; REF="${2:-HEAD}"
case "$MODE" in hashes|build|check|run) ;; *) die "usage: audit-blind.sh hashes|build|check|run [<sha>]" ;; esac

SHA="$(git rev-parse --verify --quiet "${REF}^{commit}")" || die "$REF is not a commit in this repository"
AUDIT_DATE="${AUDIT_DATE:-$(date +%Y-%m-%d)}"
RECORDED="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

# The scope and the method files come from HEAD, committed: the scope may be written after the
# source is frozen, and the tree must still hold no uncommitted byte.
git cat-file -e HEAD:audits/SCOPE 2>/dev/null \
  || die "audits/SCOPE is not committed at HEAD — copy audits/SCOPE.example to audits/SCOPE and commit it"
[ -z "$(git status --porcelain -- audits/SCOPE audits/SKILL_PIN audits/prompts scripts/audit.sh scripts/audit-sandbox.sh)" ] \
  || die "audits/SCOPE, audits/SKILL_PIN, audits/prompts, scripts/audit.sh or scripts/audit-sandbox.sh differs from HEAD — commit or restore it"
SANDBOX="${SANDBOX:-1}"
if [ "$SANDBOX" = 1 ]; then
  command -v bwrap >/dev/null 2>&1 \
    || die "bwrap is not installed — install bubblewrap (Linux), or pass SANDBOX=0 and accept that the legs can read the whole machine"
  [ -f scripts/audit-sandbox.sh ] || die "scripts/audit-sandbox.sh is missing — re-sync the forge-audit template"
fi
mapfile -t SCOPE < <(git show HEAD:audits/SCOPE | grep -vE '^[[:space:]]*(#|$)' | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' | LC_ALL=C sort)
[ "${#SCOPE[@]}" -gt 0 ] || die "audits/SCOPE names no files"
for f in "${SCOPE[@]}"; do
  git cat-file -e "$SHA:$f" 2>/dev/null || die "scope file $f does not exist at ${SHA:0:12}"
done

# The reviewed-source record: the commit, then sha256 of every scoped file as committed there,
# sorted bytewise so both sides of any later comparison list them in one order.
source_record() {
  printf '# reviewed commit %s\n' "$SHA"
  printf '# recorded %s\n' "$RECORDED"
  for f in "${SCOPE[@]}"; do
    printf '%s  %s\n' "$(git show "$SHA:$f" | sha256sum | cut -d' ' -f1)" "$f"
  done
}

if [ "$MODE" = hashes ]; then source_record; exit 0; fi

# Not beside the checkout: a leg that steps out of a tree there lands among the user's other
# repositories. The sandbox makes the location moot; without it, this is all that is left.
BLIND_DIR="${BLIND_DIR:-${FORGE_AUDIT_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/forge-audit}/blind/$(basename "$REPO_ROOT")-${SHA:0:12}}"
case "$(realpath -m "$BLIND_DIR")/" in
  "$(realpath "$REPO_ROOT")"/*) die "BLIND_DIR $BLIND_DIR is inside the repo — a leg here could read the checkout" ;;
esac
[ "$MODE" != build ] || [ ! -e "$BLIND_DIR" ] || die "$BLIND_DIR already exists — remove it, or pass BLIND_DIR=<somewhere-else>"
[ "$MODE" != check ] || [ -d "$BLIND_DIR/.git" ] || die "$BLIND_DIR is not a built tree — run 'audit-blind.sh build' first"
[ ! -e "$REPO_ROOT/audits/$AUDIT_DATE" ] || die "audits/$AUDIT_DATE already exists — audits are append-only; pass AUDIT_DATE=<something-else>"

# The known answer is optional. When there is one it must have been verified at this source.
KNOWN_ANSWER="${KNOWN_ANSWER_FILE:-$REPO_ROOT/audits/KNOWN_ANSWER.md}"
if [ -s "$KNOWN_ANSWER" ]; then
  diff <(source_record | grep -v '^# recorded ') <(sed -n '/^# reviewed commit /p; /^[0-9a-f]\{64\}  /p' "$KNOWN_ANSWER") >/dev/null \
    || die "$KNOWN_ANSWER was not verified at ${SHA:0:12}: its header does not match 'audit-blind.sh hashes ${SHA:0:12}' — re-verify every entry against that source, then paste the new header"
fi

# ---- build ----
SUPPORT=(foundry.toml audits/SCOPE audits/SKILL_PIN audits/prompts/leg.md audits/prompts/rollup.md scripts/audit.sh)
build_tree() {
  mkdir -p "$BLIND_DIR"
  for f in "${SCOPE[@]}"; do
    mkdir -p "$BLIND_DIR/$(dirname "$f")"; git show "$SHA:$f" > "$BLIND_DIR/$f"
  done
  git show "$SHA:foundry.toml" > "$BLIND_DIR/foundry.toml"
  for f in "${SUPPORT[@]:1}"; do
    mkdir -p "$BLIND_DIR/$(dirname "$f")"; git show "HEAD:$f" > "$BLIND_DIR/$f"
  done
  printf '.solidity-auditor/\n.audit-*/\n' > "$BLIND_DIR/.gitignore"
  # Copied, never linked. The directories are read from the filesystem rather than from make's
  # LIBS: LIBS cannot be asked for from inside `devbox run`, and its file is another task's.
  # Each dependency's own .git entry is dropped, so the tree's single commit holds their bytes.
  mkdir -p "$BLIND_DIR/lib"
  for f in "$REPO_ROOT"/lib/*/; do
    [ -d "$f" ] || continue
    cp -a "$f" "$BLIND_DIR/lib/$(basename "$f")"
    rm -rf "$BLIND_DIR/lib/$(basename "$f")/.git"
  done
  git -C "$BLIND_DIR" init -q
  git -C "$BLIND_DIR" add -A
  git -C "$BLIND_DIR" -c user.name=audit-blind -c user.email=audit-blind@localhost -c commit.gpgsign=false \
    commit -q --no-verify -m "scoped source at $SHA, for a blind review"
}
[ -d "$BLIND_DIR/.git" ] || build_tree

# ---- check: every refusal names what it found ----
check_tree() {
  local extra links f
  # A link out of the tree is the whole blind run undone, whoever made it: lib/ used to be one.
  links="$(find "$BLIND_DIR" -path "$BLIND_DIR/.git" -prune -o -type l -print)"
  [ -z "$links" ] || die "$BLIND_DIR holds a symbolic link — a link is a way out of the tree: $(echo $links)"
  [ -z "$(find "$BLIND_DIR" -path "$BLIND_DIR/.git" -prune -o -iname '*KNOWN_ANSWER*' -print)" ] \
    || die "the known answer is inside $BLIND_DIR — a leg could read it"
  for f in out cache; do
    [ ! -e "$BLIND_DIR/$f" ] || die "$BLIND_DIR/$f exists — remove build output before the legs run"
  done
  # Everything under lib/ is expected, because lib/ is the copied dependencies and nothing else:
  # they are thousands of files and none of them is the project's.
  extra="$(LC_ALL=C comm -13 \
    <(printf '%s\n' "${SCOPE[@]}" "${SUPPORT[@]}" .gitignore | LC_ALL=C sort) \
    <(cd "$BLIND_DIR" && { git ls-files; git ls-files --others; } | sed '/^lib\//d' | LC_ALL=C sort))"
  [ -z "$extra" ] || die "$BLIND_DIR holds files that are neither scoped nor the runner's: $(echo $extra)"
  [ -z "$(git -C "$BLIND_DIR" status --porcelain)" ] || die "$BLIND_DIR is not clean — the run would record dirty: yes"
  diff <(source_record | grep -v '^#') <(cd "$BLIND_DIR" && LC_ALL=C sha256sum "${SCOPE[@]}") >/dev/null \
    || die "a scoped file in $BLIND_DIR does not hash to what ${SHA:0:12} holds"
}
check_tree

# Model-free, and run on every build: the namespace the legs will get is entered and asserted from
# inside, the tree and the CLIs visible and the project, its parent and the user's home not.
if [ "$SANDBOX" = 1 ]; then
  REPO_ROOT="$REPO_ROOT" bash scripts/audit-sandbox.sh "$BLIND_DIR" --probe
  SANDBOX_NOTE="$(bwrap --version 2>&1 | head -1)"
fi

BLIND_NOTE="$BLIND_DIR.BLIND.md"
{
  printf '# What the legs read\n\n'
  printf 'The legs ran in a separate tree, not in this repository. The provenance block in `AUDIT.md`\n'
  printf 'names that tree'"'"'s commit. This file ties it to the reviewed source.\n\n'
  printf -- '- reviewed commit (this repository): `%s`\n' "$SHA"
  printf -- '- blind tree commit: `%s`\n' "$(git -C "$BLIND_DIR" rev-parse HEAD)"
  printf -- '- built by `scripts/audit-blind.sh` with `git show %s:<path>` for every file below, so no\n' "${SHA:0:12}"
  printf -- '  uncommitted byte of the project is in it. `lib/` is copied from the checkout, each\n'
  printf -- '  dependency without its own `.git`, and holds no project file; nothing in the tree is a link.\n'
  if [ "$SANDBOX" = 1 ]; then
    printf -- '- every model ran under `scripts/audit-sandbox.sh` (%s): this tree read-write; the skill,\n' "$SANDBOX_NOTE"
    printf -- '  the CLIs, `/usr`, `/etc` and `/nix` read-only; an empty home holding only credentials; and an\n'
    printf -- '  environment cleared to `PATH`, `HOME` and the locale. Nothing else of the machine was mounted,\n'
    printf -- '  which the probe asserted from inside before the run.\n\n'
  else
    printf -- '- **the legs ran unsandboxed** (`SANDBOX=0`): the tree held nothing but the scoped code, and the\n'
    printf -- '  legs could still read the rest of the machine, the user'"'"'s home and environment included.\n\n'
  fi
  printf 'sha256 of every scoped file, `LC_ALL=C` sorted, read from the reviewed commit:\n\n```\n'
  source_record | grep -v '^#'
  printf '```\n\nThe same list, read from the files in the blind tree:\n\n```\n'
  (cd "$BLIND_DIR" && LC_ALL=C sha256sum "${SCOPE[@]}")
  printf '```\n\nEvery file in the blind tree before the run (`git ls-files`), with the copied\ndependencies under `lib/` counted rather than listed:\n\n```\n'
  git -C "$BLIND_DIR" ls-files | sed '/^lib\//d'
  printf 'lib/  (%s files, %s)\n' \
    "$(git -C "$BLIND_DIR" ls-files -- lib | wc -l)" "$(du -sh "$BLIND_DIR/lib" | cut -f1)"
  printf '```\n'
} > "$BLIND_NOTE"
source_record > "$BLIND_DIR.SCOPE.sha256"

info "tree    $BLIND_DIR (${#SCOPE[@]} scoped files at ${SHA:0:12}, $(du -sh "$BLIND_DIR" | cut -f1) with lib/ copied)"
info "note    $BLIND_NOTE"
[ "$MODE" = run ] || { info "checked; nothing was run"; exit 0; }

# ---- run ----
BOX_ENV=(); [ "$SANDBOX" != 1 ] || BOX_ENV=(AUDIT_SANDBOX="$REPO_ROOT/scripts/audit-sandbox.sh")
( cd "$BLIND_DIR" && env "${BOX_ENV[@]}" KNOWN_ANSWER_FILE="$KNOWN_ANSWER" AUDIT_DATE="$AUDIT_DATE" bash scripts/audit.sh )
# The tree after the run is compared with what was recorded before it, not merely with `git status`:
# a leg that edits a scoped file and commits the edit leaves a clean status, and the next leg then
# reads an altered file while BLIND.md still names the original commit.
check_tree_after() {
  local want have path moved="" head_was head_is
  [ -z "$(find "$BLIND_DIR" -path "$BLIND_DIR/.git" -prune -o -iname '*KNOWN_ANSWER*' -print)" ] \
    || die "the known answer appeared inside $BLIND_DIR during the run"
  [ -z "$(git -C "$BLIND_DIR" status --porcelain -- . ":!audits/$AUDIT_DATE")" ] \
    || die "a leg changed the blind tree outside audits/$AUDIT_DATE: $(git -C "$BLIND_DIR" status --porcelain -- . ":!audits/$AUDIT_DATE" | tr '\n' ' ')"
  # Every scoped file still hashes to the record written before the legs ran.
  while read -r want path; do
    if [ -f "$BLIND_DIR/$path" ]; then
      have="$(sha256sum "$BLIND_DIR/$path" | cut -d' ' -f1)"
    else
      have=absent
    fi
    [ "$have" = "$want" ] || moved="$moved $path"
  done < <(grep -E '^[0-9a-f]{64}  ' "$BLIND_DIR.SCOPE.sha256")
  [ -z "$moved" ] || die "a scoped file changed during the run, against $BLIND_DIR.SCOPE.sha256:$moved"
  # And the tree is still at the commit BLIND.md recorded.
  head_was="$(sed -n 's/^- blind tree commit: .\(.*\).$/\1/p' "$BLIND_NOTE" | head -1)"
  head_is="$(git -C "$BLIND_DIR" rev-parse HEAD)"
  [ "$head_was" = "$head_is" ] || die "the blind tree moved during the run: $BLIND_NOTE records ${head_was:0:12}, the tree is at ${head_is:0:12} — a leg committed in it"
}
check_tree_after
cp -a "$BLIND_DIR/audits/$AUDIT_DATE" "$REPO_ROOT/audits/$AUDIT_DATE"
mv "$BLIND_NOTE" "$REPO_ROOT/audits/$AUDIT_DATE/BLIND.md"
mv "$BLIND_DIR.SCOPE.sha256" "$REPO_ROOT/audits/$AUDIT_DATE/SCOPE.sha256"
info "copied  audits/$AUDIT_DATE (with BLIND.md and SCOPE.sha256)"
info "tag the reviewed commit so it stays fetchable:"
info "  git tag audit-$AUDIT_DATE $SHA && git push origin audit-$AUDIT_DATE"
