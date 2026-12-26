#!/usr/bin/env bash
# Tests scripts/delete-merged-branches.sh against a throwaway repository with a bare "origin".
#
#   scripts/delete-merged-branches.test.sh
#
# Builds merged, unmerged, already merged, just created, protected and open-PR branches, pushes
# one merge to main, then checks --dry-run (deletes nothing) and a real run (deletes only the
# branches that push merged). Needs only git and bash; touches nothing outside a temp directory.
set -euo pipefail

# The protected list as the workflow passes it.
export PROTECTED_BRANCHES="staging integration"

script="$(cd "$(dirname "$0")" && pwd)/delete-merged-branches.sh"
tmp="$(mktemp -d "${TMPDIR:-/tmp}/delete-merged-branches.XXXXXX")"
trap 'rm -rf "$tmp"' EXIT

failures=0
pass() { echo "ok   $1"; }
fail() {
  echo "FAIL $1"
  failures=$((failures + 1))
}
expect_contains() {
  if grep -qF -- "$2" <<<"$1"; then pass "$3"; else fail "$3 (no \"$2\" in output)"; fi
}
expect_not_contains() {
  if grep -qF -- "$2" <<<"$1"; then fail "$3 (unexpected \"$2\")"; else pass "$3"; fi
}

export GIT_AUTHOR_NAME=test GIT_AUTHOR_EMAIL=test@example.invalid
export GIT_COMMITTER_NAME=test GIT_COMMITTER_EMAIL=test@example.invalid
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1

git init --quiet --bare --initial-branch=main "$tmp/origin.git"
git clone --quiet "$tmp/origin.git" "$tmp/work" 2>/dev/null
cd "$tmp/work"

commit() {
  echo "$1" >"$1.txt"
  git add "$1.txt"
  git commit --quiet -m "$1"
}

commit base
git checkout --quiet -b old-merged
commit old
git checkout --quiet main
git merge --quiet --no-ff -m "merge old-merged" old-merged
git push --quiet origin main old-merged
before="$(git rev-parse HEAD)"

# Branches that exist on origin before the push under test.
git branch fresh main # just created from main, no commits of its own
git checkout --quiet -b feature main
commit feature
git checkout --quiet -b fast-forward main
commit ff
git checkout --quiet -b unmerged main
commit unmerged
git checkout --quiet -b with-pr main
commit with-pr
git checkout --quiet -b pr-base main # the base of a stacked open PR
commit pr-base
git checkout --quiet -b staging main
commit staging
git checkout --quiet main
git push --quiet origin fresh feature fast-forward unmerged with-pr pr-base staging

# The push under test: merges feature, fast-forward, with-pr, pr-base and staging into main.
git merge --quiet --ff-only fast-forward
git merge --quiet --no-ff -m "merge feature" feature
git merge --quiet --no-ff -m "merge with-pr" with-pr
git merge --quiet --no-ff -m "merge pr-base" pr-base
git merge --quiet --no-ff -m "merge staging" staging
git push --quiet origin main
after="$(git rev-parse HEAD)"
git fetch --quiet --prune origin

# Heads and bases of open PRs, as the workflow collects them.
printf 'with-pr\nmain\nstacked\npr-base\n' >"$tmp/open-prs.txt"
remote_branches() { git ls-remote --heads origin | sed 's|.*refs/heads/||' | sort | tr '\n' ' '; }
all_branches="$(remote_branches)"

out="$("$script" --before "$before" --after "$after" --open-prs-file "$tmp/open-prs.txt" --summary "$tmp/summary.md" --dry-run)"
expect_contains "$out" "Would delete \`feature\`" "dry run: a branch merged by this push would be deleted"
expect_contains "$out" "Would delete \`fast-forward\`" "dry run: a fast-forwarded branch would be deleted"
expect_contains "$out" "Skipped \`with-pr\`: it has an open PR" "dry run: an open PR's branch is skipped"
expect_contains "$out" "Skipped \`pr-base\`: it has an open PR" "dry run: an open PR's base branch is skipped"
expect_contains "$out" "Skipped \`staging\`: protected" "dry run: a protected branch is skipped"
expect_not_contains "$out" "\`fresh\`" "dry run: a branch just created from main is left alone"
expect_not_contains "$out" "\`old-merged\`" "dry run: a branch merged by an earlier push is left alone"
expect_not_contains "$out" "\`unmerged\`" "dry run: an unmerged branch is left alone"
if [ "$(remote_branches)" = "$all_branches" ]; then pass "dry run: nothing deleted"; else fail "dry run: something was deleted"; fi
if grep -qF "Would delete \`feature\`" "$tmp/summary.md"; then pass "dry run: summary written"; else fail "dry run: summary written"; fi

out="$("$script" --before 0000000000000000000000000000000000000000 --after "$after")"
expect_contains "$out" "before is all zeros" "a push that creates main deletes nothing"
out="$("$script" --before 1234567890123456789012345678901234567890 --after "$after")"
expect_contains "$out" "is not in the history" "an unknown previous main deletes nothing"
if [ "$(remote_branches)" = "$all_branches" ]; then pass "edge cases: nothing deleted"; else fail "edge cases: something was deleted"; fi

"$script" --before "$before" --after "$after" --open-prs-file "$tmp/open-prs.txt" >/dev/null
expected="fresh main old-merged pr-base staging unmerged with-pr "
actual="$(remote_branches)"
if [ "$actual" = "$expected" ]; then
  pass "real run: only feature and fast-forward deleted"
else
  fail "real run: remote has \"$actual\", expected \"$expected\""
fi

if [ "$failures" -gt 0 ]; then
  echo "$failures failure(s)"
  exit 1
fi
echo "all passed"
