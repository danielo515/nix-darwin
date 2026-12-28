# Convenciones de serie: idioma, versión, comprobaciones

## Idioma: código en inglés, UI en el idioma del usuario

Decídelo en la entrevista y ponlo desde el primer commit: en bocado el cambio a posteriori tocó
decenas de ficheros, rutas con redirecciones de las antiguas, endpoints OAuth e ids persistidos.

- **Inglés**: identificadores, nombres de fichero, comentarios, títulos de test, rutas de la app y
  de la API, parámetros de query, campos JSON, códigos de error, ids de comportamientos (`B-…`),
  nombres y descripciones de herramientas MCP.
- **Idioma de la UI**: textos de la interfaz, `aria-label`, mensajes de error que ve el usuario y
  las guías de `.docs/` si el usuario las quiere en su idioma.
- Ids ya persistidos (en base de datos o eventos) no se renombran: elige bien desde el principio.
- `pnpm run english:check` (`assets/scripts/english-check.ts`, dentro de `check`): falla si una ruta,
  un parámetro de query o un nombre de herramienta MCP contiene palabras del idioma de la UI o
  letras no ASCII. Rellena la lista de palabras con el vocabulario del dominio.
- Línea en AGENTS.md (plantilla `assets/docs/AGENTS.md`).

## Versión: `/api/version` y build-info

Para saber qué build corre cada dispositivo frente a la desplegada (PWA con service worker,
pestañas viejas):

- Contrato `packages/domain/src/Version.ts` (`assets/domain/Version.ts`): `{ sha, builtAt }`,
  `sha` = hash corto o `dev`.
- `scripts/write-build-info.ts` y `scripts/build-info.ts` (en `assets/scripts/`): escriben
  `apps/web/build/info.json` (fuera de `dist`, no se sirve, no se commitea) con `GITHUB_SHA` en CI
  o `git rev-parse --short HEAD`. Va **antes** de construir y fuera de la caché de tareas de `vp`, que
  repetiría el sello de otro commit: `"build": "node scripts/write-build-info.ts && pnpm --recursive run build"`.
- `apps/web/vite.config.ts` solo lo lee y lo compila en el bundle (`BUILD_INFO_JSON`, con
  `assets/web/serviceWorker.ts` y `assets/web/updates/deviceBuild.ts`), y en `sw.js` si lo hay; la ruta admite una variable de entorno (`BUILD_INFO_FILE`) para que los e2e
  construyan dos versiones. `alchemy.run.ts` lee el mismo fichero y pasa `BUILD_SHA`/`BUILD_TIME` al
  Worker. Sin fichero: `dev` con un aviso.
- `GET /api/version` en el Worker: lee la config en cada petición (un valor malo da `dev`, no tumba
  el Worker), `cache-control: no-store`.
- Con UI, `/api/version` es solo la mitad: la sección «Versión» en Ajustes, el aviso y la
  actualización son un paso propio del scaffold ([updates.md](updates.md)), y `behaviors:check` lo
  exige (`B-app-update`).
- El smoke check tras el deploy compara su `sha` con el del commit: un `dev` en producción dejaría a
  todos los dispositivos sin avisos.
- Sin UI (solo API): basta con `/api/version` y el smoke check.

## `pnpm run check` completo

`check` = lint + type-check (incluye `e2e:check`) + `infra:check` (si hay `alchemy.run.ts` en la
raíz: `tsc -p tsconfig.infra.json` con `alchemy.run.ts` y `scripts/`) + `behaviors:check` +
`english:check`. Todo lo que debe vigilar CI entra en `check`, así el agente solo recuerda un comando.

Además, fuera de `check`: `format:check`, `integrity`, `test`, `build`, `scan:bundle` (si hay login
de test) y `e2e`. La tabla de comandos va en `.docs/README.md`, con una línea por script.
