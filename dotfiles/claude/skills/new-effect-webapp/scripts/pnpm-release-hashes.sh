#!/bin/sh
# Prints the sha256 of the four official pnpm release binaries that assets/nix/flake.nix pins,
# as `__PLACEHOLDER__ <sha256>` lines. Only downloads (no install, no credentials).
# Uso: sh pnpm-release-hashes.sh <version>   (la de `packageManager`, p. ej. 12.30.1)
set -eu
version="${1:?uso: sh pnpm-release-hashes.sh <version>}"
base="https://github.com/pnpm/pnpm/releases/download/v$version"
tmp=$(mktemp -d "${TMPDIR:-/tmp}/pnpm-hashes.XXXXXX")
trap 'rm -rf "$tmp"' EXIT
for asset in darwin-arm64 darwin-x64 linux-arm64-musl linux-x64-musl; do
  curl --fail --silent --show-error --location --output "$tmp/$asset.tar.gz" "$base/pnpm-$asset.tar.gz"
  sum=$(shasum -a 256 "$tmp/$asset.tar.gz" 2>/dev/null || sha256sum "$tmp/$asset.tar.gz")
  placeholder="__PNPM_SHA256_$(printf '%s' "$asset" | tr 'a-z-' 'A-Z_')__"
  printf '%s %s\n' "$placeholder" "${sum%% *}"
done
