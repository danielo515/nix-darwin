# Versiones: siempre las últimas, resueltas al vuelo

**No hay versiones por defecto.** Al generar un proyecto se resuelve la última estable de cada
pieza en ese momento. Todo lo de abajo es solo lectura: no instala nada ni necesita credenciales.

```sh
sh scripts/resolve-versions.sh     # imprime todas de una vez (ruta relativa a la skill)
```

Bajo el sandbox de agentes, si `npm view` da error de permisos en `~/.npm` (todo sale
`NO-ENCONTRADO`), usa una caché temporal: `npm_config_cache=$TMPDIR/npm-cache sh scripts/resolve-versions.sh`.

## Cómo se consulta cada pieza

| Pieza | Consulta | Nota |
| --- | --- | --- |
| stack-effect (CLI) | `npm view stack-effect dist-tags.latest` | úsala como `npx -y stack-effect@latest` |
| effect y `@effect/*` | `npm view effect dist-tags.latest` y, por paquete, `npm view @effect/<p> dist-tags.latest` | `effect` y los `@effect/*` de su misma serie (platform-node, sql-*, vitest…) a la misma versión; `@effect/tsgo` y `@effect/language-service` llevan su propia numeración |
| effect-tsgo / tsrs | `npm view @effect/tsgo dist-tags.latest`, `npm view tsrs dist-tags.latest` | si `tsrs` solo tiene beta, usa el tag que publique el propio `@effect/tsgo` en su README/peers |
| TypeScript | `npm view typescript dist-tags.latest`, `npm view @typescript/typescript6 dist-tags.latest` | la skill exige 7.x para `tsc`; si `latest` no es 7, usa el tag `rc`/`beta` de la serie 7. Mientras `typescript-eslint` no soporte 7, lado a lado con la 6 (ver fallos conocidos) |
| oxlint, `@oxlint/plugins` | `npm view oxlint dist-tags.latest` | iguales entre sí; deben caber en el rango que acepta `@effect/tsgo` (`npm view @effect/tsgo peerDependencies`) |
| oxfmt | `npm view oxfmt dist-tags.latest` | |
| vite-plus / vitest | `npm view vite-plus dist-tags.latest`, `npm view vitest dist-tags.latest` | `vp` local |
| plugins de lint | `npm view <paquete> dist-tags.latest` para `@interfere/landmines`, `eslint-plugin-ai-guard`, `@typescript-eslint/parser`, `oxlint-plugin-effect`, `@enfect/oxlint` | |
| anti-slop | `git ls-remote https://github.com/K-Mistele/anti-slop refs/heads/main` | **último commit de `main`**, no un tag |
| alchemy | `npm view alchemy dist-tags.latest` | hoy es beta (`2.0.0-beta.N`); `@alchemy.run/<proveedor>` a la misma versión |
| pnpm | `npm view pnpm dist-tags.latest` | `packageManager` en `package.json`; Node: mínimo 24 (`.nvmrc`) |
| Acciones de GitHub | `sh scripts/pin-actions.sh .github/workflows/*.yml` | busca el último tag `vX.Y.Z` (`git ls-remote --tags`) y escribe `@<SHA> # <tag>`; las plantillas llevan `@LATEST` |

Aplicar: `pnpm add -D -w <paquete>@latest` o `pnpm up -r --latest <paquetes>`; el lockfile fija lo
resuelto, `--frozen-lockfile` en CI. Anota lo resuelto en el informe final.

## Si algo se rompe con las últimas

1. **Arréglalo en el momento** (config, API cambiada, regla nueva del lint…).
2. Si no se puede: **baja solo esa pieza** a la última versión que funcione
   (`npm view <p> versions --json`, prueba hacia atrás), deja un comentario en `package.json`
   adyacente/`AGENTS.md` con el porqué, y **díselo al usuario** (pieza, versión, motivo).
3. Nunca fijes todo el stack por una pieza. Repite la verificación completa tras cada cambio.

## Fallos conocidos con las últimas (2026-12-22) y su arreglo

Orientativo: puede haberse resuelto upstream; comprueba antes de aplicar.

- **`@effect/tsgo` rechaza el `oxlint` más nuevo** («Installed oxlint version … is not supported»;
  0.79.0 acepta 1.97–1.98 y `latest` era 1.99.0). Baja **solo** `oxlint` y `@oxlint/plugins` a la
  última soportada (`pnpm add -D -w oxlint@1.98.0 @oxlint/plugins@1.98.0`) y díselo al usuario.
- **`@interfere/landmines` ≥ 0.2 ya no exporta `./testing`** (el plugin es el export raíz): en
  `tools/oxlint/anti-slop/plugins/landmines.ts` importa `@interfere/landmines`. Con ese cambio las
  reglas (`landmines/no-fixed-sleep`…) disparan igual.
- **`overrides` de stack-effect fijan `@effect/platform-node-shared` a la versión vieja** (en
  `package.json` y/o `pnpm-workspace.yaml`): súbelas a la misma que `effect`.
- **`pnpm install` falla con `ERR_PNPM_IGNORED_BUILDS` (workerd)** con módulos Alchemy/Cloudflare:
  en `pnpm-workspace.yaml`, `allowBuilds: { workerd: true }` (stack-effect deja «set this to true
  or false»).
- **`packageManager`**: stack-effect usa el pnpm que trae por corepack (11.x); súbelo al último.
- **`alchemy` beta declara `effect ~4.1.x` como peer** (vía `@distilled.cloud/*`) mientras `effect`
  es 4.2.x: `pnpm peers check` avisa, pero check/test/build pasan. Déjalo y menciónalo al usuario; si
  falla en ejecución, baja `alchemy` a la beta anterior que funcione (no `effect`).
- **`typescript` 7 rompe `typescript-eslint`** (lo carga `eslint-plugin-ai-guard` en
  `pnpm run integrity`: «typescript-eslint does not support TS 7.0», PARSER_UNAVAILABLE en cada rama
  con `.ts`). Lado a lado, como dice el anuncio de TS 7: `"typescript": "npm:@typescript/typescript6@<6.x>"`
  (API 6 para las herramientas que lo importan) y `"@typescript/native": "npm:typescript@<7.x>"`
  (dueño del bin `tsc` del proyecto). Compruébalo tras instalar: `pnpm run integrity` en una rama
  que toque un `.ts`.
- **`effecttsgo/no-static-layer-on-service`** (nuevo en `@effect/tsgo` 0.79) contradice
  `anti-slop-effect/require-service-make-layer`: apágalo en `oxlint.config.ts` (ya en la
  plantilla), no con supresiones por servicio.
- **`overrides`**: alinea en `package.json` raíz `effect` y todos los `@effect/*` de su serie que
  haya en el árbol (platform-node, platform-node-shared, platform-browser, vitest, sql-*, ai-*…) a
  la misma versión exacta; si no, aparecen dos `effect` y errores de tipos raros.
- **Worker con Alchemy sin script `build`**: el empaquetado lo hace `alchemy deploy`; el `build`
  raíz pasa en vacío. El test de rutas necesita `Layer.provide(Platform)` (`alchemy/Http`).

## Registro: última combinación verificada (2026-12-26)

Solo referencia y diagnóstico (comparar si algo falla); **no** es el default. La de bocado
(Cloudflare Workers + D1 + DO, LiveStore, effect/ui, e2e), en producción con `check`, `test`,
`build`, `scan:bundle` y `e2e` en verde; las pruebas en seco del 2026-12-22 dieron lo mismo con
effect 4.2.1.

| Pieza | Versión |
| --- | --- |
| Node | 24.24.0 |
| pnpm | 12.30.1 |
| stack-effect | 0.30.0 |
| effect / @effect/* | 4.2.2 |
| typescript | `npm:@typescript/typescript6@6.0.2` + `@typescript/native` = `npm:typescript@7.1.2` |
| @effect/tsgo | 0.79.0 |
| tsrs | 7.1.0 |
| oxlint / @oxlint/plugins | 1.98.0 (latest 1.99.0 no soportado por tsgo) |
| oxfmt | 0.84.0 |
| vite-plus | 1.11.1 |
| vitest | 5.1.2 |
| @interfere/landmines | 0.5.0 |
| eslint-plugin-ai-guard | 1.4.12 |
| @typescript-eslint/parser | 8.77.0 |
| oxlint-plugin-effect | 0.32.4 |
| @enfect/oxlint | 0.14.0 |
| anti-slop | 82550e3 |
| alchemy / @alchemy.run/cloudflare | 2.0.0-beta.88 |
| @livestore/* | 0.5.1 |
| @playwright/test | 1.66.1 |
| esbuild | 0.28.2 |
| @simplewebauthn/server / browser | 14.2.1 / 14.2.0 |
