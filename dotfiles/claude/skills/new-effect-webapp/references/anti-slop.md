# Anti-slop, integrity, lint:diff y git hooks

Fuente: [K-Mistele/anti-slop](https://github.com/K-Mistele/anti-slop), último commit de `main` (resuélvelo con
`git ls-remote https://github.com/K-Mistele/anti-slop refs/heads/main`; apúntalo en `UPSTREAM.md`).
Es código **vendorizado**: el proyecto es dueño de las reglas.

## Instalar

1. Clona upstream en un directorio temporal propio (no dentro del proyecto) y fija el último commit de `main`:
   ```sh
   git clone -q https://github.com/K-Mistele/anti-slop.git <tmp>/anti-slop
   git -C <tmp>/anti-slop checkout -q <sha-resuelto>
   ```
   La guía completa está en `<tmp>/anti-slop/skills/install-anti-slop/SKILL.md`; síguela para lo
   que aquí no se cubra. Si upstream avanzó y quieres lo nuevo, usa su `references/update.md`.
2. Desde la raíz del proyecto: `node <tmp>/anti-slop/skills/install-anti-slop/scripts/install.mjs`
   (añade `--jev` solo si se eligió Jev). Crea `tools/oxlint/anti-slop/`.
3. Dependencias en su última estable (`pnpm add -D -w <paquete>@latest`; el lockfile las fija), ver [versions.md](versions.md):
   `oxlint @oxlint/plugins @interfere/landmines eslint-plugin-ai-guard @typescript-eslint/parser
   @effect/tsgo tsrs oxlint-plugin-effect @enfect/oxlint effect`. `@effect/tsgo` y `oxlint` deben ser compatibles entre sí: si el lint falla al cargar, mira el rango de oxlint que declara `@effect/tsgo` (`npm view @effect/tsgo peerDependencies`) y baja solo oxlint (y `@oxlint/plugins`, iguales entre sí) y `pnpm remove -w oxlint-tsgolint`.
3b. Si `landmines` falla con `ERR_PACKAGE_PATH_NOT_EXPORTED ./testing`, cambia el import de
   `tools/oxlint/anti-slop/plugins/landmines.ts` a `@interfere/landmines` ([versions.md](versions.md)).
4. Copia `assets/oxlint.config.ts` sobre el `oxlint.config.ts` generado. Rellena `entryPoints`
   (los ficheros que ejecutan Effects: `apps/*/src/index.ts`, clientes del navegador…). Quita los
   bloques de los conjuntos no elegidos **junto con** su entrada en `jsPlugins` y, si aplica, su
   wrapper en `tools/oxlint/anti-slop/plugins/` (un wrapper sin su paquete rompe el lint).
5. Scripts en `package.json` raíz:
   - `"lint": "effect-tsgo --tsrs-lint vp lint"`, `"lint:fix": "... --fix"`
   - `"integrity": "node tools/oxlint/anti-slop/integrity/run.ts"`
   - `"prepare": "git config core.hooksPath .githooks"` (si hay hooks)
6. Añade las rutas vendorizadas a los ignores de formato ([scaffold.md](scaffold.md) §4).
7. `tools/oxlint/anti-slop/UPSTREAM.md`: fuente, commit, comando de instalación, desviaciones
   locales (p. ej. `api-stability-leak` off en aplicaciones, `no-static-layer-on-service` off por
   el conflicto con `require-service-make-layer`).
8. Comprueba `pnpm run integrity` en una rama que cambie un `.ts`: si sale PARSER_UNAVAILABLE es
   TypeScript 7 contra `typescript-eslint` ([versions.md](versions.md)).

## Conjuntos de reglas (todos locales y gratis)

| Conjunto | Plugin | Qué pilla |
| --- | --- | --- |
| core | `anti-slop` | `instanceof`, `typeof` en runtime, casts encadenados, `unknown` en firmas, spreads condicionales, ramas por entorno, mocks de módulos… |
| Effect | `anti-slop-effect` | `_tag` a mano, `orDie` al construir servicios, retry sin límite, servicios sin `make`/`layer`, falta de spans… |
| cevr | `effect` (`oxlint-plugin-effect`) | adquisición ansiosa, concurrencia sin límite, `catchAll` silencioso, supresiones sin razón, imports dinámicos |
| enfect | `enfect` (`@enfect/oxlint`) | `Effect.promise` vs `tryPromise`, `Config` sin `Redacted`, `getOrThrow`, `run*` en el cuerpo, estado mutable, `null` |
| landmines | `landmines` | tests que no prueban nada: MSW laxo, sleeps fijos, polling sin señal, reintentos |
| ai-guard | `ai-guard` | placeholders, ramas de test, aserciones tautológicas, tests sin aserción, imports no declarados, fallbacks silenciosos |
| Martin Fowler (AST) | `anti-slop-martinfowler` | datos globales, funciones largas, listas de parámetros, bucles, cadenas de mensajes… (warn) |
| xstate | `anti-slop-xstate` | solo si el proyecto usa XState |

Recomendación: todos menos xstate, como voice-inbox.

## integrity

`pnpm run integrity`: compara con la base de `main` y falla si se debilitó algo (tests enfocados,
supresiones nuevas sin razón, reglas bajadas, `ignorePatterns` nuevos, CI/hooks rebajados). Antes
del primer commit del setup informa de los cambios del propio anti-slop: es lo esperado; vuelve a
ejecutarlo tras el commit en `main` y debe salir limpio. Nunca ejecutes `ai-guard integrity
--accept`: es del usuario.

## Git hooks (`.githooks/`, solo con un sí explícito)

Plantillas en `assets/githooks/` (cópialas y `chmod +x`):

- `lib/node-env.sh`: elige Node (dev shell de Nix, si no `nix develop`, si no nvm/PATH) y exige
  ≥ 24 ([dev-env.md](dev-env.md)). Cópialo también.
- `pre-commit`: carga Node con `lib/node-env.sh`; si hay `infra/`, `check-state-secrets.sh` (bloquea) y
  aviso si `infra/secrets.env.enc` no es el `.env` actual; después lint anti-slop sobre los
  ficheros staged (`modes/lint.ts commit`, sin credenciales de modelo).
- `pre-push`: lint completo (`modes/lint.ts push`, Jev incluido si está instalado y hay clave) e
  `integrity`.

Requiere el dev shell de Nix (o Node 24 en el PATH) y `pnpm run prepare` (o `pnpm install`) para activar `core.hooksPath`.
El e2e no va en los hooks (tarda): es regla de AGENTS.md ejecutarlo antes de cada push.

## Opcional: Jev (reglas con modelo)

Depende de `TYPESAFE_API_KEY` (o `AI_GATEWAY_API_KEY`). Envía código a TypeSafe
(`api.typesafe.ai`) o a un gateway; en voice-inbox va por Aperture (gateway del tailnet) con
`TYPESAFE_BASE_URL`. Trae `ai`, `zod`, `@ai-sdk/typesafe-ai` como devDependencies (SDK de Vercel,
solo para el linter). Si se elige:

- Instala con `--jev`, añade `tools/oxlint/oxlint-plugin-jev` como paquete del workspace
  (`pnpm-workspace.yaml` y `"oxlint-plugin-jev": "workspace:*"`), ignóralo en lint y formato, y
  no ignores su `dist/` en git (CI lo necesita).
- Registra `anti-slop-effect-jev` (`jev/plugin.ts`) y `anti-slop-martinfowler-jev`
  (`martinfowler/jev-plugin.ts`) y sus severidades como en `~/GIT/voice-inbox/oxlint.config.ts`
  (función `severities`, `effectSourceJevRules` en error, `martinFowlerJevRules` en warn, y en
  tests `effectTestJevRules` en error y el resto off).
- Sin clave, avisa y no envía nada. El pre-commit quita la clave; CI no la tiene (los runners de
  GitHub no ven Aperture) y `modes/lint.ts` quita también `CI`, así que Jev solo corre en pre-push.
- La clave va en el shell que ejecuta los hooks, no en el editor.

## Opcional: lint:diff (juez de la rama)

`"lint:diff": "node tools/oxlint/anti-slop/diff-rules/run.ts"`. Juzga el diff de la rama con un
modelo; sin credencial avisa y sale 0. Backends: TypeSafe/AI Gateway/OpenAI-compatible (necesitan
`ai` + `zod` + el proveedor) o `command` (un comando local, sin SDK). El vendorizado importa tipos
de `ai`: si no se instala `ai`, no metas `diff-rules/` en ningún type-check.
