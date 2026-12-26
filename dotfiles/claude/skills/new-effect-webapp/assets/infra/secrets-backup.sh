#!/bin/sh
# Backs up the root .env (the only copy of the project's secrets, on the machine that deploys) as
# infra/secrets.env.enc, which is committed: AES-256-CBC, key from PBKDF2-SHA256 with 600 000
# iterations and a random salt, base64. The passphrase is ALCHEMY_STATE_PASSPHRASE, read from the
# .env itself (keep a copy in the user's password manager, for restoring with secrets-restore.sh).
#
#   sh infra/secrets-backup.sh           encrypt .env into infra/secrets.env.enc
#   sh infra/secrets-backup.sh --check   exit 1 if the backup is missing or not the current .env
#
# SECRETS_ENV_FILE names another .env (default: the one at the repository root). Never prints a
# value: the passphrase reaches openssl through the environment, not argv.
set -eu

root=$(git rev-parse --show-toplevel)
env_file=${SECRETS_ENV_FILE:-$root/.env}
backup=$root/infra/secrets.env.enc

if [ ! -f "$env_file" ]; then
  echo "secrets backup: no .env at $env_file" >&2
  exit 1
fi

# The passphrase line, unquoted; the value stays in this process.
SECRETS_PASSPHRASE=$(sed -n 's/^ALCHEMY_STATE_PASSPHRASE=//p' "$env_file" | tail -n 1 |
  sed -E 's/^"(.*)"$/\1/; s/^'"'"'(.*)'"'"'$/\1/')

if [ -z "$SECRETS_PASSPHRASE" ]; then
  echo "secrets backup: ALCHEMY_STATE_PASSPHRASE is not in $env_file" >&2
  exit 1
fi

export SECRETS_PASSPHRASE

cipher="-aes-256-cbc -md sha256 -pbkdf2 -iter 600000 -a -A"

if [ "${1:-}" = "--check" ]; then
  [ -f "$backup" ] || exit 1

  # Decrypted into a private temporary file and compared without printing either.
  plain=$(mktemp)
  trap 'rm -f "$plain"' EXIT
  chmod 600 "$plain"

  # shellcheck disable=SC2086
  openssl enc -d $cipher -pass env:SECRETS_PASSPHRASE -in "$backup" -out "$plain" 2>/dev/null ||
    exit 1

  cmp -s "$plain" "$env_file"
  exit $?
fi

staging=$(mktemp "$backup.XXXXXX")
trap 'rm -f "$staging"' EXIT

# shellcheck disable=SC2086
openssl enc -e $cipher -salt -pass env:SECRETS_PASSPHRASE -in "$env_file" -out "$staging"

chmod 644 "$staging"
mv "$staging" "$backup"
trap - EXIT

echo "secrets backup: wrote infra/secrets.env.enc (commit it)"
