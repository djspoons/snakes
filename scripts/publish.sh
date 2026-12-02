#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 The Snakes contributors
# SPDX-License-Identifier: GPL-3.0-or-later

# Publishes the checked-out code as the next version (spec section 10). The Publish workflow
# (.github/workflows/publish.yml) runs it after a merge to main; it also works by hand from a checkout
# with `npm ci` done and push access to origin.
#   1. The version number: one more than the highest game/v<N>/ folder on gh-pages. Folders never change,
#      so a rolled-back latest.json or a failed earlier run never makes a number come round again.
#   2. `npm run build -- <N>`.
#   3. Push game/v<N>/ and the launcher files to gh-pages, then wait for that GitHub Pages deploy.
#   4. Push game/latest.json last, so nothing points at the version before all of it is live, and wait again.
# DRY_RUN=1 does everything but the pushes and waits, and leaves the commits in a gh-pages worktree to look at.
# The waits use `gh api` (GH_TOKEN in the workflow).
set -euo pipefail

repo=${GITHUB_REPOSITORY:-djspoons/snakes}
work=$(mktemp -d)
site="$work/site"
git fetch --quiet --depth=1 origin gh-pages
git worktree add --quiet --detach "$site" FETCH_HEAD
if [ -z "${DRY_RUN:-}" ]; then trap 'git worktree remove --force "$site"' EXIT; fi

last=$(find "$site/game" -maxdepth 1 -type d -name 'v[0-9]*' -printf '%f\n' | sed -n 's/^v\([0-9][0-9]*\)$/\1/p' | sort -n | tail -n 1)
n=$(( ${last:-0} + 1 ))
from=$(git rev-parse --short HEAD)
echo "Publishing v$n (from $from)"
# Each gh-pages commit names the main commit in its subject, so `git log --oneline gh-pages` reads on its own,
# and gives the full hash and that commit's subject in its body (GitHub links the hash).
source_line="From $(git rev-parse HEAD) on main: $(git log -1 --format=%s HEAD)"

npm run build -- "$n"

# Waits for the GitHub Pages deploy of a gh-pages commit to finish (up to 10 minutes). It reads the Pages
# workflow's own recent runs and picks the commit's run there: the head_sha filter on the runs API is backed by
# an index that can lag for longer than this wait (issue 57).
wait_for_pages() {
  local sha=$1 state='' workflow
  workflow=$(gh api "repos/$repo/actions/workflows" \
    --jq '.workflows[] | select(.path == "dynamic/pages/pages-build-deployment") | .id')
  for _ in $(seq 60); do
    state=$(gh api "repos/$repo/actions/workflows/$workflow/runs?per_page=20" \
      --jq "[.workflow_runs[] | select(.head_sha == \"$sha\")][0] | \"\\(.status) \\(.conclusion)\"")
    case "$state" in
      'completed success') echo "Pages deployed $sha"; return 0 ;;
      completed*) echo "The Pages deploy of $sha failed ($state)"; return 1 ;;
    esac
    sleep 10
  done
  echo "Timed out waiting for the Pages deploy of $sha ($state)"
  return 1
}

publish() { # commit message
  git -C "$site" add game
  git -C "$site" commit --quiet -m "$1" -m "$source_line"
  if [ -n "${DRY_RUN:-}" ]; then
    echo "DRY_RUN: not pushing: $1"
    git -C "$site" show --stat --format='%s' HEAD | sed 's/^/  /'
    return
  fi
  git -C "$site" push --quiet origin HEAD:gh-pages
  wait_for_pages "$(git -C "$site" rev-parse HEAD)"
}

mkdir -p "$site/game"
cp -R "dist/v$n" "$site/game/"
cp dist/index.html dist/sw.js dist/manifest.webmanifest dist/icon-*.png "$site/game/"
publish "Publish Snakes v$n from $from on main (game/v$n and the launcher only)"

cp dist/latest.json "$site/game/latest.json"
publish "Publish Snakes v$n from $from on main (latest.json now points at v$n)"

if [ -n "${DRY_RUN:-}" ]; then echo "DRY_RUN: the commits are in $site (git worktree remove --force $site)"; fi
echo "Published v$n"
