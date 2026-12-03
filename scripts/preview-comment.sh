#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 The Snakes contributors
# SPDX-License-Identifier: GPL-3.0-or-later

# Keeps one comment about the Preview Build on a pull request (the Preview and Preview Cleanup workflows): edits
# it if it's there, posts it if not. It is found by a hidden marker in its text.
#   scripts/preview-comment.sh <pull request number> <text> [--only-if-there]
# --only-if-there edits the comment but never posts one (for a pull request that never had a Preview Build).
# Uses `gh api` (GH_TOKEN in a workflow).
set -euo pipefail

repo=${GITHUB_REPOSITORY:-djspoons/snakes}
pr=$1
marker='<!-- snakes-preview-build -->'
body="$marker
$2"

id=''
for page in $(seq 1 30); do
  comments=$(gh api "repos/$repo/issues/$pr/comments?per_page=100&page=$page")
  id=$(jq -r --arg m "$marker" '[.[] | select(.user.login == "github-actions[bot]" and (.body | startswith($m)))][0].id // ""' <<<"$comments")
  if [ -n "$id" ] || [ "$(jq length <<<"$comments")" -lt 100 ]; then break; fi
done

if [ -n "$id" ]; then
  gh api -X PATCH "repos/$repo/issues/comments/$id" -f body="$body" --silent
  echo "Edited comment $id"
elif [ "${3:-}" != --only-if-there ]; then
  gh api "repos/$repo/issues/$pr/comments" -f body="$body" --silent
  echo "Commented on pull request $pr"
fi
