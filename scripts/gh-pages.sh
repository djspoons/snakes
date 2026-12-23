# SPDX-FileCopyrightText: 2026 The Snakes contributors
# SPDX-License-Identifier: GPL-3.0-or-later

# What scripts/publish.sh and scripts/preview.sh share about the gh-pages branch. Source it; it defines:
#   checkout_gh_pages <dir>   a detached worktree of origin's gh-pages at <dir>
#   push_gh_pages <dir>       push the worktree's one new commit, rebasing it onto a newer gh-pages and trying
#                             again if another workflow pushed first (Publish and Preview push to different
#                             folders, so the rebase always applies)
#   wait_for_pages <sha>      wait for GitHub Pages to deploy that gh-pages commit, or a later one that holds it
#   squash_gh_pages <dir>     replace gh-pages with one commit, no parent, holding what its tip holds now (issue 250)
# DRY_RUN=1 makes push_gh_pages and wait_for_pages do nothing. The waits use `gh api` (GH_TOKEN in a workflow).

repo=${GITHUB_REPOSITORY:-djspoons/snakes}

checkout_gh_pages() {
  git fetch --quiet --depth=1 origin gh-pages
  git worktree add --quiet --detach "$1" FETCH_HEAD
}

push_gh_pages() {
  local dir=$1 try
  if [ -n "${DRY_RUN:-}" ]; then
    echo "DRY_RUN: not pushing: $(git -C "$dir" log -1 --format=%s)"
    git -C "$dir" show --stat --format='%s' HEAD | sed 's/^/  /'
    return
  fi
  for try in 1 2 3 4 5; do
    if git -C "$dir" push --quiet origin HEAD:gh-pages; then return 0; fi
    echo "gh-pages moved on (try $try); rebasing onto it and pushing again"
    sleep $((try * 2))
    git -C "$dir" fetch --quiet --depth=1 origin gh-pages
    git -C "$dir" rebase --quiet --onto FETCH_HEAD HEAD~1
  done
  echo "Could not push to gh-pages"
  return 1
}

# Reads the Pages workflow's own recent runs and picks the commit's run there: the head_sha filter on the runs API
# is backed by an index that can lag for longer than this wait (issue 57). When another push follows quickly,
# Pages may cancel this commit's deploy for the later one's, so a successful deploy of a later commit that holds
# this one counts too. Waits up to 10 minutes.
wait_for_pages() {
  local sha=$1 state='' workflow runs newest
  [ -n "${DRY_RUN:-}" ] && return 0
  workflow=$(gh api "repos/$repo/actions/workflows" \
    --jq '.workflows[] | select(.path == "dynamic/pages/pages-build-deployment") | .id')
  for _ in $(seq 60); do
    runs=$(gh api "repos/$repo/actions/workflows/$workflow/runs?per_page=20")
    state=$(jq -r --arg sha "$sha" '[.workflow_runs[] | select(.head_sha == $sha)][0] | "\(.status) \(.conclusion)"' <<<"$runs")
    case "$state" in
      'completed success') echo "Pages deployed $sha"; return 0 ;;
      'completed cancelled' | 'null null') ;;
      completed*) echo "The Pages deploy of $sha failed ($state)"; return 1 ;;
    esac
    newest=$(jq -r '[.workflow_runs[] | select(.conclusion == "success")][0].head_sha // ""' <<<"$runs")
    if [ -n "$newest" ] && [ "$newest" != "$sha" ] &&
      [ "$(gh api "repos/$repo/compare/$sha...$newest" --jq .status 2>/dev/null)" = ahead ]; then
      echo "Pages deployed $newest, which holds $sha"
      return 0
    fi
    sleep 10
  done
  echo "Timed out waiting for the Pages deploy of $sha ($state)"
  return 1
}

# History on gh-pages is only a record of deploys, and every Preview Build and its screens stay in it after the sweep
# removes them, so every clone carries them all. This replaces the branch with one commit of the same files: the site
# doesn't change. A force push, but only over the tip it read (--force-with-lease): if Publish or Preview pushed
# first, it reads the new tip and tries again. One of theirs that read the old tip and pushes after is refused as not
# a fast-forward, and push_gh_pages rebases it onto this commit. GitHub drops the old commits from clones at once, and
# from its own storage when it next cleans up.
squash_gh_pages() {
  local dir=$1 try tip parents commit
  for try in 1 2 3 4 5; do
    git -C "$dir" fetch --quiet --depth=1 origin gh-pages
    tip=$(git -C "$dir" rev-parse FETCH_HEAD)
    parents=$(gh api "repos/$repo/commits/$tip" --jq '.parents | length') # the worktree is shallow: ask GitHub
    if [ "$parents" = 0 ]; then
      echo "gh-pages is already one commit ($tip)"
      return 0
    fi
    commit=$(git -C "$dir" commit-tree "$tip^{tree}" \
      -m "Fold gh-pages history into one commit (scripts/preview.sh squash)" -m "The files are those of $tip.")
    if [ -n "${DRY_RUN:-}" ]; then
      echo "DRY_RUN: not pushing $commit over $tip"
      return 0
    fi
    if git -C "$dir" push --quiet --force-with-lease="gh-pages:$tip" origin "$commit:refs/heads/gh-pages"; then
      echo "Folded gh-pages history into one commit: $commit (was $tip)"
      return 0
    fi
    echo "gh-pages moved on (try $try); folding the new tip"
    sleep $((try * 2))
  done
  echo "Could not fold gh-pages history"
  return 1
}
