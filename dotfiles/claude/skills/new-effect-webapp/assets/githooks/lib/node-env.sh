# shellcheck shell=sh
# Sourced by the git hooks: put Node 24 or newer on PATH (the hooks run .ts files natively), or stop.
#
# 1. Inside the Nix dev shell (direnv or `nix develop`), use its Node.
# 2. Otherwise, if Nix is installed and the repo has flake.nix, run the hook again inside
#    `nix develop`. HOOK_NIX=off skips this step; the Node check below still applies.
# 3. Otherwise (a machine without Nix) use nvm's Node 24 when nvm is installed, else the node on PATH.

repo_root=$(git rev-parse --show-toplevel)

if [ -z "${IN_NIX_SHELL:-}" ] && [ -z "${HOOK_NIX:-}" ] && [ -f "$repo_root/flake.nix" ] &&
  command -v nix >/dev/null 2>&1; then
  HOOK_NIX=entered exec nix --extra-experimental-features 'nix-command flakes' \
    develop "$repo_root" --command "$0" "$@"
fi

if [ -z "${IN_NIX_SHELL:-}" ] && [ -s "${NVM_DIR:-$HOME/.nvm}/nvm.sh" ]; then
  # shellcheck source=/dev/null
  . "${NVM_DIR:-$HOME/.nvm}/nvm.sh" >/dev/null 2>&1
  nvm use 24 >/dev/null 2>&1
fi

hook_node_major=$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)
if [ "${hook_node_major:-0}" -lt 24 ]; then
  echo "git hook: Node 24 or newer is required, found $(node -v 2>/dev/null || echo 'no node')." >&2
  echo "Enter the dev shell (direnv allow, or nix develop) or install Node 24, then try again." >&2
  exit 1
fi
unset hook_node_major repo_root
