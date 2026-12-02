#!/usr/bin/env bash
# Exercise the production merge helper using only disposable local repositories.
set -euo pipefail
merge_script=$(cd "$(dirname "$0")" && pwd)/merge-upstream.sh
temp_root=$(cd "${TMPDIR:-/tmp}" && pwd -P)
work=$(mktemp -d "$temp_root/scamgram-merge.XXXXXXXX")
[[ $(cd "$work" && pwd -P) == "$temp_root"/scamgram-merge.* ]]
trap 'cd "$temp_root" && rm -rf -- "$work"' EXIT
export GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null
git init -q --bare "$work/remote.git"
git init -q -b fork "$work/checkout"
cd "$work/checkout"
git config user.name 'Sync fixture'
git config user.email 'fixture@example.invalid'

commit_file() {
  mkdir -p "$(dirname "$1")"
  printf '%s\n' "$2" > "$1"
  git add -- "$1"
  git commit -qm "$2"
}

commit_file shared.txt original
commit_file .github/workflows/upstream.yml original-workflow
common=$(git rev-parse HEAD)
commit_file fork.txt fork-feature
fork=$(git rev-parse HEAD)
git checkout -qb upstream "$common"
commit_file shared.txt upstream-feature
commit_file .github/workflows/upstream.yml upstream-workflow-change
upstream=$(git rev-parse HEAD)
git checkout -q fork

candidate=$(bash "$merge_script" "$fork" "$upstream")
[[ $(git show -s --format=%P "$candidate") == "$fork $upstream" ]]
[[ $(git show "$candidate:fork.txt") == fork-feature ]]
[[ $(git show "$candidate:shared.txt") == upstream-feature ]]
[[ $(git show "$candidate:.github/workflows/upstream.yml") == upstream-workflow-change ]]
[[ $(bash "$merge_script" "$candidate" "$upstream") == "$candidate" ]]
[[ $(git rev-parse HEAD) == "$fork" && -z $(git status --porcelain) ]]

git push -q "$work/remote.git" "$fork:refs/heads/master"
commit_file shared.txt fork-side-change
raced=$(git rev-parse HEAD)
if bash "$merge_script" "$raced" "$upstream"; then
  echo 'Unexpectedly merged conflicting edits' >&2; exit 1
fi
[[ $(git rev-parse HEAD) == "$raced" && -z $(git status --porcelain) ]]
git push -q "$work/remote.git" "$raced:refs/heads/master"
if git push -q "$work/remote.git" "$candidate:refs/heads/master" 2>/dev/null; then
  echo 'Unexpectedly replaced a concurrent maintainer push' >&2; exit 1
fi
[[ $(git --git-dir="$work/remote.git" rev-parse refs/heads/master) == "$raced" ]]

git checkout -q upstream
commit_file later.txt later-upstream-change
later_candidate=$(bash "$merge_script" "$fork" "$(git rev-parse HEAD)")
[[ $(git rev-parse "$later_candidate^{tree}") != "$(git rev-parse "$candidate^{tree}")" ]]
for guarded in .github/scamgram/merge-upstream.sh .github/workflows/scamgram-pages.yml; do
  git checkout -q --detach "$upstream"
  commit_file "$guarded" overlapping-fork-infrastructure
  if bash "$merge_script" "$fork" "$(git rev-parse HEAD)"; then
    echo "Unexpectedly merged a change to $guarded" >&2; exit 1
  fi
done
printf 'Upstream sync Git scenarios passed.\n'
