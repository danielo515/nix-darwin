# Entorno de desarrollo: Nix dev shell

**De serie, siempre** (decisión del usuario; no se pregunta): `flake.nix` + `.envrc`, sin `.nvmrc`.
Mismas herramientas en cada máquina y para los agentes. Si en la máquina no hay Nix, se crean igual
y se avisa en el informe final (el fallback de los hooks y la guía cubren trabajar sin Nix).

## Ficheros

- `flake.nix` (`assets/nix/flake.nix`): Node 24 (`nodejs_24`), el pnpm exacto de
  `packageManager` (binario oficial verificado por sha256, porque nixpkgs va por detrás), git, gh,
  openssl, shellcheck, jq y lo que el proyecto necesite. `nix flake check` falla, y entrar en la
  shell avisa, si `packageManager` y el pnpm fijado divergen.
  - Rellena `__PNPM_VERSION__` y los cuatro hashes: `sh scripts/pnpm-release-hashes.sh <versión>`
    (ruta de la skill) imprime cada placeholder con su sha256.
  - nixpkgs: fija una rama de release (macOS en `nixpkgs-<rel>-darwin`, Linux en `nixos-<rel>`).
    Si el usuario tiene un Mac Intel, la 26.05 es la última con `x86_64-darwin`.
  - `git add flake.nix` antes de `nix develop` (los flakes solo ven ficheros rastreados) y commitea
    `flake.lock`.
- `.envrc` (`assets/nix/envrc`): `use flake` con direnv; **nunca carga `.env`** (ni `dotenv` ni
  `dotenv_if_exists`: los secretos no entran en todas las shells; `.env` solo al comando que lo
  necesita). Pide al usuario `direnv allow` (es su decisión).
- `.gitignore`: `result`, `result-*`, `.direnv/`.
- Hooks: `.githooks/lib/node-env.sh` (`assets/githooks/lib/`) usa la Node de la shell; si no está
  dentro y hay Nix, re-ejecuta el hook en `nix develop`; si no (máquina sin Nix), nvm o el PATH; y
  exige Node ≥ 24.
  `HOOK_NIX=off` salta el paso de Nix.
- CI no usa Nix: `actions/setup-node` con `node-version: "24"` y `pnpm/action-setup` (lee
  `packageManager`).
- Los navegadores de Playwright no vienen de Nix: `pnpm exec playwright install`.

## Documentación

`.docs/development/dev-environment.md` (direnv, sin direnv, sin Nix, cómo actualizar los pins) y
primera línea de AGENTS.md: «ejecuta los comandos dentro del dev shell de Nix».

## Verificación

`nix flake check` (comprueba también que `packageManager` y el pnpm fijado coinciden) y
`nix develop -c pnpm run check`; `flake.lock` commiteado.

## Sandbox de agentes

Bajo el sandbox de Claude Code/bb, `nix develop` necesita el socket del daemon de Nix
(`/nix/var/nix/daemon-socket/socket`) y escribir en `$TMPDIR`; `alchemy dev` y Playwright usan
directorios temporales propios (ver [e2e.md](e2e.md)). Si algo falla con «Operation not permitted»
es el sandbox, no el proyecto: no lo «arregles» en el repo.
