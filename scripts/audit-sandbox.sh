#!/usr/bin/env bash
#
# Runs one command where the blind tree is the only project on the filesystem. A blind tree stops a
# leg from reading the project only if the leg cannot walk out of it, and neither CLI's own sandbox
# limits reads: on 2026-12-04 a leg read a private file two directories above its tree because a
# user-level instruction file told it to. So each leg gets a bubblewrap namespace holding:
#
#   read-write  the tree, an empty home, a private /tmp
#   read-only   /usr, /etc, /nix, the skill checkout, the CLIs, and any --ro path given
#   nothing     the rest of the filesystem; the host's home, its other checkouts, its TMPDIR
#
# and no environment but the few variables set below. The home holds only each CLI's credentials and
# a link to the skill, so no user-level instruction, hook, memory or session history reaches a leg.
# Credentials are copied in and copied back when the CLI refreshed them, never bound: both CLIs
# replace the file by rename, which a bind-mounted file refuses.
#
#   scripts/audit-sandbox.sh <tree> [--ro <path>]... -- <command> [<arg>...]
#   scripts/audit-sandbox.sh <tree> --probe
#
# --probe runs no model. It asserts from inside the namespace that the tree and the CLIs are there
# and that the host's home, the tree's parent and the project are not, and exits non-zero if any of
# that is untrue. scripts/audit-blind.sh runs it before every blind run.
set -euo pipefail

die() { printf 'audit-sandbox: %s\n' "$*" >&2; exit 1; }

TREE="${1:-}"; shift || true
[ -n "$TREE" ] && [ -d "$TREE" ] || die "usage: audit-sandbox.sh <tree> [--ro <path>]... -- <command>…  |  <tree> --probe"
TREE="$(realpath "$TREE")"
PROBE=0; RO=()
while [ $# -gt 0 ]; do
  case "$1" in
    --ro) [ -e "${2:-}" ] || die "--ro ${2:-<nothing>} does not exist"; RO+=("$(realpath "$2")"); shift 2 ;;
    --probe) PROBE=1; shift ;;
    --) shift; break ;;
    *) die "unknown option $1" ;;
  esac
done
[ "$PROBE" = 1 ] || [ $# -gt 0 ] || die "no command given"

command -v bwrap >/dev/null 2>&1 || die "bwrap is not installed — install bubblewrap, or run with SANDBOX=0 and accept that the legs can read the whole machine"

CODEX_SRC="${CODEX_HOME:-$HOME/.codex}"
CLAUDE_SRC="$HOME/.claude"

BOX="$(mktemp -d "${TMPDIR:-/tmp}/audit-sandbox-XXXXXX")"
trap 'rm -rf "$BOX"' EXIT
BOX_HOME="$BOX/home"; BIN="$BOX/bin"
mkdir -p "$BOX_HOME/.codex/skills" "$BOX_HOME/.claude/skills" "$BIN"

# Each CLI is bound by what it needs to run: an npm package by its root, which holds its native
# binary; a lone binary by itself. Anything already under /usr or /nix is visible as it is.
BINDS=()
for c in claude codex node git; do
  p="$(command -v "$c" 2>/dev/null)" || { [ "$c" = git ] && continue; die "$c is not on PATH"; }
  r="$(realpath "$p")"
  ln -s "$r" "$BIN/$c"
  case "$r" in /usr/*|/nix/*) continue ;; esac
  root="$(dirname "$r")"
  while [ "$root" != / ] && [ ! -f "$root/package.json" ]; do root="$(dirname "$root")"; done
  if [ "$root" != / ]; then BINDS+=(--ro-bind "$root" "$root"); else BINDS+=(--ro-bind "$r" "$r"); fi
done

# The host PATH is kept only where it resolves inside what is mounted, so a devbox profile's tools
# come along by their store path and nothing under the host's home or checkouts does.
PATH_IN="$BIN"
IFS=: read -ra host_path <<< "$PATH"
for d in "${host_path[@]}"; do
  r="$(realpath -q "$d" 2>/dev/null)" || continue
  case "$r" in /usr/*|/nix/*|/bin|/sbin) case ":$PATH_IN:" in *":$r:"*) ;; *) PATH_IN="$PATH_IN:$r" ;; esac ;; esac
done

[ -f "$CODEX_SRC/auth.json" ]          && cp -p "$CODEX_SRC/auth.json" "$BOX_HOME/.codex/auth.json"
[ -f "$CLAUDE_SRC/.credentials.json" ] && cp -p "$CLAUDE_SRC/.credentials.json" "$BOX_HOME/.claude/.credentials.json"
# Claude reads its account from ~/.claude.json, which also carries every project path this user has
# opened; only the keys it needs to start are copied.
if [ -f "$HOME/.claude.json" ] && command -v node >/dev/null 2>&1; then
  node -e '
    const j = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
    const keep = {}; for (const k of ["hasCompletedOnboarding","lastOnboardingVersion","oauthAccount","userID"]) if (k in j) keep[k] = j[k];
    require("fs").writeFileSync(process.argv[2], JSON.stringify(keep));
  ' "$HOME/.claude.json" "$BOX_HOME/.claude.json"
fi

# The skill: the links scripts/audit.sh made in the host's skill directories, reproduced in the box
# home, and their target bound read-only at its own path.
SKILL=()
for d in "${CLAUDE_SKILLS_DIR:-$HOME/.claude/skills}" "${CODEX_SKILLS_DIR:-$HOME/.codex/skills}"; do
  [ -L "$d/solidity-auditor" ] || continue
  t="$(realpath "$d/solidity-auditor")"
  case "$d" in *codex*) ln -s "$t" "$BOX_HOME/.codex/skills/solidity-auditor" ;; *) ln -s "$t" "$BOX_HOME/.claude/skills/solidity-auditor" ;; esac
  SKILL=(--ro-bind "$t" "$t")
done
[ "$PROBE" = 1 ] || [ ${#SKILL[@]} -gt 0 ] || die "no solidity-auditor skill link — scripts/audit.sh makes it before the legs run"

EXTRA=()
for p in "${RO[@]}"; do EXTRA+=(--ro-bind "$p" "$p"); done
# A resolver configuration linked out of /etc (systemd-resolved, OrbStack) would dangle in the box,
# and a leg with no DNS hangs rather than failing: bind the file it points at, at its own path.
[ ! -L /etc/resolv.conf ] || { r="$(realpath /etc/resolv.conf)"; EXTRA+=(--ro-bind "$r" "$r"); }

run_box() {
  bwrap --die-with-parent --new-session --unshare-all --share-net \
    --ro-bind /usr /usr --ro-bind /etc /etc --ro-bind-try /nix /nix \
    --symlink usr/bin /bin --symlink usr/sbin /sbin --symlink usr/lib /lib \
    --ro-bind-try /lib64 /lib64 \
    --proc /proc --dev /dev --tmpfs /tmp \
    --bind "$BOX_HOME" "$HOME" \
    --ro-bind "$BIN" "$BIN" \
    "${BINDS[@]}" "${SKILL[@]}" "${EXTRA[@]}" \
    --bind "$TREE" "$TREE" \
    --chdir "$TREE" \
    --clearenv \
    --setenv HOME "$HOME" --setenv USER "${USER:-audit}" --setenv PATH "$PATH_IN" \
    --setenv TMPDIR /tmp --setenv LANG "${LANG:-C.UTF-8}" --setenv TERM "${TERM:-dumb}" \
    --setenv CODEX_HOME "$HOME/.codex" \
    -- "$@"
}

if [ "$PROBE" = 1 ]; then
  # Positive controls first, so an empty namespace cannot pass by having nothing in it to read.
  host_home="$HOME"; parent="$(dirname "$TREE")"
  first="$(cd "$TREE" && git ls-files | grep -v '^lib/' | head -1)"
  [ -n "$first" ] || die "probe: $TREE holds no tracked file to read"
  hidden=("$parent")
  for f in "$host_home"/.codex/AGENTS.md "$host_home"/.claude/settings.json "$host_home"/.claude/projects \
           "$host_home"/.claude/CLAUDE.md "${BETTERLEAKS_CONFIG:+$(realpath -m "$BETTERLEAKS_CONFIG")}" \
           "${REPO_ROOT:-}" "${REPO_ROOT:+$(dirname "$REPO_ROOT")}"; do
    [ -n "$f" ] && [ -e "$f" ] && hidden+=("$f")
  done
  # shellcheck disable=SC2016
  run_box bash -c '
    set -u; bad=0
    ok()   { printf "   sees    %s\n" "$1"; }
    fail() { printf "   FAIL    %s\n" "$1"; bad=1; }
    [ -s "$1" ] && ok "the tree ($1)" || fail "cannot read $1 in the tree"
    command -v claude >/dev/null && ok "claude $(claude --version 2>&1 | head -1)" || fail "claude is not on PATH"
    command -v codex  >/dev/null && ok "codex $(codex --version 2>&1 | head -1)"   || fail "codex is not on PATH"
    # The skill compiles and runs tests when it can; a leg without forge reviews by reading alone and
    # says so in its report. This PATH is the host PATH, filtered, so forge comes from devbox.
    command -v forge  >/dev/null && ok "forge $(forge --version 2>&1 | head -1)" \
      || fail "forge is not on PATH — run the audit through devbox: devbox run -- make audit"
    claude auth status >/dev/null 2>&1 && ok "claude is logged in" || fail "claude is not logged in"
    codex login status >/dev/null 2>&1 && ok "codex is logged in"  || fail "codex is not logged in"
    for h in api.anthropic.com api.openai.com; do
      getent hosts "$h" >/dev/null && ok "DNS for $h" || fail "cannot resolve $h"
    done
    [ -z "${BETTERLEAKS_CONFIG:-}" ] && ok "an environment without BETTERLEAKS_CONFIG" || fail "BETTERLEAKS_CONFIG is set"
    shift
    for p in "$@"; do
      case "$p" in "$PWD") continue ;; esac
      if [ -d "$p" ] && [ "$p" != "$(dirname "$PWD")" ]; then
        [ -z "$(ls -A "$p" 2>/dev/null)" ] && printf "   hidden  %s\n" "$p" || fail "$p is readable"
      elif [ -d "$p" ]; then
        # The parent exists as a mount point for the tree; anything in it besides the tree is a leak.
        others="$(ls -A "$p" 2>/dev/null | grep -vxF "$(basename "$PWD")")"
        [ -z "$others" ] && printf "   hidden  %s (only the tree is in it)\n" "$p" || fail "$p shows $(echo $others)"
      else
        [ ! -e "$p" ] && printf "   hidden  %s\n" "$p" || fail "$p is readable"
      fi
    done
    exit $bad
  ' probe "$first" "${hidden[@]}" || die "probe: the namespace is not what a blind run needs"
  exit 0
fi

set +e
run_box "$@"
rc=$?
set -e
# A refreshed credential is the CLI's to keep; copied back only when the box's copy is newer.
[ "$BOX_HOME/.codex/auth.json" -nt "$CODEX_SRC/auth.json" ] 2>/dev/null && cp -p "$BOX_HOME/.codex/auth.json" "$CODEX_SRC/auth.json"
[ "$BOX_HOME/.claude/.credentials.json" -nt "$CLAUDE_SRC/.credentials.json" ] 2>/dev/null && cp -p "$BOX_HOME/.claude/.credentials.json" "$CLAUDE_SRC/.credentials.json"
exit "$rc"
