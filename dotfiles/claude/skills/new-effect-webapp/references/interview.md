# Entrevista (estilo grill-me)

Adaptado de `grill-me`/`grilling` de Matt Pocock (github.com/mattpocock/skills,
`skills/productivity/grilling`). Diferencia deliberada: aquí se pregunta **una cosa cada vez**, no
la frontera entera por rondas.

## Cómo entrevistar

- Modela el proyecto como un **árbol de decisiones**: cada decisión abre las que dependen de ella.
  La **frontera** son las decisiones cuyos prerrequisitos ya están resueltos. Pregunta solo de la
  frontera; nunca algo cuya respuesta depende de otra pregunta aún abierta.
- **Una pregunta por mensaje**, con tu respuesta recomendada y por qué. Redáctala para que «sí»
  acepte la recomendación. Espera la respuesta antes de seguir.
- **Los hechos son tu trabajo; las decisiones, del usuario.** Antes de preguntar, mira el
  directorio destino, el repo (si hay), `~/GIT/voice-inbox` y `~/GIT/bocado` como referencias,
  versiones instaladas (`node -v`, `pnpm -v`, `command -v nix`, `command -v bb`, `gh auth status`), y el catálogo de `stack-effect`
  (`npx -y stack-effect@latest schema`). Si hay código existente, léelo y deduce runtime,
  paquetes, etc.; preséntalo como hecho y pregunta solo si hay que cambiarlo.
- Cada respuesta remodela el árbol: poda ramas que ya no aplican (sin host propio no hay pregunta de
  updater; con una plataforma gestionada no hay release ni tarball; sin UI no hay e2e, idioma de UI
  ni sección de versión; sin Cloudflare no hay previews) y añade las nuevas. Recalcula la frontera y
  sigue.
- Si el usuario dice «lo que recomiendes» para un bloque, aplica las recomendaciones de ese bloque,
  dilo en una línea y sigue con el siguiente.
- Termina cuando la frontera está vacía: todas las ramas visitadas, nada asumido en silencio.
  Entonces muestra el **resumen de decisiones** (tabla corta) y espera confirmación explícita antes
  de generar nada.

Formato de cada pregunta:

```
❓ **<Título>** (<n>/<aprox. total>): <pregunta, con opciones si las hay>

➡️ Recomiendo: <respuesta> — <por qué, una frase>
```

## Árbol de decisiones

Orden orientativo; las dependencias mandan. Entre paréntesis, la recomendación por defecto. Lo
marcado «de serie» no se pregunta: se aplica y se menciona en el resumen (el usuario puede quitarlo).
El entorno de desarrollo no se pregunta: `flake.nix` + `.envrc` siempre ([dev-env.md](dev-env.md)).

1. **Qué es el proyecto**: propósito en una frase, usuarios (¿abierta, o pocos usuarios conocidos:
   familia, equipo?), nombre (kebab-case; será el nombre del paquete raíz y del repo). Sin
   recomendación: es contexto. Pide 3-5 ejemplos concretos de uso diario: serán los primeros
   comportamientos de `behaviors.md` ([e2e.md](e2e.md)).
2. **Idioma y dispositivo**: idioma de la UI (y de las guías de `.docs/`) y dispositivo principal.
   (UI en el idioma del usuario; mobile first para Safari iOS si los usuarios usan iPhone.) De
   serie: código, API, URLs, ids y herramientas MCP en inglés, con `english:check`
   ([conventions.md](conventions.md)); no se pregunta salvo que el usuario lo saque.
3. **¿En qué plataforma se despliega?** (la pregunta clave; de ella cuelga el resto): Cloudflare
   (Workers + assets/D1/Durable Objects…), otra plataforma gestionada (Fly, Vercel…), o host propio
   (VM/LXC/servidor con systemd). Pregúntala siempre. (Cloudflare: Worker, estado remoto, deploy
   desde CI.) Condiciona forma, runtime, CI de merge, Alchemy y secretos.
4. **Forma** (depende de 3): worker/API, servicio HTTP, app de navegador (PWA) o combinación.
   (Worker que sirve la SPA y la API en Cloudflare; servicio HTTP en host propio.)
5. **Runtime** (depende de 3-4): `node`, `bun` o `deno`; navegador solo para clientes. En
   Cloudflare Workers el runtime lo marca la plataforma. (node 24 con pnpm salvo motivo claro.)
6. **Monorepo o paquete único** (depende de 4): stack-effect siempre crea un workspace vite-plus con
   `packages/config-typescript`. (Monorepo con `apps/*` y `packages/*` si hay más de un ejecutable
   o un contrato compartido; si no, una sola app/paquete dentro del mismo workspace.)
7. **Apps y paquetes** (depende de 4-6): lista con nombre y target de stack-effect para cada uno
   (`server`, `cli`, `client-react`, `client-foldkit`, `server-mcp`, `package`, `package-db`,
   `package-ai`, `cloudflare-worker`, `docs`). Incluye `packages/domain` para contratos si hay
   cliente y servidor. Mapa en [scaffold.md](scaffold.md).
8. **¿Local-first?** (depende de 4): ¿debe la app funcionar sin red, con los datos en el cliente y
   sincronizar después? Si sí → **LiveStore** ([livestore.md](livestore.md)); con Cloudflare, sync
   por Durable Objects, un store por usuario. (Sí si hay uso offline, varios dispositivos por
   usuario o latencia cero; no en una app CRUD normal.)
9. **Persistencia** (depende de 7-8): ninguna, SQLite, Postgres, almacenamiento del proveedor
   (D1…), ficheros. (Con LiveStore, el cliente ya es SQLite y el servidor hace sync; D1 solo para lo
   compartido: cuentas, sesiones, catálogos. En un solo host, SQLite; en Cloudflare, D1.)
10. **UI** (depende de 4): ninguna, React, Foldkit, `effect/ui` en el navegador. (Ninguna si el
    propósito no la pide.) Si hay UI: tema, y sin SSR salvo motivo.
    De serie con UI: sección «Versión» en Ajustes, con aviso y actualización
    ([updates.md](updates.md)); no se pregunta. Di si habrá service worker, que cambia lo que lleva.
11. **Listas que crecen** (depende de 7-10): el inventario lo haces tú con los ejemplos de 1: cada
    lista, filas en un año y tras importar, y cómo se corta. De serie: ninguna que pueda crecer se
    pide ni se pinta entera ([lists.md](lists.md)). Pregunta solo si se importarán datos (de otra
    app, de un fichero) y cuántos. (Cuenta con miles de filas aunque hoy no se importe nada.)
12. **Autenticación** (depende de 1 y 4): ninguna, **passkeys + invitaciones** (sin contraseñas ni
    email; el admin crea cuentas con enlaces de un solo uso; primer admin por enlace de bootstrap),
    OAuth/OIDC externo. (Passkeys + invitaciones para pocos usuarios conocidos; ninguna para una
    herramienta personal tras un túnel.) Ver [security.md](security.md).
13. **¿Asistentes por MCP?** (depende de 4 y 12): endpoint `/mcp` para que Claude u otros
    asistentes lean (y, con permiso aparte, escriban) los datos del usuario; con auth, servidor
    OAuth 2.1 propio y página de consentimiento. (Sí si la app tiene datos o acciones útiles para
    un asistente; se puede añadir después, pero conviene reservar las rutas.)
14. **IA** (si el propósito la toca): `package-ai` / `effect/ai` con proveedor `@effect/ai-*`, solo
    en el servidor, fake determinista en tests, topes de coste por usuario y globales. Nunca el SDK
    de Vercel.
15. **Rigor y anti-slop**: ver [anti-slop.md](anti-slop.md). Pregunta en este orden:
    1. Conjuntos de reglas locales. (Todos, como voice-inbox: core, Effect, cevr `effect/*`,
       enfect, landmines, ai-guard, Martin Fowler en warn.)
    2. Git hooks pre-commit/pre-push e `integrity`. Cambian lo que hace cada `git commit`/`push`, así
       que necesitan un sí explícito. (Sí.)
    3. Reglas Jev (modelo; envían código a TypeSafe o a un gateway; necesitan `TYPESAFE_API_KEY`;
       traen `ai`/`@ai-sdk/typesafe-ai` como devDependencies). (No, salvo que el usuario tenga la
       clave y acepte las dependencias; se puede añadir después.)
    4. `lint:diff` con un juez (mismo aviso; el backend `command` no necesita el SDK). (No.)
16. **Tests e2e** (depende de 10): Playwright en WebKit + Chromium contra el stage local, en CI y
    en local antes de cada push; con auth, login de test con sus 7 barreras y `scan:bundle`.
    (Sí con UI; dispositivos según 2.) Ver [e2e.md](e2e.md). De serie con UI, haya e2e o no:
    `behaviors.md` + `behaviors:check`; con e2e, vigilante de CSP.
17. **CI de PR** (común a todo): GitHub Actions con check, format:check, integrity, test, build,
    scan:bundle y e2e en cada PR. (Sí; runners de GitHub.)
18. **Flujo de merge a `main`** (depende de 3): lo decide el modelo de despliegue, ver
    [release.md](release.md); pregunta solo lo que quede abierto.
    - Cloudflare u otra plataforma gestionada: deploy desde CI con Alchemy y estado remoto, o el
      nativo; sin GitHub release; smoke check de salud, versión, login de test y cabeceras. (Alchemy.)
    - Host propio: GitHub release versionada (`vX.Y.<run>`) con tarball y manifest, e instalador
      pull por timer, el «despertador». Solo aquí aplica el updater. Pregunta puerto, usuario,
      ruta y `/health`.
    - De serie: `/api/version` con build-info ([conventions.md](conventions.md)) y cabeceras de
      seguridad ([security.md](security.md)).
19. **Ramas** (depende de 18): ¿ramas largas de integración/prueba además de `main`? (No, salvo que
    el usuario pruebe en una rama antes de producción.) De serie: borrado de las ramas que fusiona
    cada push a `main`, sin tocar `main`, las largas ni las de PRs abiertos
    ([branches.md](branches.md)).
20. **Previews por PR** (solo Cloudflare + Alchemy): stage `pr-<n>` por PR con un token que no
    puede tocar producción. (Plantilla incluida pero apagada con `PREVIEWS_ENABLED` hasta que el
    usuario cree la cuenta/token de preview.)
21. **Infraestructura como código** (depende de 3): Alchemy es opcional. Si sí: **proveedor**
    (Cloudflare, AWS, un proveedor propio…) y dónde vive el estado: remoto (necesario si despliega
    CI) o sellado en el repo (solo si despliega una máquina concreta). (Con Cloudflare, stack por
    stages `local`/`pr-<n>`/`prod` en la raíz, [infra-alchemy.md](infra-alchemy.md); en host
    propio, sellado.) Sin Proxmox salvo que el usuario lo pida.
22. **Secretos** (depende de 18 y 21): qué secretos habrá y dónde viven (Environments de GitHub,
    ninguno a nivel de repo, generados con `generate-secrets.sh` sin mostrarlos; `.env` raíz solo en
    la máquina que despliega; copia cifrada solo con estado sellado), passphrase en el gestor de
    contraseñas, `gh secret set` solo con un sí.
23. **¿Se desarrollará con hilos de bb?** (si hay `bb` en el PATH): orquestador + trabajadores con
    `--parent-self`, reglas de no fusionar ni empujar a `main` ([branches.md](branches.md)). (Sí si
    el usuario ya trabaja así.)
24. **Repo y remoto**: ¿crear repo en GitHub (privado), y cuándo? (No crearlo durante el scaffold;
    dejar el comando preparado y preguntarlo al final.)
25. **Extras opcionales de voice-inbox** solo si encajan: workflows durables (`effect/workflow`,
    cluster), notificaciones (Telegram, Web Push…), integraciones (Home Assistant…).

## Resumen de decisiones

Al terminar, una tabla: decisión → respuesta → consecuencia en el scaffold (targets, ficheros,
dependencias, pasos manuales). Incluye lo descartado.

Dos filas no faltan nunca, aunque nadie haya preguntado por ellas; si no aplican, di por qué:

- **Versión y actualización**: dónde va la sección y qué lleva según haya service worker, no lo haya o
  sea solo API.
- **Listas que crecen**: el inventario del punto 11, una línea por lista.

Pide confirmación con una sola pregunta.
