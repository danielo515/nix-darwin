# Guía para agentes

stack-effect (`workspace-agents-md`) genera la base; es la misma que voice-inbox.

## Ficheros

- `AGENTS.md` (raíz), desde `assets/docs/AGENTS.md` (quita las líneas «(if …)» que no apliquen y
  rellena los `__PLACEHOLDER__`): dev shell de Nix (siempre), `pnpm run check`, `pnpm run e2e` antes de cada
  push, regla de idioma con `english:check`, listas por partes, sección de versión
  y trabajo sin guardar, barreras del login de test, IA solo con `effect/ai`,
  no saltar hooks ni rebajar anti-slop. Base: leer la guía del proyecto y el README del paquete
  antes de tocarlo; antes de tocar código Effect, leer `.docs/agents/effect-guidance.md` y empezar
  las búsquedas de API por `.references/effect/LLMS.md`. Añade una línea por cada regla del
  proyecto que surja en la entrevista (p. ej. «no usar el SDK de Vercel; IA con `effect/ai`»,
  «hooks: no saltarlos con `--no-verify`»). Corto: es un índice, no un manual.
- `CLAUDE.md`: si el usuario usa Claude Code, un `CLAUDE.md` con `@AGENTS.md` para que lo cargue.
- `.docs/README.md`: tabla de comandos y sección **Guides** con enlaces. Mantén el encabezado
  «Guides» y los destinos: `stack-effect add` añade ahí sus guías.
- `.docs/agents/effect-guidance.md`: usar la versión exacta de `effect`, clonar la referencia,
  tabla de dónde mirar en `ai-docs/src/`, y reglas (`Effect.gen`/`Effect.fn`, `Schema` en los
  bordes, errores en el canal de error, `Layer` en el entry point).
- `.docs/agents/testing.md`: cómo añadir el primer test de un paquete.
- Guías propias en `.docs/development/`, enlazadas en Guides, desde el primer día (en bocado se
  escribieron pronto y ahorraron preguntas a cada hilo nuevo):
  - `dev-environment.md` (Nix/direnv, hooks), `architecture.md` (piezas y flujo de datos, un
    diagrama mermaid, y el inventario de listas de [lists.md](lists.md)), `testing.md` (capas, reglas, e2e, barreras del login de test,
    y con UI los pasos a mano en un iPhone de [updates.md](updates.md) y [lists.md](lists.md)),
    `deploying.md` (stages, workflows, primer despliegue manual, previews, rollback),
    `secrets.md` (cada secreto y variable: dónde vive, cómo rotarlo, qué pasa si se pierde),
    `database.md` si hay persistencia.
  - `.docs/product/behaviors.md` (plantilla `assets/docs/behaviors.md`, en el idioma de la UI).
- Un README por app/paquete con sus comandos y requisitos.

## Referencia de Effect alineada con la versión

`.references/` está en `.gitignore` (`/.references/`); compruébalo antes de clonar. Desde la raíz,
con la versión de `effect` instalada (la del lockfile, que es la última estable):

```sh
tag="effect@$(node -p "require('./node_modules/effect/package.json').version")"
upstream=https://github.com/Effect-TS/effect.git
if [ -d .references/effect/.git ]; then
  git -C .references/effect fetch --depth 1 "$upstream" tag "$tag" &&
    git -C .references/effect switch --detach "$tag"
else
  git clone --depth 1 --branch "$tag" "$upstream" .references/effect
fi
git -C .references/effect describe --tags --exact-match --match 'effect@*' HEAD
```

Verifica que `.references/effect/LLMS.md` existe. Al subir `effect`, actualiza la referencia con
el mismo bloque. Añade `.references/**` a los ignores de oxlint y oxfmt (ya en las plantillas).
