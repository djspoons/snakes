#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 The Snakes contributors
# SPDX-License-Identifier: GPL-3.0-or-later

# Publishes the checked-out code as the next version (spec section 10). The Publish workflow
# (.github/workflows/publish.yml) runs it after a merge to main; it also works by hand from a checkout
# with `npm ci` done and push access to origin.
#   1. The version number: one more than the highest game/v<N>/ folder on gh-pages. Folders never change,
#      so a rolled-back latest.json or a failed earlier run never makes a number come round again.
#   2. `npm run build -- <N>`.
#   3. Push game/v<N>/ and the launcher files (the Charm page included) to gh-pages, then wait for that GitHub Pages deploy.
#   4. Push game/latest.json last, so nothing points at the version before all of it is live, and wait again.
# DRY_RUN=1 does everything but the pushes and waits, and leaves the commits in a gh-pages worktree to look at.
# The pushes and waits are in scripts/gh-pages.sh, shared with scripts/preview.sh.
set -euo pipefail
source "$(dirname "$0")/gh-pages.sh"

work=$(mktemp -d)
site="$work/site"
checkout_gh_pages "$site"
if [ -z "${DRY_RUN:-}" ]; then trap 'git worktree remove --force "$site"' EXIT; fi

last=$(find "$site/game" -maxdepth 1 -type d -name 'v[0-9]*' -printf '%f\n' | sed -n 's/^v\([0-9][0-9]*\)$/\1/p' | sort -n | tail -n 1)
n=$(( ${last:-0} + 1 ))
from=$(git rev-parse --short HEAD)
echo "Publishing v$n (from $from)"
# Each gh-pages commit names the main commit in its subject, so `git log --oneline gh-pages` reads on its own,
# and gives the full hash and that commit's subject in its body (GitHub links the hash).
source_line="From $(git rev-parse HEAD) on main: $(git log -1 --format=%s HEAD)"

npm run build -- "$n"

publish() { # commit message
  git -C "$site" add game
  git -C "$site" commit --quiet -m "$1" -m "$source_line"
  push_gh_pages "$site"
  wait_for_pages "$(git -C "$site" rev-parse HEAD)"
}

mkdir -p "$site/game"
cp -R "dist/v$n" "$site/game/"
cp dist/index.html dist/sw.js dist/manifest.webmanifest dist/icon-*.png "$site/game/"
cp -R dist/charm "$site/game/"
publish "Publish Snakes v$n from $from on main (game/v$n and the launcher only)"

cp dist/latest.json "$site/game/latest.json"
publish "Publish Snakes v$n from $from on main (latest.json now points at v$n)"

if [ -n "${DRY_RUN:-}" ]; then echo "DRY_RUN: the commits are in $site (git worktree remove --force $site)"; fi
echo "Published v$n"
