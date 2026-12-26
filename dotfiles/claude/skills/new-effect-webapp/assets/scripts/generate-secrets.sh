#!/usr/bin/env bash
# Generates the project's random secrets straight into a GitHub Environment; no value is printed.
#
#   scripts/generate-secrets.sh <environment> [--rotate NAME]... [--dry-run]
#
# Template: list the random secrets in RANDOM_SECRETS (base64) and URL_SAFE_SECRETS (for links).
# - Each value comes from openssl and is piped into `gh secret set`: never echoed, never kept.
# - A secret that already exists in the Environment is kept, so the script can run again safely.
#   `--rotate NAME` replaces it. ALCHEMY_STATE_PASSPHRASE is never rotated: the state encrypted
#   with it would become unreadable. GitHub never shows a secret again.
# - ALCHEMY_STATE_PASSPHRASE is also written to .secrets/<environment>-alchemy-passphrase.txt
#   (git-ignored, mode 600): copy it to your password manager, then delete the file.
# - User-supplied secrets (the provider token and account id, third-party API keys) and the
#   variables are added by hand; this script does not touch them.
# Needs gh (signed in) and openssl. Run it only with the user's explicit yes.
set -euo pipefail
umask 077

RANDOM_SECRETS=(ALCHEMY_STATE_PASSPHRASE SESSION_SECRET)
URL_SAFE_SECRETS=(ADMIN_BOOTSTRAP_TOKEN)

usage() {
  sed -n '2,4p' "$0" | sed 's/^# \{0,1\}//'
  exit 64
}

environment="${1:-}"
case "$environment" in '' | -*) usage ;; esac
shift

dry_run=false
rotate=()
while (($# > 0)); do
  case "$1" in
    --dry-run) dry_run=true ;;
    --rotate)
      [[ $# -ge 2 ]] || usage
      rotate+=("$2")
      shift
      ;;
    *) usage ;;
  esac
  shift
done

all=("${RANDOM_SECRETS[@]}" "${URL_SAFE_SECRETS[@]}")
contains() {
  local needle="$1" item
  shift
  for item in "$@"; do [[ "$item" == "$needle" ]] && return 0; done
  return 1
}

for name in "${rotate[@]+"${rotate[@]}"}"; do
  if [[ "$name" == ALCHEMY_STATE_PASSPHRASE ]]; then
    echo "ALCHEMY_STATE_PASSPHRASE is never rotated here: the Alchemy state encrypted with it would be lost." >&2
    exit 1
  fi
  contains "$name" "${all[@]}" || { echo "Unknown secret to rotate: $name" >&2; exit 64; }
done

command -v gh >/dev/null || { echo "gh (GitHub CLI) is required." >&2; exit 1; }
command -v openssl >/dev/null || { echo "openssl is required." >&2; exit 1; }
gh auth status >/dev/null 2>&1 || { echo "gh is not signed in: run gh auth login." >&2; exit 1; }

root="$(git rev-parse --show-toplevel)"
repo="$(gh repo view --json nameWithOwner --jq .nameWithOwner)"
echo "Repository: $repo · Environment: $environment$([[ $dry_run == true ]] && echo ' (dry run)')"

if [[ $dry_run == false ]]; then
  gh api --silent -X PUT "repos/$repo/environments/$environment"
fi

# A failure to list must stop the script: an empty list would overwrite every secret.
existing="$(gh api "repos/$repo/environments/$environment/secrets" --paginate --jq '.secrets[].name' 2>/dev/null)" ||
  { [[ $dry_run == true ]] && existing="" || { echo "Cannot list the Environment's secrets." >&2; exit 1; }; }

generate() { # $1: base64 | url
  if [[ "$1" == url ]]; then
    openssl rand -base64 32 | tr '+/' '-_' | tr -d '=\n'
  else
    openssl rand -base64 32 | tr -d '\n'
  fi
}

written=()
for name in "${all[@]}"; do
  kind=base64
  contains "$name" "${URL_SAFE_SECRETS[@]}" && kind=url
  if grep -qx "$name" <<<"$existing" && ! contains "$name" "${rotate[@]+"${rotate[@]}"}"; then
    echo "keep     $name (already set)"
    continue
  fi
  if [[ $dry_run == true ]]; then
    echo "would set $name"
    continue
  fi
  if [[ "$name" == ALCHEMY_STATE_PASSPHRASE ]]; then
    mkdir -p "$root/.secrets"
    copy="$root/.secrets/$environment-alchemy-passphrase.txt"
    generate "$kind" >"$copy"
    gh secret set "$name" --env "$environment" --repo "$repo" <"$copy" || { rm -f "$copy"; exit 1; }
    written+=("$copy")
  else
    generate "$kind" | gh secret set "$name" --env "$environment" --repo "$repo"
  fi
  echo "set      $name"
done

for file in "${written[@]+"${written[@]}"}"; do
  echo "Wrote $file (mode 600): move it to your password manager, then delete it."
done
