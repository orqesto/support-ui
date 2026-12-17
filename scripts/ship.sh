#!/usr/bin/env bash
#
# Unified deploy helper — release-candidate flow.
#
#   ship.sh staging            push current work to staging (QA) — NO version bump
#   ship.sh rc     [level]     cut a release candidate: bump version, deploy to staging
#   ship.sh prod               release the CURRENT (RC) version to prod — NO bump
#   ship.sh hotfix [level]     bump + release straight from main, merge back to staging
#
# level = auto (default) | patch | minor | major
#   auto reads the commit types since the last release (scripts/version-level.sh): any
#   breaking change (`feat!:`, `BREAKING CHANGE:`) → major, any `feat:` → minor, else patch.
#
# Version lifecycle (RC model): `ship:rc` bumps the version ONCE and deploys it to
# staging.odly.ai. Iterate with `ship:staging` (re-test the SAME version, no bump). When
# QA passes, `ship:prod` merges staging→main and ships that EXACT version to prod
# (FE: push main · BE: tag vX.Y.Z → :X.Y.Z + :latest). So what you test on staging is
# what you release. Prod deploy per repo differs; both go through ./scripts/release-*.sh.
#
# prod/hotfix BLOCK on verify_prod() until hub.odly.ai actually serves the new build.
#
set -euo pipefail

# Re-exec from a stable /tmp copy so a `git checkout` mid-run can never pull this script
# file out from under the running shell (it may not exist on every branch yet).
if [ -z "${SHIP_REEXEC:-}" ]; then
  _tmp="$(mktemp)"; cp "$0" "$_tmp"
  SHIP_REEXEC=1 exec bash "$_tmp" "$@"
fi

cd "$(git rev-parse --show-toplevel)"

TARGET="${1:-}"
LEVEL="${2:-auto}"
PROD_URL="https://hub.odly.ai"

die(){ echo "❌ $*" >&2; exit 1; }
# Only block on uncommitted changes to *tracked* files; untracked files (e.g. local
# .planning/ notes) are intentionally not committed and are fine.
require_clean(){ [ -z "$(git status --porcelain --untracked-files=no)" ] || die "Uncommitted changes to tracked files — commit or stash first."; }
confirm(){ read -r -p "$1 [y/N] " a; [ "$a" = "y" ] || [ "$a" = "Y" ] || die "Aborted."; }

case "$LEVEL" in auto|patch|minor|major) ;; *) die "level must be auto, patch, minor or major (got '$LEVEL')";; esac
# resolve_level <rev>...: turn "auto" into the level the commits since the last release call for.
resolve_level(){ [ "$LEVEL" = auto ] || return 0; LEVEL="$(./scripts/version-level.sh "$@")"; }

# `git pull` honours `pull.rebase`, which is set true in these repos. That turns what
# should be a fast-forward into a rebase, and when the local branch is BEHIND the remote
# git aborts with "fatal: Cannot rebase onto multiple branches" (the explicit refspec plus
# branch.<name>.merge leave two branches marked for merge in FETCH_HEAD).
#
# It bit exactly once and cost real confusion: in `prod` the pull runs immediately AFTER
# `git checkout main`, so the failure stranded the working tree on `main` mid-release. The
# dev server rebuilt from the wrong branch and a just-verified fix appeared to vanish.
# It only fires when the branch is behind, so an already-current checkout passes and hides it.
#
# Fetch + an explicit ff-only merge does the same job and ignores `pull.rebase` entirely.
sync_ff(){ git fetch --quiet origin "$1" && git merge --ff-only "origin/$1"; }

# Whether the FE at $1 serves a build of commit $2. The sha is baked in by vite `define`
# (__GIT_SHA__) and ends up in the chunk that bundles src/components/layout/VersionStatus.tsx.
# Since that component is lazy-loaded (FE #1101) its own chunk, VersionStatus-<hash>.js, holds
# the sha and the entry chunk does not, so reading the entry alone never matched and every
# release timed out with a false "could not confirm" (v1.2.0, 2026-12-17). Read the entry
# first, then the VersionStatus chunk(s) it names. Renaming that component, or moving Layout /
# LazyVersionStatus into a lazy chunk (then the entry no longer names it), makes this time out
# again: it can fail to confirm, never confirm wrongly.
fe_serves_sha(){
  # Bash matching instead of `| grep -q`: under `set -o pipefail` grep -q exits at the first
  # match, the writer (curl/printf) then fails on the closed pipe, and a match reads as a failure.
  local base="$1" sha="$2" idx entry body chunk
  [ -n "$sha" ] || return 1
  idx="$(curl -s --max-time 10 "$base/" 2>/dev/null || true)"
  entry="$(printf '%s' "$idx" | grep -oE '/assets/[^"]+\.js' | head -1 || true)"
  [ -n "$entry" ] || return 1
  body="$(curl -s --max-time 12 "$base$entry" 2>/dev/null || true)"
  [[ "$body" == *"$sha"* ]] && return 0
  for chunk in $(printf '%s' "$body" | grep -oE 'VersionStatus-[A-Za-z0-9_-]+\.js' | sort -u || true); do
    [[ "$(curl -s --max-time 12 "$base/assets/$chunk" 2>/dev/null || true)" == *"$sha"* ]] && return 0
  done
  return 1
}

# Poll production until it serves the just-released build, or time out (~25 min).
#   $1 = released version (package.json)   $2 = released commit sha
verify_prod(){
  local ver="$1" sha="$2" short="${2:0:7}" is_be=0 i=0 max=75 st=""
  grep -qE '"name":[[:space:]]*"[^"]*request-service"' package.json && is_be=1
  echo "⏳ Verifying production serves v$ver ($short) — CI build+deploy can take ~3–15 min…"
  while [ "$i" -lt "$max" ]; do
    i=$((i+1))
    if [ "$is_be" = 1 ]; then
      local got
      got="$(curl -s --max-time 10 "$PROD_URL/api/health/version" 2>/dev/null \
             | grep -oE '"version":"[^"]+"' | head -1 | sed -E 's/"version":"//; s/"$//')"
      [ "$got" = "$ver" ] && { echo "✅ Production API serving v$ver — $PROD_URL/api/health/version"; return 0; }
      st="currently v${got:-?}"
    else
      if fe_serves_sha "$PROD_URL" "$sha"; then
        echo "✅ Production bundle live ($short) — $PROD_URL"; return 0
      fi
      st="bundle not yet $short"
    fi
    printf '   … %s/%s (%s)\n' "$i" "$max" "$st"
    sleep 20
  done
  echo "⚠ Could NOT confirm prod serves v$ver ($short) after ~25 min — the deploy may have"
  echo "  been cancelled/failed. Inspect: gh run list --workflow=deploy-production.yml"
  return 1
}

case "$TARGET" in
  staging)
    require_clean
    br="$(git branch --show-current)"
    if [ "$br" != "staging" ]; then
      echo "→ merging '$br' into staging"
      git checkout staging
      sync_ff staging 2>/dev/null || true
      git merge --no-edit "$br"
    fi
    git push origin staging
    echo "✅ staging updated (no version bump) → auto-deploys to https://staging.odly.ai (~3–12 min)"
    ;;

  rc)
    require_clean
    git fetch --quiet origin staging
    resolve_level origin/staging HEAD
    confirm "Cut a $LEVEL release candidate and deploy it to staging?"
    br="$(git branch --show-current)"
    git checkout staging
    sync_ff staging 2>/dev/null || true
    if [ "$br" != "staging" ]; then git merge --no-edit "$br"; fi
    npm version "$LEVEL" --no-git-tag-version >/dev/null
    ver="$(node -p "require('./package.json').version")"
    git add package.json package-lock.json
    # NOTE: must NOT start with "chore: release " — that prefix is the deploy workflow's
    # build-skip signal for release-tag commits, and would skip the RC's staging build.
    git commit -m "chore(rc): release candidate v$ver"
    git push origin staging
    echo "✅ RC v$ver → deploys to https://staging.odly.ai. QA it, then: npm run ship:prod"
    ;;

  prod)
    require_clean
    git checkout staging && sync_ff staging
    ver="$(node -p "require('./package.json').version")"
    confirm "Promote staging → main and RELEASE v$ver TO PRODUCTION (no bump)?"
    git checkout main && sync_ff main
    git merge --no-edit staging
    rel_sha="$(git rev-parse HEAD)"
    ./scripts/release-current.sh      # FE: push main (deploy) · BE: tag v$ver (deploy). NO bump.
    git checkout staging && git merge --ff-only main && git push origin staging
    echo "🚀 Released v$ver to production."
    verify_prod "$ver" "$rel_sha"
    ;;

  hotfix)
    require_clean
    git fetch --quiet origin main
    resolve_level origin/main "$(git rev-parse --verify --quiet main || echo origin/main)"
    confirm "HOTFIX: bump $LEVEL and release straight from main to PRODUCTION?"
    git checkout main && sync_ff main
    ./scripts/release.sh "$LEVEL"     # bumps + releases (hotfix skips the RC/staging step)
    rel_ver="$(node -p "require('./package.json').version")"
    rel_sha="$(git rev-parse HEAD)"
    git checkout staging && sync_ff staging && git merge --no-edit main && git push origin staging
    echo "🚀 Hotfix v$rel_ver released and merged back into staging."
    verify_prod "$rel_ver" "$rel_sha"
    ;;

  *)
    die "Usage: ship.sh <staging|rc|prod|hotfix> [auto|patch|minor|major]"
    ;;
esac
