---
name: new-effect-webapp
description: Empieza una web-app nueva de Effect (TypeScript) con la base de voice-inbox y bocado (stack-effect, TypeScript 7 con effect-tsgo, lint anti-slop, hooks, vitest, e2e con Playwright, guía para agentes, código en inglés con UI en el idioma del usuario, cabeceras de seguridad, dev shell de Nix con direnv, auth con passkeys y local-first con LiveStore si procede, CI y despliegue a la plataforma elegida, por defecto Cloudflare con Alchemy), tras entrevistar primero al usuario. Solo se invoca a mano con /new-effect-webapp; solo para web-apps (cliente y/o servidor/worker), no para librerías, CLIs ni para cambiar un proyecto ya montado.
disable-model-invocation: true
---

# Nueva web-app Effect

Esta skill es solo para **web-apps** Effect (cliente y/o API, servidor o worker). Otros tipos de
proyecto (librerías npm, CLIs, servicios sin web) pueden tener requisitos distintos: no uses esta
skill para ellos. Referencias de solo lectura (no se modifican): `~/GIT/voice-inbox` (starter,
rigor, anti-slop, host propio) y `~/GIT/bocado` (Cloudflare Workers + D1 + Durable Objects,
LiveStore, passkeys, e2e, cabeceras, previews). Se copia su **base**, no sus decisiones de producto.
El objetivo es que el proyecto nazca con lo que en bocado costó muchas iteraciones.

## Reglas

- **Entrevista antes de generar.** No crees ficheros ni ejecutes `stack-effect` hasta que la
  entrevista termine y el usuario confirme el resumen. Sigue [references/interview.md](references/interview.md).
- **No impongas decisiones de producto** de las referencias (Effect cluster, Proxmox/LXC, Telegram,
  Home Assistant, los dominios de notas o de comidas, catálogos, temas visuales…): solo se plantean
  como opciones cuando el proyecto las pide.
- **Base de serie** (se aplica sin preguntar si encaja con la forma elegida; va en el resumen):
  código/API/URLs en inglés con `english:check` y UI en el idioma del usuario; `/api/version` con
  build-info y, con UI, sección «Versión» en Ajustes con aviso y actualización
  ([updates.md](references/updates.md)); ninguna lista que pueda crecer se pide ni se pinta entera
  ([lists.md](references/lists.md)); cabeceras de seguridad (CSP, HSTS solo en https…) y smoke check
  tras cada deploy;
  e2e en WebKit + Chromium contra el stage local, en CI y en local antes de cada push; con usuarios
  en e2e, login de test con 7 barreras y `scan:bundle`; `behaviors.md` + `behaviors:check`;
  `flake.nix` + `.envrc` (direnv, nunca carga `.env`) siempre, sin `.nvmrc`;
  borrado de ramas fusionadas que respeta las protegidas; secretos solo en GitHub Environments.
- **Secretos.** Nunca imprimas ni leas en voz alta valores de `.env` ni de credenciales; nada de
  secretos en el repo salvo cifrados. Si hace falta que el usuario dé una credencial, usa la skill
  `bb-global-skills:secrets` si está disponible.
- **Nada externo sin un sí explícito:** crear el repo en GitHub, `git push`, `alchemy deploy`,
  secretos o variables de Actions/Environments, claves de terceros, `direnv allow`. Cargar esta
  skill no lo autoriza.
- **Sin SDK de Vercel en el código del proyecto** (`ai`, `@ai-sdk/*`): para IA usa `effect/ai` con
  `@effect/ai-*`. Las reglas Jev y los backends de `lint:diff` de anti-slop sí lo traen como
  dependencia de desarrollo; por eso son opcionales y se avisa al preguntar.
- **Versiones: siempre las últimas estables, resueltas al vuelo.** No hay versiones por defecto.
  Resuélvelas con `sh scripts/resolve-versions.sh` (o los comandos de
  [references/versions.md](references/versions.md)) y, tras instalar, verifica todo el ciclo. Si
  algo se rompe con las últimas: arréglalo en el momento; si no se puede, baja **solo esa pieza** a
  la última que funcione y díselo al usuario (qué pieza, a qué versión y por qué). Mira antes los
  fallos conocidos de `versions.md` (TypeScript 7 lado a lado con la 6, conflicto de reglas…).
- **Acciones de GitHub** fijadas por SHA del último tag (`sh scripts/pin-actions.sh`).

## Flujo

1. **Explora** el directorio destino y el contexto (¿existe código, git, `package.json`,
   `stack.effect.json`?, ¿qué Node, pnpm, Nix y bb hay?). Lo que se puede averiguar no se pregunta.
2. **Entrevista** según [references/interview.md](references/interview.md) hasta vaciar el árbol de
   decisiones. Termina con un resumen de decisiones y espera confirmación.
3. **Scaffold** según [references/scaffold.md](references/scaffold.md): entorno
   ([dev-env.md](references/dev-env.md)), `stack-effect create`, adelgazar la demo, rigor
   ([strictness.md](references/strictness.md)), anti-slop y hooks
   ([anti-slop.md](references/anti-slop.md)), base de serie ([conventions.md](references/conventions.md),
   [security.md](references/security.md), [e2e.md](references/e2e.md)), versión y actualización
   ([updates.md](references/updates.md)), listas ([lists.md](references/lists.md)) y guía para agentes
   ([agents-docs.md](references/agents-docs.md)).
4. **Según el modelo de despliegue elegido:** CI, despliegue, previews y secretos
   ([release.md](references/release.md)), infraestructura con Alchemy
   ([infra-alchemy.md](references/infra-alchemy.md)), ramas y orquestación
   ([branches.md](references/branches.md)), local-first ([livestore.md](references/livestore.md)).
5. **Verifica** en el proyecto nuevo, con salida real: `pnpm run check`, `pnpm run format:check`,
   `pnpm run test` (con al menos un test real), `pnpm run build`, y, si existen, `pnpm run scan:bundle`,
   `pnpm run e2e` (con al menos un test que pase en WebKit y Chromium) y
   `bash scripts/delete-merged-branches.test.sh`; si hay anti-slop, `pnpm run integrity` tras el
   commit del setup y en una rama que toque un `.ts`. Comprueba que una regla anti-slop dispara de
   verdad con un fichero de prueba que luego borras. `nix flake check` (y los comandos anteriores
   dentro de `nix develop -c`). Si hay infra
   sellada, `sh infra/check-state-secrets.sh`.
   Y con la app abierta, porque es lo que más se olvida:
   - **Versión** (con UI): publica dos builds seguidos en el stage local, mira el aviso y la sección en
     Ajustes, y actualiza con un formulario a medias. Un hash en el pie no cuenta. Si es local-first,
     actualiza también con algo guardado sin enviar y mira que llega: ningún `check` exige ese test.
   - **Listas**: cada una del inventario con 5.000 filas, y tras una importación si la hay: nodos al
     abrir, más al bajar, final, volver arriba, y volver al mismo sitio también con el aviso de versión.
     Con API, recorre todas las páginas sin repetir ni perder filas, y revisa que cada `BoundedList` dé
     un máximo de verdad.
6. **Informa**: qué se generó, versiones resueltas y piezas bajadas, cómo quedaron la versión
   y cada lista del inventario (con sus números, o pendiente y por qué), decisiones abiertas y pasos
   manuales (crear el repo, Environments y secretos, `PREVIEWS_ENABLED`, primer despliegue y primer
   admin, `direnv allow`, token del updater (solo host propio), passphrase en el gestor de
   contraseñas). Y lo que nadie ha verificado, sobre todo actualizar una app instalada en un
   iPhone de verdad: «Sin verificar» en [updates.md](references/updates.md) y [lists.md](references/lists.md).

Termina cuando todo lo de 5 pasa y el usuario sabe qué queda por hacer fuera del repo.

## Ficheros

- `references/interview.md`: árbol de decisiones, orden, recomendaciones por defecto.
- `references/scaffold.md`: `stack-effect`, adelgazado, orden de la base de serie, commits.
- `references/strictness.md`: TypeScript 7, effect-tsgo/tsrs, tsconfig estricto.
- `references/anti-slop.md`: conjuntos de reglas, `integrity`, `lint:diff`, hooks, Jev opcional.
- `references/conventions.md`: idioma (`english:check`), `/api/version`, qué entra en `check`.
- `references/security.md`: passkeys + invitaciones, MCP/OAuth, sesiones, login de test, cabeceras.
- `references/e2e.md`: Playwright contra el stage local, lecciones de CI, `behaviors.md`.
- `references/updates.md`: sección de versión, aviso y actualización sin perder nada.
- `references/lists.md`: listas por partes, desde el servidor y local-first.
- `references/dev-env.md`: Nix dev shell, direnv, Node de los hooks, sandbox.
- `references/branches.md`: flujo de ramas, borrado de fusionadas, orquestación con hilos de bb.
- `references/agents-docs.md`: `AGENTS.md`, `.docs/`, `.references/effect/LLMS.md`.
- `references/release.md`: CI común, deploy por modelo, smoke check, Environments, previews.
- `references/infra-alchemy.md`: Alchemy por stages en Cloudflare, estado sellado, secretos.
- `references/livestore.md`: local-first con LiveStore y sync en Cloudflare, lecciones.
- `references/versions.md`: cómo resolver las últimas, fallos conocidos, última combinación verificada.
- `scripts/`: `resolve-versions.sh` (últimas versiones), `pin-actions.sh` (SHA del último tag),
  `pnpm-release-hashes.sh` (hashes del pnpm para `flake.nix`).
- `assets/`: plantillas genéricas (`oxlint.config.ts`, `githooks/`, `nix/`, `docs/`, `scripts/`,
  `worker/`, `web/`, `domain/`, `e2e/`, `server-slim/`, `infra/`, `workflows/`, `updater/`). Copia solo lo
  que aplica y sustituye cada `__PLACEHOLDER__` (al final, `grep -n '__[A-Z][A-Z0-9_]*__'` sobre
  los ficheros copiados debe salir vacío).
