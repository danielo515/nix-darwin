#!/usr/bin/env bash
# Deletes the remote branches that one push to main has just merged.
#
#   scripts/delete-merged-branches.sh --before SHA --after SHA [--remote NAME]
#       [--delete-with git|github] [--open-prs-file FILE] [--summary FILE] [--dry-run]
#
# Run by .github/workflows/delete-merged-branches.yml on every push to main, and by
# scripts/delete-merged-branches.test.sh against a throwaway repository.
# Template: copy to scripts/ with the test, `chmod +x` both.
#
# A branch is deleted only when its tip is an ancestor of the new main (--after) and was NOT an
# ancestor of the previous main (--before): it was merged by this push. A branch just created
# from main, with no commits of its own, was already contained in --before and is kept. When
# --before is all zeros (main was created) or is not in the local history, nothing is deleted.
#
# Never deleted: main, the branches in PROTECTED_BRANCHES (space-separated, e.g. the integration
# and staging branches; the workflow sets it) and any branch that is the head or the base of an
# open pull request (deleting a base ref would close the PR stacked on it). With --delete-with
# github (the workflow), open PRs come from the GitHub API and deletions go through it, using
# GH_TOKEN and GITHUB_REPOSITORY; with --delete-with git (the default), deletions are
# `git push <remote> --delete` and open PRs come from --open-prs-file (one name per line).
# Remote branches are read from refs/remotes/<remote>/, so fetch them first.
# `--dry-run` says what would be deleted and changes nothing.
set -euo pipefail

read -r -a extra_protected <<<"${PROTECTED_BRANCHES:-}"
PROTECTED=(main "${extra_protected[@]+"${extra_protected[@]}"}")

usage() {
  sed -n '2,5p' "$0" | sed 's/^# \{0,1\}//'
  exit 64
}

before=""
after=""
remote="origin"
delete_with="git"
open_prs_file=""
summary=""
dry_run=false

while [ $# -gt 0 ]; do
  case "$1" in
    --before) before="${2:?}"; shift 2 ;;
    --after) after="${2:?}"; shift 2 ;;
    --remote) remote="${2:?}"; shift 2 ;;
    --delete-with) delete_with="${2:?}"; shift 2 ;;
    --open-prs-file) open_prs_file="${2:?}"; shift 2 ;;
    --summary) summary="${2:?}"; shift 2 ;;
    --dry-run) dry_run=true; shift ;;
    *) usage ;;
  esac
done

[ -n "$before" ] && [ -n "$after" ] || usage
case "$delete_with" in git | github) ;; *) usage ;; esac

report() {
  echo "$1"
  if [ -n "$summary" ]; then echo "$1" >>"$summary"; fi
}

if [ -n "$summary" ]; then
  echo "## Branches merged into main" >>"$summary"
  echo >>"$summary"
fi

if [[ "$before" =~ ^0+$ ]]; then
  report "- Nothing to do: this push created main (before is all zeros)."
  exit 0
fi
if ! git cat-file -e "${before}^{commit}" 2>/dev/null; then
  report "- Nothing to do: the previous main ($before) is not in the history."
  exit 0
fi

open_prs=()
if [ "$delete_with" = github ]; then
  : "${GITHUB_REPOSITORY:?GITHUB_REPOSITORY is required with --delete-with github}"
  # A failure here stops the script: without the list of open PRs nothing is deleted.
  pr_heads="$(gh api --paginate "repos/$GITHUB_REPOSITORY/pulls?state=open&per_page=100" --jq '.[] | .head.ref, .base.ref')"
  while IFS= read -r line; do
    if [ -n "$line" ]; then open_prs+=("$line"); fi
  done <<<"$pr_heads"
elif [ -n "$open_prs_file" ]; then
  while IFS= read -r line || [ -n "$line" ]; do
    if [ -n "$line" ]; then open_prs+=("$line"); fi
  done <"$open_prs_file"
fi

contains() {
  local needle="$1"
  shift
  local item
  for item in "$@"; do
    if [ "$item" = "$needle" ]; then return 0; fi
  done
  return 1
}

delete_branch() {
  if [ "$delete_with" = github ]; then
    gh api -X DELETE "repos/$GITHUB_REPOSITORY/git/refs/heads/$1" >/dev/null
  else
    git push --quiet "$remote" --delete "$1"
  fi
}

deleted=0
errors=0
while IFS= read -r ref; do
  branch="${ref#"refs/remotes/$remote/"}"
  [ "$branch" = HEAD ] && continue
  tip="$(git rev-parse "$ref^{commit}")"

  git merge-base --is-ancestor "$tip" "$after" || continue
  if git merge-base --is-ancestor "$tip" "$before"; then continue; fi

  if contains "$branch" "${PROTECTED[@]}"; then
    report "- Skipped \`$branch\`: protected."
    continue
  fi
  if [ "${#open_prs[@]}" -gt 0 ] && contains "$branch" "${open_prs[@]}"; then
    report "- Skipped \`$branch\`: it has an open PR."
    continue
  fi

  if $dry_run; then
    report "- Would delete \`$branch\` (${tip:0:7}) (--dry-run)."
  elif delete_branch "$branch"; then
    report "- Deleted \`$branch\` (${tip:0:7})."
  else
    report "- Failed to delete \`$branch\`."
    errors=$((errors + 1))
    continue
  fi
  deleted=$((deleted + 1))
done < <(git for-each-ref --format='%(refname)' "refs/remotes/$remote/")

if [ "$deleted" -eq 0 ] && [ "$errors" -eq 0 ]; then
  report "- No branch to delete in this push."
fi
if [ "$errors" -gt 0 ]; then exit 1; fi
