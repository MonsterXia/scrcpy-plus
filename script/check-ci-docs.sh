#!/usr/bin/env bash
set -euo pipefail

# Keep both paths of a rename and preserve every byte of Git filenames.
paths=$(mktemp)
trap 'rm -f -- "$paths"' EXIT
if ! git diff --no-renames --name-only -z "$1" -- > "$paths"; then
  echo "Comparison unavailable; running normal CI."
  exit 0
fi
[[ -s "$paths" ]] || exit 0

while IFS= read -r -d '' path; do
  case "$path" in
    AGENTS.md|CHANGELOG.md|README.md|README_ZH.md|RUNBOOK.md) ;;
    docs/*.md|docs/*.png|docs/*.jpg|docs/*.jpeg|docs/*.gif|docs/*.webp) ;;
    .agents/skills/scrcpy-plus-project/*.md) ;;
    *) exit 0 ;;
  esac
done < "$paths"

# Check new conflict markers and whitespace errors, allowing Markdown hard breaks.
git -c core.whitespace=-blank-at-eol diff --check "$1" --
echo 'docs_only=true' >> "$GITHUB_OUTPUT"
echo "Documentation-only changes passed git diff --check."
