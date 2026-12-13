#!/usr/bin/env bash
#
# Decide the next version bump from the commit subjects since the last release.
#
#   scripts/version-level.sh [rev...]      (default: HEAD)
#
# Prints exactly one word on stdout: patch | minor | major. The reasons go to stderr, so
# `LEVEL="$(scripts/version-level.sh origin/staging)"` captures the word and still shows why.
#
# "The last release" is the newest commit reachable from the given revs whose subject is a
# version-bump commit: `chore(rc): release candidate vX` (ship.sh rc) or `chore: release vX`
# (release.sh). Every commit after it is read, merge commits excepted.
#
# The rule (Conventional Commits; a squash merge makes the PR title the commit subject, which
# is why pr-title.yml checks the title's form):
#   major  a subject with `!` before the colon (`feat!:`, `fix(api)!:`), or a body line that
#          starts with `BREAKING CHANGE:` — a change that breaks a public API, the widget, a
#          webhook payload, or anything else someone outside this repo depends on
#   minor  any `feat:` / `feat(scope):` — a new thing a user can see or use
#   patch  everything else: fix, perf, refactor, test, docs, chore, ci, build, revert, style
# A subject with no type counts as patch and is listed, so a feature merged under an untyped
# title is visible before the release is cut. Override with an explicit level when it is wrong.
#
# A leading "DO NOT MERGE … — " is skipped: it is a PR-title hold marker that a squash merge
# sometimes keeps in the subject.
set -euo pipefail

[ "$#" -ge 1 ] || set -- HEAD

base="$(set +o pipefail; git log --format='%H%x09%s' "$@" \
  | awk -F'\t' '$2 ~ /^chore(\(rc\))?: release / { print $1; exit }')"

if [ -z "$base" ]; then
  echo "version-level: no release commit found in the history of $* — defaulting to patch." >&2
  echo patch
  exit 0
fi

echo "version-level: commits since $(git log -1 --format='%h %s' "$base"):" >&2

# One record per commit: RS = 0x1E between commits, FS = 0x1F between subject and body.
git log --no-merges --format='%x1e%s%x1f%b' "$@" "^$base" | awk '
  BEGIN { RS = "\036"; FS = "\037"; level = "patch"; n = 0 }
  NF == 0 { next }
  {
    subj = $1; body = $2; n++
    s = subj
    if (s ~ /^DO NOT MERGE/) { i = index(s, "— "); if (i > 0) s = substr(s, i + length("— ")) }
    breaking = (s ~ /^[a-z]+(\([^)]*\))?!:/)
    nl = split(body, lines, "\n")
    for (j = 1; j <= nl; j++) if (lines[j] ~ /^BREAKING[ -]CHANGE:/) breaking = 1
    if (breaking) { major[++nmaj] = subj; next }
    if (s ~ /^feat(\([^)]*\))?:/) { minor[++nmin] = subj; next }
    if (s ~ /^(fix|perf|refactor|test|docs|chore|ci|build|revert|style)(\([^)]*\))?:/ || s ~ /^Revert "/) next
    untyped[++nun] = subj
  }
  END {
    if (nmaj > 0) level = "major"; else if (nmin > 0) level = "minor"
    printf "  %d commit(s) → %s\n", n, level > "/dev/stderr"
    for (k = 1; k <= nmaj; k++) printf "  major: %s\n", major[k] > "/dev/stderr"
    for (k = 1; k <= nmin; k++) printf "  minor: %s\n", minor[k] > "/dev/stderr"
    for (k = 1; k <= nun; k++) printf "  ⚠ no type, counted as patch: %s\n", untyped[k] > "/dev/stderr"
    if (nun > 0) printf "  If one of those is a feature, pass the level by hand (e.g. ship:rc:minor).\n" > "/dev/stderr"
    print level
  }
'
