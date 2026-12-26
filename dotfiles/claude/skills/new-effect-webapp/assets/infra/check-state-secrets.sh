#!/bin/sh
# Fails when the committed Alchemy state could hold a secret in plaintext. GitGuardian skips
# infra/.alchemy/state/ (its sealed header is a false positive), so this is the check on those files.
# Run by .githooks/pre-commit and by CI; prints file names, never values.
#
# 1. A record that holds a sealed secret (`__sealed__`) must start with the sealed header.
# 2. No record may contain a known token prefix (Tailscale, GitHub, Anthropic, OpenAI, Slack, AWS,
#    private keys). Add the prefixes of the providers this project uses.
# 3. With a root .env (the machine that deploys), no record may contain the value of a secret in it.
#    Identifiers (keys ending in _ID, _URL or _FILE) are not secrets and are skipped.
# 4. The secrets backup (infra/secrets.env.enc) must be openssl ciphertext (base64 of "Salted__")
#    and, like the state, must not contain any value from .env.
set -eu

root=$(git rev-parse --show-toplevel)
state=$root/infra/.alchemy/state
backup=$root/infra/secrets.env.enc
failed=0

if [ -f "$backup" ] && ! head -c 10 "$backup" | grep -q '^U2FsdGVkX1'; then
  echo "state check: infra/secrets.env.enc is not openssl ciphertext" >&2
  failed=1
fi

if [ -d "$state" ]; then
  for file in $(find "$state" -type f -name '*.json'); do
    name=${file#"$root"/}

    if grep -q '"__sealed__"' "$file" && ! head -n 1 "$file" | grep -q '^alchemy:sealed:'; then
      echo "state check: $name holds __sealed__ values but has no sealed header" >&2
      failed=1
    fi

    if grep -Eq 'tskey-|github_pat_|gh[pousr]_[A-Za-z0-9]{20}|sk-ant-|sk-proj-|xox[abposr]-|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY' "$file"; then
      echo "state check: $name contains a token prefix in plaintext" >&2
      failed=1
    fi
  done
fi

if [ -f "$root/.env" ] && { [ -d "$state" ] || [ -f "$backup" ]; }; then
  # Values only go to grep through a private temporary file, never to the output.
  values=$(mktemp)
  trap 'rm -f "$values"' EXIT
  chmod 600 "$values"

  grep -E '^[A-Z0-9_]+=' "$root/.env" | grep -Ev '^[A-Z0-9_]+_(ID|URL|FILE)=' |
    sed -E 's/^[A-Z0-9_]+=//; s/^"(.*)"$/\1/; s/^'"'"'(.*)'"'"'$/\1/' |
    awk 'length($0) >= 12' >"$values"

  if [ -s "$values" ]; then
    targets=""
    [ -d "$state" ] && targets="$state"
    [ -f "$backup" ] && targets="$targets $backup"
    # shellcheck disable=SC2086
    leaked=$(grep -rlF -f "$values" $targets || true)

    for file in $leaked; do
      echo "state check: ${file#"$root"/} contains a value from .env" >&2
      failed=1
    done
  fi
fi

if [ $failed -ne 0 ]; then
  echo "state check: do not commit this state; see infra/README.md" >&2
fi

exit $failed
