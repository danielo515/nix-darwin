#!/bin/sh
# Resuelve al vuelo la última versión estable de cada pieza. Solo lee (npm view, git ls-remote);
# no instala nada ni necesita credenciales. Uso: sh resolve-versions.sh
set -eu

npm_latest() { # dist-tag latest (nunca beta/rc/next salvo que latest lo sea, como alchemy)
  npm view "$1" dist-tags.latest 2>/dev/null || echo "NO-ENCONTRADO"
}

for p in stack-effect effect typescript @effect/tsgo tsrs oxlint @oxlint/plugins oxfmt \
  vite-plus vitest @interfere/landmines eslint-plugin-ai-guard @typescript-eslint/parser \
  oxlint-plugin-effect @enfect/oxlint alchemy @alchemy.run/cloudflare @livestore/livestore @livestore/adapter-web @livestore/react @livestore/sync-cf \
  @typescript/typescript6 @playwright/test esbuild @simplewebauthn/server @simplewebauthn/browser pnpm; do
  printf '%-28s %s\n' "$p" "$(npm_latest "$p")"
done

printf '%-28s %s\n' "anti-slop (main)" \
  "$(git ls-remote https://github.com/K-Mistele/anti-slop refs/heads/main | cut -c1-40)"
