# Rigor: TypeScript 7, effect-tsgo y tsconfig

Lo genera stack-effect con `--typescript 7` y coincide con voice-inbox; no hay que inventarlo,
solo **no rebajarlo** y completar dos cosas.

## Lo que ya viene

- `typescript` 7 (compilador nativo; con anti-slop, instalado lado a lado con la 6, ver
  [versions.md](versions.md)) y `@effect/tsgo`: language service de Effect como servidor TS
  único. `.vscode/settings.json` activa `js/ts.experimental.useTsgo` y el `tsdk` local.
- `packages/config-typescript/base.json` (todos los paquetes extienden de él):
  `strict`, `exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`,
  `noPropertyAccessFromIndexSignature`, `noImplicitOverride`, `noImplicitReturns`,
  `noFallthroughCasesInSwitch`, `noUnusedLocals`, `noUnusedParameters`, `verbatimModuleSyntax`,
  `isolatedModules`, `moduleDetection: force`, `types: []`.
- Plugin `@effect/language-service` con `diagnosticSeverity` en `error` para: `asyncFunction`,
  `newPromise`, `globalFetch*`, `globalDate*`, `globalRandom*`, `globalTimers*`, `globalConsole*`,
  `globalJson*`, `processEnv*`, `cryptoRandomUUID*`, `nodeBuiltinImport`, `extendsNativeError`,
  `instanceOfSchema`, `schemaNumber`, `schemaSyncInEffect`, `unsafeEffectTypeAssertion`,
  `missingEffectServiceDependency`, `layerMergeAllWithDependencies`, `abortControllerInEffect`.
  Override para `**/*.test.ts(x)`: `asyncFunction`, `nodeBuiltinImport`, `globalJson*` en off.
- `allowedUnstableApis`: lista blanca de módulos `effect/unstable` (http, http-api, rpc, sql, ai,
  cli…). Cada módulo de stack-effect añade los suyos. Si el código usa otro módulo inestable,
  añádelo aquí (no lo silencies en el código).
- `tools/oxlint.rules.ts`: reglas base (`denyWarnings: true`,
  `reportUnusedDisableDirectives: error`, `effecttsgo/*`, `typescript/no-unsafe-*` vía presets…).

## Lo que se cambia (como en `0d04279`)

- `lint`: `effect-tsgo --tsrs-lint vp lint` (y `lint:fix` con `--fix`). El lint con tipos corre
  sobre `tsrs`; se elimina `oxlint-tsgolint`.
- `oxlint.config.ts`: todas las reglas de los presets de `@effect/tsgo` en `error`
  (`missing-pipeable-signature` off; `api-stability-leak` off en aplicaciones, on en librerías
  publicadas). Plantilla: `assets/oxlint.config.ts`.
- `prepare`: `git config core.hooksPath .githooks` (sustituye a `effect-tsgo patch --oxlint`;
  `--tsrs-lint` no lo necesita). Sin hooks, deja el `prepare` original.

## Reglas de trabajo

- Nunca bajes una severidad, añadas `ignorePatterns`, `any`, `as` sin comentario de seguridad ni
  `oxlint-disable` sin ` -- razón`. `integrity` lo detecta en pre-push y CI.
- `pnpm run check` = lint + type-check de todos los paquetes (+ `e2e:check`, `infra:check`,
  `behaviors:check`, `english:check` si existen; ver [conventions.md](conventions.md)).
- Effect también en scripts y tests de soporte: `scripts/*.ts` y `e2e/*.ts` se escriben con
  Effect (`NodeRuntime.runMain`, `FileSystem`, errores con `Schema.TaggedError`), igual que la app;
  las plantillas de `assets/scripts/` y `assets/e2e/` ya pasan el lint de bocado.
