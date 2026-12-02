#!/usr/bin/env bash
set -euo pipefail

# Both commits have already been fetched. Compute a normal three-way merge without
# writing to the worktree or running anything from the incoming revision.
base=${1:?base commit required}
upstream=${2:?upstream commit required}
if git merge-base --is-ancestor "$upstream" "$base"; then
  git rev-parse "$base"
  exit 0
fi

if ! tree=$(git merge-tree --write-tree "$base" "$upstream"); then
  printf 'Upstream merge failed:\n%s\n' "$tree" >&2
  exit 1
fi
# The candidate must pass the fork's existing checks and publication rules.
git diff --exit-code "$base" "$tree" -- .github/scamgram '.github/workflows/scamgram-*' >&2
git -c user.name='github-actions[bot]' -c user.email='41898282+github-actions[bot]@users.noreply.github.com' \
  commit-tree "$tree" -p "$base" -p "$upstream" -m "Merge morethanwords/tweb into ScamGram"
