#!/bin/sh
# Restores the root .env from infra/secrets.env.enc (see infra/secrets-backup.sh).
#
#   sh infra/secrets-restore.sh [output]   default output: .env at the repository root
#
# The passphrase is ALCHEMY_STATE_PASSPHRASE (kept in the user's password manager): taken from
# SECRETS_PASSPHRASE if set, otherwise asked for without echo. An existing output is only replaced
# after confirming (or with SECRETS_RESTORE_FORCE=1). The result has mode 600. Never prints a value.
set -eu

root=$(git rev-parse --show-toplevel)
backup=$root/infra/secrets.env.enc
output=${1:-$root/.env}

if [ ! -f "$backup" ]; then
  echo "secrets restore: no backup at infra/secrets.env.enc" >&2
  exit 1
fi

if [ -z "${SECRETS_PASSPHRASE:-}" ]; then
  if ! { : </dev/tty; } 2>/dev/null; then
    echo "secrets restore: no terminal to ask the passphrase on; set SECRETS_PASSPHRASE" >&2
    exit 1
  fi

  printf 'Passphrase (ALCHEMY_STATE_PASSPHRASE): ' >/dev/tty
  stty -echo </dev/tty
  trap 'stty echo </dev/tty' EXIT
  IFS= read -r SECRETS_PASSPHRASE </dev/tty
  stty echo </dev/tty
  trap - EXIT
  printf '\n' >/dev/tty
fi

export SECRETS_PASSPHRASE

if [ -e "$output" ] && [ "${SECRETS_RESTORE_FORCE:-}" != 1 ]; then
  if ! { : </dev/tty; } 2>/dev/null; then
    echo "secrets restore: $output exists; set SECRETS_RESTORE_FORCE=1 to replace it" >&2
    exit 1
  fi

  printf '%s exists. Replace it? [y/N] ' "$output" >/dev/tty
  IFS= read -r answer </dev/tty

  case $answer in
    y | Y | yes | si | sí) ;;
    *)
      echo "secrets restore: left $output as it was" >&2
      exit 1
      ;;
  esac
fi

# Decrypted next to the output with mode 600 from the start, then moved into place.
umask 077
staging=$(mktemp "$output.XXXXXX")
trap 'rm -f "$staging"' EXIT

if ! openssl enc -d -aes-256-cbc -md sha256 -pbkdf2 -iter 600000 -a -A \
  -pass env:SECRETS_PASSPHRASE -in "$backup" -out "$staging" 2>/dev/null; then
  echo "secrets restore: could not decrypt (wrong passphrase?)" >&2
  exit 1
fi

chmod 600 "$staging"
mv "$staging" "$output"
trap - EXIT

echo "secrets restore: wrote $output (mode 600)"
