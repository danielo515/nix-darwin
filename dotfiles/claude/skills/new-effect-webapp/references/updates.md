# Versión de la app y actualización

De serie en toda app con UI, **desde el primer despliegue**: un dispositivo que lleva una versión sin
esto no tiene cómo enterarse de la siguiente. Un hash en el pie no es esta sección.

| Forma | Qué lleva |
| --- | --- |
| PWA o SPA con service worker | Todo lo de abajo |
| SPA sin service worker | Sección y aviso; «Actualizar» es recargar, sin «descargando» ni «lista» ([abajo](#sin-service-worker)) |
| Solo API | Nada más que `GET /api/version` y el smoke check ([conventions.md](conventions.md)) |

## Qué ve la persona

**Sección «Versión» en Ajustes** (o donde estén las opciones; si no hay, se crea): la versión de este
dispositivo con su fecha en palabras («del 28 de diciembre de 2026, 19:43») y el hash en pequeño para
soporte; si es la última y cuándo se comprobó. **Nadie tiene que buscar nada**: la app mira sola y lo dice.
Solo hay botón si hay algo que hacer: «Actualizar» con una versión nueva, «Reintentar» si no se pudo
comprobar.

**Aviso discreto** cuando hay una nueva, con «Actualizar» y «Ahora no». Va en el flujo de la página,
encima del contenido, así no tapa nada; y ni al salir ni al irse mueve a quien lee más abajo ni el botón
que alguien tiene bajo el dedo (`comesUnnoticed.ts` y `keepStill.ts`, [lists.md](lists.md)).
Aplazado, no vuelve hasta el día siguiente donde esté la persona o la siguiente versión. La versión del pie
lleva a la sección.

Los estados son una unión del dominio (`Schema.TaggedUnion`), cada uno con su texto:

| Estado | Qué dice |
| --- | --- |
| Sin comprobar / comprobando | Aún no se ha mirado / «Buscando…» (medio segundo al menos, y nunca en lugar de algo más útil: una versión ya ofrecida, un fallo o lo que hay en medio) |
| Al día | Es la última, y cuándo se comprobó |
| Hay una nueva | De cuándo es, y que no se pierde nada |
| Descargando | Que se puede seguir usando la app |
| Lista | Se abre al pulsar, también sin conexión; o qué hay que guardar o cerrar antes |
| Sin conexión | Que se comprobará cuando vuelva |
| Falló | Qué hacer: no se pudo comprobar, no se descargó, aún no llega a todas partes, o se abrió la de antes |

## Plantillas

| Fichero en `assets/` | Qué es |
| --- | --- |
| `domain/AppUpdate.ts` y su test | Comparar, estados, qué hay en medio, aplazar. Pon los `Obstacle` de la app |
| `web/updates/AppUpdate.ts` y su test | El servicio: comprobar, traer, abrir una vez |
| `web/updates/PublishedVersion.ts` | Preguntar al servidor y saber si responde; si la app ya tiene ese servicio, amplíalo |
| `web/updates/UnsavedWork.ts` | Lo que una recarga perdería: `holding("form")` en un formulario, `during("upload")` en un trabajo |
| `web/updates/InstalledApp.ts`, `shellCaches.ts` (con test), `shellPage.ts`, `web/sw.ts` | El service worker y cómo hablan con él las páginas |
| `web/serviceWorker.ts` | Plugin de Vite: `sw.js` con su lista de ficheros, y el sello |
| `e2e/deploys.ts`, `e2e/app-update.test.ts` | Tres builds reales en la misma dirección, y los casos |

`domain/` va a `packages/domain/src/`, `web/` a `apps/web/src/` (salvo `serviceWorker.ts`, que va junto a
`vite.config.ts`) y los tests, al `test/` de su paquete. Necesitan `@effect/vitest` y
`@effect/platform-browser`; `holding` es para `effect/ui` (con React, un hook que haga lo mismo).

**La plantilla no trae la vista**: la sección y el aviso son de cada app. Pintan `AppUpdate.version`,
llaman a `update` y `putOff`, y cada uno es una región con nombre. **La sección llama a `check` al abrirse**,
y con «Reintentar» (`canRetryCheck`). El pie lleva
`data-build="<sha>"`: por ahí sabe el test qué build corre. En la entrada (`main.ts`):

```ts
const updates = AppUpdate.layer.pipe(
  Layer.provideMerge(
    Layer.mergeAll(
      InstalledApp.browser,
      PublishedVersion.layer,
      UnsavedWork.layer, // con LiveStore: `Layer.effect(UnsavedWork, UnsavedWork.make(todoGuardado))`
      BrowserKeyValueStore.layerLocalStorage,
      DateTime.layerCurrentZoneLocal,
    ),
  ),
);
// Al cargar: `navigator.serviceWorker.register("/sw.js", { scope: "/" })`, y mientras viva la página,
// `holdOwnFiles(import.meta.url)`: sin él, los ficheros de una pestaña vieja se borran.
```

## Reglas

**Comparar.** `GET /api/version` contra el sello compilado en el bundle. Es nueva si el `sha` es otro
**y** su `builtAt` es posterior: durante un despliegue puede contestar un servidor con la anterior. `dev`
nunca es nueva. Por eso deshacer una versión con un commit que la revierte se ofrece como nueva, y volver
atrás desde el panel del proveedor no: despliega siempre hacia delante. Quién escribe el sello y cuándo:
[conventions.md](conventions.md).

**Cuándo comprueba.** Al abrir, al volver a la app (`visibilitychange`), al recuperar la red, al entrar en
Ajustes y cada 5 minutos a la vista: es un GET pequeño, sin base de datos, y así un despliegue se dice
mientras la persona aún está. En segundo plano no pregunta. Sin conexión sí lo intenta, en silencio: así se
entera de que ha vuelto. Una petición a la vez, y las que esperan se
juntan en una. Una PWA de iPhone puede seguir abierta días: mirar solo al abrir no basta.

**Nunca recarga sola.** Solo tras pulsar «Actualizar», y si la descarga ha tardado más de 10 s, espera a
otro toque: la persona ya está en otra cosa. Nada de `controllerchange → location.reload()`: ese evento
también salta en la primera instalación y cuando actualiza otra pestaña.

**No pierde nada.** Un servicio (`UnsavedWork`) donde se apunta lo que una recarga perdería: un
formulario a medias, un comentario, una subida, una importación, cambios aún sin guardar en el
dispositivo. Si hay algo, dice qué y espera. Lo guardado y sin enviar sobrevive a la recarga, y se
prueba ([livestore.md](livestore.md)). **Se mira lo último, justo antes de recargar**: el worker puede
tardar segundos en contestar, y lo que se empiece a escribir entretanto también cuenta. `beforeunload` no
vale como red: en iOS no es fiable.
**Cada formulario, subida o importación nueva se apunta ahí** (va en AGENTS.md).

**La nueva manda antes de recargar.** `registration.update()`, esperar a que el worker nuevo termine
de instalarse y tome el control, preguntarle qué versión lleva y solo entonces recargar **una vez**.
Al instalarse baja todos sus ficheros o falla entero, y mira el contenido: el servidor puede dar ya el
`sw.js` nuevo y aún el `index.html` viejo, y contesta a un fichero que falta con la página y un 200. Por
eso mismo, tras «Actualizar» abre una vez con su propia copia, no con la del servidor. `sw.js` lleva el
sello dentro, así cambia en cada despliegue, y no se sirve con caché larga. Su lista se hace al final del
build (`enforce: "post"`): un fichero que Vite quita después deja al worker sin poder instalarse.

**Sin bucles.** Antes de recargar se guarda qué versión se espera. Al arrancar se lee y se borra: si no
es la que corre, se dice; no se reintenta.

**Páginas viejas.** Una pestaña con la versión anterior sigue pidiendo sus trozos (`import()`):

- El worker conserva los ficheros del despliegue anterior y los de cualquier versión aún abierta;
  borra el resto al activarse. Con varios despliegues al día, «solo el anterior» se queda corto. Cada
  página dice cuál usa con un Web Lock que dura lo que ella (`holdOwnFiles`).
- Lo que se deje fuera de la lista del worker («se baja solo si se abre») no estará para una página
  vieja: esa pantalla tiene que decirlo y mandar a Ajustes.
- La SPA responde `index.html` con 200 a un fichero que ya no existe: nunca guardes ni sirvas HTML como
  script o estilo.
- La API y los eventos siguen aceptando lo que manda la versión anterior.

## Sin service worker

«Actualizar» comprueba lo que está sin guardar, apunta la versión esperada y recarga. `index.html` se
sirve con `no-cache` y los ficheros con hash, `immutable`. Nadie conserva los trozos viejos: al fallar
un `import()` (`vite:preloadError`) se dice que hay una versión nueva y se ofrece actualizar, con las
mismas reglas; tampoco ahí recarga sola.

## Pruebas (`B-app-update`)

La lógica (comparar, estados, aplazar) vive en `packages/domain`, con tests unitarios; la vista solo
pinta. En e2e, en los dos motores y con **builds reales de sellos distintos**: `deploys.ts` construye
tres (`BUILD_INFO_FILE`) y los sirve uno tras otro delante del stage, también a medias. Pide a
`e2e/fixtures.ts` un `stageUrl` de worker (`{ scope: "worker" }`) con el `E2E_URL` que da Playwright.
`app-update.test.ts` trae los casos; sin service worker, los que apliquen:

1. De A a B: aviso, «Actualizar», y después corre B y la sección dice que es la última.
2. De A a B a C sin recargar la pestaña de A: sigue cargando sus trozos.
3. Con un formulario a medias: no recarga, dice qué hay en medio y lo escrito sigue ahí.
4. Un despliegue a medias: lo dice, no recarga, y funciona cuando llega entero.
5. Sin conexión: lo dice, sin botón, y cuando vuelve ofrece la nueva.
6. «Ahora no»: no vuelve hasta la siguiente versión o el día siguiente.
7. Sin tocar nada: publicada con la app delante, o detrás de otra, el aviso sale solo; y al entrar en
   Ajustes también.
8. Una comprobación que falla lo dice, con «Reintentar».
9. El aviso que entra con el dedo puesto no mueve lo que hay debajo.
10. Con datos locales: lo guardado y sin enviar sigue ahí y llega a los demás (este lo escribes tú).

`behaviors:check` no deja esta fila pendiente.

## Sin verificar: una app instalada en un iPhone

**Nadie ha comprobado aún que esto actualice una app instalada en un iPhone de verdad.** Playwright no
instala apps, y lo probado es WebKit y Chromium. Dilo en el informe y deja estos pasos en
`.docs/development/testing.md`, para el segundo despliegue (el primero no tiene desde dónde actualizar):

1. Con la app instalada y abierta desde antes, vuelve a ella: sale el aviso.
2. Escribe algo sin guardarlo y toca «Actualizar»: dice qué hay en medio. Ciérralo y toca otra vez: se
   abre la nueva, y Ajustes dice que es la última, con su fecha y sin botones.
3. En modo avión, ciérrala del todo y ábrela: abre la nueva.
4. Con datos locales: apunta algo en modo avión, quítalo, actualiza enseguida y mira que llega.

Tampoco están comprobadas las cabeceras de caché de `sw.js` en producción: míralas tras el primer
despliegue (`curl -sI https://…/sw.js`).
