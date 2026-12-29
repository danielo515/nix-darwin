# Scaffold

Starter: [stack-effect](https://stack-effect.lloydrichards.dev) (CLI `npx stack-effect`, siempre la última: `npx -y stack-effect@latest`). Genera un workspace pnpm + vite-plus con TypeScript 7, oxlint, oxfmt y vitest, y escribe
`stack.effect.json` con esa selección. En voice-inbox:

- `e645c2c` «initial commit»: solo el workspace (`workspace-agents-md`).
- `3737ff3`: `stack-effect add` de `apps/server` (HTTP API), `packages/domain` y `packages/db`.
- `0d04279`: anti-slop con todos los conjuntos y **adelgazado**: fuera los endpoints demo
  `hello`, `HelloRateLimit`, `DocumentedApi`, CORS y `IDLE_TIMEOUT`; `/health` responde `ok`;
  `HOST` por defecto `127.0.0.1`, `Config.Port`; la base de datos empaqueta sus migraciones.

## 1. Crear

Desde el directorio padre (o `.` si el destino ya existe y está vacío salvo `.git`):

```sh
npx -y stack-effect@latest create <nombre> \
  --target workspace/<nombre>:workspace-agents-md \
  [--target server/server:server-http-api] \
  [--target package-db/db:package-db-sqlite] \
  --runtime node --package-manager pnpm --typescript 7 --no-git --yes
```

- `--dry-run` primero si dudas de qué genera un target. Lista targets y módulos con
  `npx -y stack-effect@latest schema` (JSON; `catalog.targets[].kind` y `.modules[].id`).
- `server` arrastra `packages/domain` y su contrato automáticamente. Comprobado: workspace + `server-http-api`. Cualquier otra combinación, pásala antes por `--dry-run`.
- Targets frecuentes: `server/<n>:server-http-api`, `cli/<n>:cli-command-hello`,
  `package/<n>:package-library`, `package-db/<n>:package-db-sqlite|package-db-postgres`,
  `package-ai/<n>:package-ai-core`, `client-react/<n>:...`, `cloudflare-worker/<n>:cloudflare-worker-http`.
  Para Cloudflare con Alchemy existe el módulo de workspace `alchemy-cloudflare`.
- `--no-git` y luego `git init -b main` a mano, para que el primer commit sea «initial commit» con
  el scaffold tal cual (sirve de base para `integrity`).
- stack-effect instala dependencias y ejecuta lint y format al final. `vp` es local
  (devDependency `vite-plus`); no hace falta el binario global.

Tras crear, **sube todo a las últimas** (ver [versions.md](versions.md)): compara lo que generó
stack-effect con `sh scripts/resolve-versions.sh`, aplica con `pnpm up -r --latest <paquetes>` (todas
las `@effect/*` y `effect` a la misma versión), reinstala y verifica. Revisa también `overrides` (`package.json`/`pnpm-workspace.yaml`), `packageManager` y
`allowBuilds`. Fallos conocidos y arreglos en [versions.md](versions.md). Si algo rompe, sigue la regla
de SKILL.md (arreglar o bajar solo esa pieza y avisar).

Después: `git init -b main`, `git add -A && git commit -m "initial commit"`. Inmediatamente después,
siempre, el dev shell ([dev-env.md](dev-env.md)): `flake.nix` + `.envrc` (direnv, nunca carga
`.env`), sin `.nvmrc` (Node 24 es el mínimo de `engines`); `git add flake.nix`, `nix flake lock`,
`nix flake check` y commit «dev: Nix dev shell». Desde aquí, los comandos van dentro de
`nix develop -c` (o con direnv).

## 2. Adelgazar

Objetivo: que no quede código de demostración que nadie pidió.

- **Servidor HTTP**: copia `assets/server-slim/` sobre el proyecto (si la app no se llama
  `server`, ajusta rutas) y borra `apps/<app>/src/api/{Hello,HelloRateLimit,DocumentedApi}.ts`.
  Deja `/health` (lo usan el updater y los tests) y separa `ApiRouter.ts` del entry point para
  poder testear sin red. Si la versión de stack-effect genera otros ficheros, aplica la misma
  intención en vez de copiar a ciegas.
- **Otros targets**: quita comandos/endpoints/UI de ejemplo (`hello`, todos, chat demo) que no
  sean del proyecto; conserva la fontanería (Layers, config, scripts).
- Revisa `.env.example` de cada app: solo variables que existan.
- `@effect-diagnostics-next-line ... :off` y `oxlint-disable` necesitan razón tras ` -- `.

## 3. Tests

- `.docs/agents/testing.md` (de stack-effect): en el primer test de un paquete, añade
  `"test": "vitest run"` a su `package.json`. La raíz ejecuta `vp run -r test`.
- Incluye `test/**/*` en el `tsconfig.json` del paquete para que `type-check` y el lint los cubran.
- Tests en `test/*.test.ts`, con `vitest` (`describe/it/expect`) y `Effect.runPromise` o
  `HttpRouter.toWebHandler` (ver `assets/server-slim/apps/server/test/Health.test.ts`). Nada de
  mocks de módulos, sleeps fijos ni reintentos: lo prohíben landmines/anti-slop.
- Un paquete puede tener su `vitest.config.ts` (p. ej. `globalSetup`); el de la raíz define
  exclusiones y coverage v8.

## 4. Formato

Añade a `ignorePatterns` de `.oxfmtrc.jsonc`: `**/.alchemy/**`, `.references/**`,
`tools/oxlint/anti-slop/**` (y `tools/oxlint/oxlint-plugin-jev/**` si hay Jev), `pnpm-lock.yaml`.
Ejecuta `pnpm run format` una vez tras copiar plantillas.

## 5. Base de serie (según la entrevista)

Base de serie, siempre: el dev shell de Nix (arriba). Después, según la entrevista, en este orden,
cada bloque con su commit y `pnpm run check` en verde:

1. **Convenciones** ([conventions.md](conventions.md)): `scripts/english-check.ts`,
   scripts en `package.json` y dentro de `check`; `tsconfig.infra.json` si hay scripts o
   `alchemy.run.ts` en la raíz; `AGENTS.md` desde `assets/docs/AGENTS.md`.
2. **Worker** (Cloudflare): `SecurityHeaders.ts` + `ResponseHeaders.ts` (middleware global),
   `/api/health` y `/api/version` (`Version.ts` en `packages/domain`,
   `scripts/build-info.ts` y `scripts/write-build-info.ts`, que el `build` raíz ejecuta primero).
3. **Infra** ([infra-alchemy.md](infra-alchemy.md)): `alchemy.run.ts` por stages +
   `scripts/stage-entry.ts`; `pnpm run dev` levanta el stage local.
4. **Auth y login de test** ([security.md](security.md)): `apps/worker/src/testing/`,
   `main.test-entry.ts`, marcador, `scripts/scan-bundle.ts` (+ `esbuild`), regla de lint.
5. **e2e** ([e2e.md](e2e.md)): `playwright.config.ts`, `e2e/` y un primer test real (p. ej.
   cabeceras + `/api/version` + un comportamiento) que pase en WebKit y Chromium.
6. **Versión y actualización** ([updates.md](updates.md), con UI): antes, las piezas del kit y el armazón
   que llena el `main` ([lists.md](lists.md), «Piezas»), que el aviso necesita; después, sus
   plantillas, la sección en Ajustes, el aviso, el service worker si lo hay, su montaje en la entrada y
   sus tests, terminados aquí. No se deja para después: los dispositivos que instalen una versión sin esto no se enteran de las
   siguientes.
7. **Listas** ([lists.md](lists.md)): con API, `Page.ts` y `Page.test.ts` en `packages/domain`; con UI,
   `ListWindow.ts`, y el botón de volver arriba en el armazón (y en la pestaña actual) aunque aún no haya
   listas largas: vale para cualquier página larga; el inventario en
   `.docs/development/architecture.md`.
   Las listas que ya pinte el scaffold nacen cortadas; si no hay ninguna, `test.fixme`, y se cierra
   con la primera.
8. **Comportamientos** ([e2e.md](e2e.md), con UI): `.docs/product/behaviors.md` y
   `scripts/behaviors-check.ts`, dentro de `check`. Exige las filas de los pasos 6 y 7, tres en total.
9. **CI/CD y ramas** ([release.md](release.md), [branches.md](branches.md)): workflows, scripts de
   ramas y secretos, `pin-actions.sh`.
10. **Docs** ([agents-docs.md](agents-docs.md)): guías de `.docs/development/`.

Sin login de test, sin e2e o sin Cloudflare, se omiten los pasos correspondientes y sus
`__IF_…__` en los workflows. Sin e2e, los pasos 6-8 siguen, con tests de Vitest.

## 6. Commits

Haz commits pequeños y con sentido, como voice-inbox: «initial commit» (stack-effect tal cual),
«Add <targets> from stack-effect», «Install anti-slop … and slim the scaffold», «dev: Nix dev
shell», «checks: english», «worker: security headers and version», «infra: Alchemy
stages», «e2e: Playwright against the local stage», «web: version section and updates», «web: long
lists in parts», «checks: behaviours», «ci: PR checks, deploy and branch cleanup»,
«docs: agent rules and guides». Mensajes en inglés. Sin push.
