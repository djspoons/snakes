#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 The Snakes contributors
# SPDX-License-Identifier: GPL-3.0-or-later

# Publishes and removes Preview Builds (spec section 14) at preview/pr<N>/ on gh-pages. The Preview and Preview
# Cleanup workflows (.github/workflows/) run it; it also works by hand from a checkout with `npm ci` done and
# push access to origin.
#   scripts/preview.sh publish <N>   build the checked-out code as the next Preview Build of pull request N:
#                                    preview/pr<N>/v<K>/, K one more than the highest there, then point
#                                    preview/pr<N>/latest.json at it and wait for the Pages deploy
#   scripts/preview.sh screens <N> <K> <screens>
#                                    add <screens>, a folder scripts/screens-compare.mjs wrote, to Preview Build v<K>
#                                    of pull request N at preview/pr<N>/screens/v<K>/, and wait for the Pages deploy.
#                                    The Preview workflow publishes the build first, so it can be played while the
#                                    screens are still being taken, then adds them in a second commit. Only the newest
#                                    screens stay: the older screens/v<J>/ folders go in the same commit, so a pull
#                                    request pushed many times doesn't fill the site (issue 250)
#   scripts/preview.sh sweep         delete preview/pr<N>/ for every pull request N that has closed, in one commit,
#                                    after saying so in each one's comment (scripts/preview-comment.sh)
#   scripts/preview.sh squash        fold gh-pages history into one commit holding what it holds now, so clones
#                                    stop carrying every Preview Build ever published (issue 250); the daily
#                                    Preview Cleanup run does it after its sweep
# A preview folder holds the launcher page, latest.json, the version folders and the Charm page, and no service worker
# (scripts/build.mjs --preview): the launcher then opens what latest.json names, and the real game's caches,
# which every page on the origin shares, are never touched. One commit is enough: with nothing cached, the new
# folder and latest.json go live together.
# publish prints the URL to play on its last line, and screens the URL of the screens page, or neither prints a URL if
# the pull request has closed. DRY_RUN=1 does everything but the push and the wait.
# Both use `gh api` (GH_TOKEN in a workflow): to ask whether pull requests have closed, to wait for the Pages
# deploy and to edit comments.
set -euo pipefail
source "$(dirname "$0")/gh-pages.sh"

action=${1:-}
pr=${2:-}
k=${3:-}
screens=${4:-}
if [[ ! ($action == publish && $pr =~ ^[1-9][0-9]*$ && -z $k) && $action != sweep && $action != squash &&
  ! ($action == screens && $pr =~ ^[1-9][0-9]*$ && $k =~ ^[1-9][0-9]*$ && -d $screens) ]]; then
  echo "Usage: scripts/preview.sh publish <pull request number>" >&2
  echo "       scripts/preview.sh screens <pull request number> <version> <screens folder>" >&2
  echo "       scripts/preview.sh sweep" >&2
  echo "       scripts/preview.sh squash" >&2
  exit 1
fi
if [ -n "$screens" ]; then screens=$(cd "$screens" && pwd); fi

work=$(mktemp -d)
site="$work/site"
checkout_gh_pages "$site"
if [ -z "${DRY_RUN:-}" ]; then trap 'git worktree remove --force "$site"' EXIT; fi
folder="preview/pr$pr"
owner=${repo%%/*}
url="https://$owner.github.io/${repo#*/}/$folder/"
from=$(git rev-parse --short HEAD)

if [ "$action" = squash ]; then
  squash_gh_pages "$site"
  exit 0
fi

if [ "$action" = sweep ]; then
  closed=()
  for dir in "$site"/preview/pr*/; do
    [ -d "$dir" ] || continue
    n=$(basename "$dir")
    n=${n#pr}
    [[ $n =~ ^[1-9][0-9]*$ ]] || continue
    state=$(gh api "repos/$repo/pulls/$n" --jq .state) # on its own line, so a failed lookup stops the sweep
    if [ "$state" = closed ]; then closed+=("$n"); fi
  done
  if [ ${#closed[@]} -eq 0 ]; then
    echo "No Preview Builds of closed pull requests to remove"
    exit 0
  fi
  # The comments first: if one can't be edited, nothing is removed, and the next sweep tries both again.
  for n in "${closed[@]}"; do
    if [ -n "${DRY_RUN:-}" ]; then echo "DRY_RUN: not editing the comment on pull request $n"; continue; fi
    bash "$(dirname "$0")/preview-comment.sh" "$n" "The Preview Build of this pull request is removed, now that it has closed." --only-if-there
  done
  for n in "${closed[@]}"; do git -C "$site" rm --quiet -r "preview/pr$n"; done
  git -C "$site" commit --quiet -m "Remove the Preview Builds of closed pull requests: ${closed[*]}"
  push_gh_pages "$site"
  for n in "${closed[@]}"; do echo "Removed the Preview Build of pull request $n"; done
  exit 0
fi

# Both publish and screens: a pull request that closed while this ran gets nothing, since a sweep may already have
# removed its folder.
still_open() {
  local state
  state=$(gh api "repos/$repo/pulls/$pr" --jq .state)
  if [ "$state" != open ]; then echo "Pull request $pr is $state; not publishing"; return 1; fi
}

if [ "$action" = screens ]; then
  echo "Publishing the screens of the Preview Build of pull request $pr v$k"
  still_open || exit 0
  if [ -d "$site/$folder/screens" ]; then git -C "$site" rm --quiet -r "$folder/screens"; fi
  rm -rf "$site/$folder/screens"
  mkdir -p "$site/$folder/screens/v$k"
  cp -R "$screens/." "$site/$folder/screens/v$k/"
  git -C "$site" add "$folder"
  git -C "$site" commit --quiet -m "Publish the screens of the Preview Build of pull request $pr v$k from $from"
  push_gh_pages "$site"
  wait_for_pages "$(git -C "$site" rev-parse HEAD)"
  if [ -n "${DRY_RUN:-}" ]; then echo "DRY_RUN: the commit is in $site (git worktree remove --force $site)"; fi
  echo "${url}screens/v$k/"
  exit 0
fi

last=''
if [ -d "$site/$folder" ]; then
  last=$(find "$site/$folder" -maxdepth 1 -type d -name 'v[0-9]*' -printf '%f\n' | sed -n 's/^v\([0-9][0-9]*\)$/\1/p' | sort -n | tail -n 1)
fi
k=$(( ${last:-0} + 1 ))
echo "Publishing the Preview Build of pull request $pr as v$k (from $from)"
node scripts/build.mjs "$k" --preview "$pr" --out "$work/dist"

still_open || exit 0
mkdir -p "$site/$folder"
cp -R "$work/dist/." "$site/$folder/"
git -C "$site" add "$folder"
git -C "$site" commit --quiet -m "Publish the Preview Build of pull request $pr as v$k from $from" \
  -m "From $(git rev-parse HEAD): $(git log -1 --format=%s HEAD)"
push_gh_pages "$site"
wait_for_pages "$(git -C "$site" rev-parse HEAD)"
if [ -n "${DRY_RUN:-}" ]; then echo "DRY_RUN: the commit is in $site (git worktree remove --force $site)"; fi
echo "$url"
