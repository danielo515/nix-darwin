#!/bin/bash
# Installs the newest release of the app, run by __PROJECT__-update.timer.
#
# Accepts only a published release (no draft or prerelease) tagged vX.Y.Z, whose commit is on main
# and whose version is newer than the installed one; checks the tarball's SHA256 against the
# release manifest; installs it next to the current one, switches the `current` link and restarts.
# If the health check fails it switches back and remembers the version so it is not retried.
# The outcome goes to $STATE_DIR/status.json (something can show it).
set -euo pipefail

REPO=__OWNER__/__PROJECT__
APP_DIR=/opt/__PROJECT__
STATE_DIR=/var/lib/__PROJECT__-update
HEALTH_URL=http://127.0.0.1:__PORT__/health
API=https://api.github.com/repos/$REPO

: "${GITHUB_TOKEN:?set in /etc/__PROJECT__/updater.env}"

mkdir -p "$APP_DIR/releases" "$STATE_DIR"

status() {
  jq -n --arg result "$1" --arg message "$2" --arg installed "$(installed_version)" \
    --arg checkedAt "$(date -u +%FT%TZ)" \
    '{result: $result, message: $message, installed: $installed, checkedAt: $checkedAt}' \
    > "$STATE_DIR/status.json.tmp"
  mv "$STATE_DIR/status.json.tmp" "$STATE_DIR/status.json"
  echo "$1: $2"
}

installed_version() {
  cat "$APP_DIR/current/VERSION" 2>/dev/null || echo none
}

# GitHub API call; extra curl options (an Accept header, -o file) go after the path.
api() {
  local path=$1
  shift
  curl -fsSL --retry 3 --max-time 120 \
    -H "Authorization: Bearer $GITHUB_TOKEN" -H "X-GitHub-Api-Version: 2022-11-28" \
    "$@" "$API$path"
}

healthy() {
  for _ in $(seq 30); do
    if curl -fs --max-time 2 "$HEALTH_URL" >/dev/null; then
      return 0
    fi
    sleep 1
  done
  return 1
}

# Any unexpected failure still leaves a status.
trap 'status error "updater failed at line $LINENO"' ERR

if ! release=$(api /releases/latest); then
  status error "could not read the latest release"
  exit 1
fi

tag=$(jq -r .tag_name <<<"$release")
version=${tag#v}
installed=$(installed_version)

if [[ ! $tag =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  status rejected "latest release $tag is not a vX.Y.Z tag"
  exit 0
fi

if [[ $(jq -r '.draft or .prerelease' <<<"$release") != false ]]; then
  status rejected "latest release $tag is a draft or prerelease"
  exit 0
fi

if [[ $version == "$installed" ]]; then
  status current "$tag is installed"
  exit 0
fi

if [[ $installed != none && $(printf '%s\n%s\n' "$installed" "$version" | sort -V | tail -1) != "$version" ]]; then
  status rejected "$tag is older than the installed $installed"
  exit 0
fi

if [[ -e $STATE_DIR/failed-$version ]]; then
  status current "$tag failed its health check before; staying on $installed"
  exit 0
fi

# The tag's commit must be on main: `compare main...<tag>` is "behind" or "identical" then.
on_main=$(api "/compare/main...$tag" | jq -r .status)

if [[ $on_main != behind && $on_main != identical ]]; then
  status rejected "$tag is not on main ($on_main)"
  exit 0
fi

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

asset_url() {
  jq -r --arg name "$1" '.assets[] | select(.name == $name) | .url' <<<"$release"
}

manifest_url=$(asset_url manifest.json)

if [[ -z $manifest_url ]]; then
  status rejected "$tag has no manifest.json"
  exit 0
fi

api "${manifest_url#"$API"}" -H "Accept: application/octet-stream" -o "$work/manifest.json"
asset=$(jq -r .asset "$work/manifest.json")
sha256=$(jq -r .sha256 "$work/manifest.json")

if [[ $(jq -r .version "$work/manifest.json") != "$version" || ! $asset =~ ^__PROJECT__-[0-9.]+\.tar\.gz$ ]]; then
  status rejected "$tag: manifest does not match the release"
  exit 0
fi

tarball_url=$(asset_url "$asset")
api "${tarball_url#"$API"}" -H "Accept: application/octet-stream" -o "$work/$asset"

if [[ $(sha256sum "$work/$asset" | cut -d' ' -f1) != "$sha256" ]]; then
  status error "$tag: SHA256 of $asset does not match the manifest"
  exit 1
fi

target=$APP_DIR/releases/$version
rm -rf "$target"
mkdir -p "$target"
tar -xzf "$work/$asset" -C "$target" --no-same-owner
previous=$(readlink -f "$APP_DIR/current" || true)

# Switch atomically: a new link, renamed over the old one.
ln -sfn "$target" "$APP_DIR/current.new"
mv -T "$APP_DIR/current.new" "$APP_DIR/current"
systemctl restart __PROJECT__.service

if healthy; then
  status installed "installed $tag (was $installed)"
  # Keep the three newest releases.
  printf "%s\n" "$APP_DIR"/releases/* | sort -V | head -n -3 | xargs -r rm -rf
  exit 0
fi

touch "$STATE_DIR/failed-$version"
trap - ERR

if [[ -n $previous && -d $previous ]]; then
  ln -sfn "$previous" "$APP_DIR/current.new"
  mv -T "$APP_DIR/current.new" "$APP_DIR/current"
  systemctl restart __PROJECT__.service
  rm -rf "$target"

  if healthy; then
    status rolled-back "$tag failed its health check; back on $installed"
  else
    status error "$tag failed its health check, and $installed is not healthy after rolling back"
  fi
else
  status error "$tag failed its health check and there is no previous release"
fi

exit 1
