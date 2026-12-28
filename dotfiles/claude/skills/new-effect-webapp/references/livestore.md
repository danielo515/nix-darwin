# Local-first con LiveStore

Solo si la entrevista (pregunta «¿local-first?») dice que sí. LiveStore (https://livestore.dev,
paquetes `@livestore/*`) es SQLite en el cliente con event sourcing, construido sobre Effect. Con
Cloudflare, el sync va por Durable Objects (`@livestore/sync-cf`).

## Versiones

Resuélvelas al vuelo como el resto (`sh scripts/resolve-versions.sh` las imprime). Todos los
`@livestore/*` deben ir a la **misma** versión. Antes de instalar, comprueba su compatibilidad con
`effect`: `npm view @livestore/livestore@latest peerDependencies --json` (el `effect` pedido debe
admitir el que instalas) y la documentación actual. Si no es compatible, **no fuerces** `overrides`:
díselo al usuario. Registro: livestore 0.5.1 con `effect` 4.2.2 funciona en producción (bocado),
con `overrides` que alinean todos los `effect`/`@effect/*` a la misma versión.

## Paquetes según el caso

- Cliente web con React: `@livestore/livestore`, `@livestore/react`, `@livestore/adapter-web`
  (+ el worker/wasm que pida su guía de instalación).
- Sync con Cloudflare: `@livestore/sync-cf` (+ `@livestore/common-cf`) en cliente y en el
  Worker/Durable Object del backend, un store (y un DO) por usuario. Con Alchemy, el Durable Object
  y su binding van en `alchemy.run.ts`.
- Pruebas/servidor Node: `@livestore/adapter-node`.

## Cómo montarlo

1. Sigue la guía de «Getting started» vigente en la documentación (la API cambia entre versiones;
   no copies de memoria).
2. Define eventos y esquema de estado con Effect Schema; las mutaciones son eventos, no `UPDATE`.
3. Con `packages/domain` compartido, los eventos y el esquema viven ahí.
4. Test real: un test que materializa eventos y comprueba el estado derivado (adapter en memoria).
5. Verifica `check`, `format:check`, `test`, `build`. El `build` del cliente debe empaquetar el
   worker y el wasm de SQLite; si el bundler lo rompe, arréglalo o dilo.
6. Interacciones: la persistencia de servidor del proyecto pasa a ser solo sync; no añadas D1/SQLite
   de servidor duplicando el estado salvo que la entrevista lo pida.

7. Tener todos los datos en el dispositivo no es pintarlos todos: listas por partes, sobre todo tras
   importar ([lists.md](lists.md)).

## Lecciones (aplícalas de serie)

- **Commits perdidos al cerrar la pestaña** (livestorejs/livestore#1064, abierto en 0.5.1): el
  commit se aplica al instante en la pestaña pero el leader worker lo guarda en OPFS después; si la
  página se recarga, cierra o muere entre medias, se pierde también en el servidor. Mientras siga
  abierto: un diario de commits por pestaña en `localStorage` (síncrono, decodificado con el
  Schema de los eventos) que se vuelve a confirmar al arrancar, y un e2e que pausa el leader y mata
  el renderer (Chromium/CDP). También decide cuándo se puede recargar para actualizar
  ([updates.md](updates.md)). Era el «deshacer y recargar pierde el cambio» intermitente de CI.
- **El estado puede ir por delante del registro** (livestorejs/livestore#1766, en 0.5.1): el worker confirma
  antes las tablas que el registro de eventos. Si la página muere en medio, la app enseña un cambio que
  nunca se envía. Mira si tu versión lo arregla; si no, un parche con su test que corte ahí.
- **Primera apertura cortada** (probable en 0.5.1: hay una traza que encaja, sin reproducción): si la
  página se cierra mientras se crean los ficheros del store, puede no volver a abrir en ese
  dispositivo. Pruébalo, también con una recarga para actualizar.
- **Abrir sin red**: las preguntas de arranque (`/api/me`) llevan tiempo límite y caen en lo guardado.
  Una que no recibe ni respuesta ni error deja la app esperando para siempre.
- **Aislamiento del sync**: el Worker autentica la cookie y el `Origin`, decodifica `/api/sync`
  con `Schema` (path exacto, `storeId` derivado del usuario, nada más) y construye una petición
  nueva para el DO desde la sesión; nunca reenvía la del cliente. El DO valida cada push/pull
  contra la sesión; cerrar sesión cierra sus sockets.
- CSP: `wasm-unsafe-eval` para wa-sqlite y `worker-src 'self'` ([security.md](security.md)).
- e2e: WebKit necesita contexto persistente para tener OPFS; para probar sin red, cortar un proxy
  TCP ([e2e.md](e2e.md)).
- Escrituras de terceros (p. ej. un asistente por MCP): como eventos de la app empujados al DO,
  nunca escribiendo el estado derivado.
