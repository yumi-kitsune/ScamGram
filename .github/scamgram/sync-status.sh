#!/usr/bin/env bash
set -euo pipefail

case "$*" in
  read|'write true'|'write false') ;;
  *) echo "Usage: sync-status.sh read | write true | write false" >&2; exit 2 ;;
esac

# The deployed client can read this branch even when master cannot be updated.
branch=scamgram-sync-status
file="repos/${GITHUB_REPOSITORY:?}/contents/status.json"
snapshot=$(gh api "$file?ref=$branch" --jq '
  .sha + " " + (.content | @base64d | fromjson | .paused | select(type == "boolean") | tostring)')
read -r sha paused <<< "$snapshot"
if [[ ! $sha =~ ^[0-9a-f]{40}$ || ( $paused != true && $paused != false ) ]]; then
  echo "Invalid upstream sync status on $branch" >&2
  exit 1
fi

if [[ $1 == read ]]; then
  printf '%s\n' "$paused"
elif [[ $paused != "$2" ]]; then
  content=$(printf '{"paused":%s}\n' "$2" | base64)
  # Require the exact blob we just read; a concurrent status change must not be overwritten.
  gh api --method PUT "$file" -f branch="$branch" -f sha="$sha" -f content="$content" \
    -f message="Set upstream sync pause to $2" --silent
fi
