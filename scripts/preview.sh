#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 The Snakes contributors
# SPDX-License-Identifier: GPL-3.0-or-later

# Publishes or removes a pull request's Preview Build (spec section 14) at preview/pr<N>/ on gh-pages. The Preview
# workflow (.github/workflows/preview.yml) runs it; it also works by hand from a checkout with `npm ci` done and
# push access to origin.
#   scripts/preview.sh publish <N>   build the checked-out code as the next Preview Build of pull request N:
#                                    preview/pr<N>/v<K>/, K one more than the highest there, then point
#                                    preview/pr<N>/latest.json at it and wait for the Pages deploy
#   scripts/preview.sh remove <N>    delete preview/pr<N>/ (nothing to do if it isn't there)
# A preview folder holds the launcher page, latest.json and the version folders, and no service worker
# (scripts/build.mjs --preview): the launcher then opens what latest.json names, and the real game's caches,
# which every page on the origin shares, are never touched. One commit is enough: with nothing cached, the new
# folder and latest.json go live together.
# Prints the URL to play on the last line. DRY_RUN=1 does everything but the push and the wait.
set -euo pipefail
source "$(dirname "$0")/gh-pages.sh"

action=${1:-}
pr=${2:-}
if [[ ! $action =~ ^(publish|remove)$ || ! $pr =~ ^[1-9][0-9]*$ ]]; then
  echo "Usage: scripts/preview.sh publish|remove <pull request number>" >&2
  exit 1
fi

work=$(mktemp -d)
site="$work/site"
checkout_gh_pages "$site"
if [ -z "${DRY_RUN:-}" ]; then trap 'git worktree remove --force "$site"' EXIT; fi
folder="preview/pr$pr"
owner=${repo%%/*}
url="https://$owner.github.io/${repo#*/}/$folder/"
from=$(git rev-parse --short HEAD)

if [ "$action" = remove ]; then
  if [ ! -d "$site/$folder" ]; then
    echo "No Preview Build of pull request $pr to remove"
    exit 0
  fi
  git -C "$site" rm --quiet -r "$folder"
  git -C "$site" commit --quiet -m "Remove the Preview Build of pull request $pr"
  push_gh_pages "$site"
  echo "Removed the Preview Build of pull request $pr"
  exit 0
fi

last=''
if [ -d "$site/$folder" ]; then
  last=$(find "$site/$folder" -maxdepth 1 -type d -name 'v[0-9]*' -printf '%f\n' | sed -n 's/^v\([0-9][0-9]*\)$/\1/p' | sort -n | tail -n 1)
fi
k=$(( ${last:-0} + 1 ))
echo "Publishing the Preview Build of pull request $pr as v$k (from $from)"
node scripts/build.mjs "$k" --preview "$pr" --out "$work/dist"

mkdir -p "$site/$folder"
cp -R "$work/dist/." "$site/$folder/"
git -C "$site" add "$folder"
git -C "$site" commit --quiet -m "Publish the Preview Build of pull request $pr as v$k from $from" \
  -m "From $(git rev-parse HEAD): $(git log -1 --format=%s HEAD)"
push_gh_pages "$site"
wait_for_pages "$(git -C "$site" rev-parse HEAD)"
if [ -n "${DRY_RUN:-}" ]; then echo "DRY_RUN: the commit is in $site (git worktree remove --force $site)"; fi
echo "$url"
