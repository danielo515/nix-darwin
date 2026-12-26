#!/bin/sh
# Sustituye `uses: owner/repo@LATEST` por `owner/repo@<SHA> # <tag>` con el último tag semver
# estable (vX.Y.Z, sin prereleases) de cada acción. Sin credenciales: usa git ls-remote.
# Uso: sh pin-actions.sh .github/workflows/*.yml
set -eu
for file in "$@"; do
  for repo in $(grep -o 'uses: [^@ ]*@LATEST' "$file" | sed 's/uses: //; s/@LATEST//' | sort -u); do
    refs=$(git ls-remote --tags "https://github.com/$repo.git")
    tag=$(printf '%s\n' "$refs" | sed -n 's|.*refs/tags/\(v\{0,1\}[0-9][0-9]*\.[0-9][0-9]*\.[0-9][0-9]*\)\(\^{}\)\{0,1\}$|\1|p' |
      sort -uV | tail -1)
    [ -n "$tag" ] || { echo "sin tag semver para $repo" >&2; exit 1; }
    sha=$(printf '%s\n' "$refs" | awk -v t="refs/tags/$tag^{}" '$2==t{print $1}')
    [ -n "$sha" ] || sha=$(printf '%s\n' "$refs" | awk -v t="refs/tags/$tag" '$2==t{print $1}')
    sed -i.bak "s|uses: $repo@LATEST|uses: $repo@$sha # $tag|" "$file" && rm "$file.bak"
    echo "$repo -> $tag ($sha)"
  done
done
