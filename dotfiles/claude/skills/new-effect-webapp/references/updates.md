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
soporte; si es la última; cuándo se comprobó; «Buscar actualizaciones»; y «Actualizar» cuando la hay.

**Aviso discreto** cuando hay una nueva, con «Actualizar» y «Ahora no». No tapa el botón principal,
la barra de pestañas ni un error. Aplazado, no vuelve hasta el día siguiente o la siguiente versión.

Los estados son una unión del dominio (`Schema.TaggedUnion`), cada uno con su texto:

| Estado | Qué dice |
| --- | --- |
| Sin comprobar / comprobando | Aún no se ha mirado / «Buscando…» (visible medio segundo al menos) |
| Al día | Es la última, y cuándo se comprobó |
| Hay una nueva | De cuándo es, y que no se pierde nada |
| Descargando | Que se puede seguir usando la app |
| Lista | Se abre al pulsar; o qué hay que guardar o cerrar antes |
| Sin conexión | No se puede comprobar; la app funciona igual |
| Falló | Qué hacer: no se pudo comprobar, no se descargó, aún no llega a todas partes, o se abrió la de antes |

## Reglas

**Comparar.** `GET /api/version` contra el sello compilado en el bundle. Es nueva si el `sha` es otro
**y** su `builtAt` es posterior: durante un despliegue puede contestar un servidor con la anterior. `dev`
nunca es nueva. El sello se escribe antes de construir y fuera de la caché de tareas (`vp`), que
repetiría el del commit anterior.

**Cuándo comprueba.** Al abrir, al volver a la app (`visibilitychange`), al recuperar la red y cada 30
minutos a la vista. Una petición a la vez, con un mínimo entre comprobaciones salvo que se pulse el
botón, y ninguna sin conexión. Una PWA de iPhone puede seguir abierta días: mirar solo al abrir no basta.

**Nunca recarga sola.** Solo tras pulsar «Actualizar», y si la descarga ha tardado, espera a otro
toque. Nada de `controllerchange → location.reload()`: ese evento también salta en la primera
instalación y cuando actualiza otra pestaña.

**No pierde nada.** Un servicio (`UnsavedWork`) donde se apunta lo que una recarga perdería: un
formulario a medias, un comentario, una subida, una importación, cambios aún sin guardar en el
dispositivo. Si hay algo, dice qué y espera. Lo guardado y sin enviar sobrevive a la recarga, y se
prueba ([livestore.md](livestore.md)). `beforeunload` no vale como red: en iOS no es fiable.
**Cada formulario, subida o importación nueva se apunta ahí** (va en AGENTS.md).

**La nueva manda antes de recargar.** `registration.update()`, esperar a que el worker nuevo termine
de instalarse y tome el control, preguntarle qué versión lleva y solo entonces recargar **una vez**.
Al instalarse baja todos sus ficheros o falla entero, y comprueba que la página es la suya: el
servidor puede dar ya el `sw.js` nuevo y aún el `index.html` viejo. `sw.js` lleva el sello dentro, así
cambia en cada despliegue, y no se sirve con caché larga.

**Sin bucles.** Antes de recargar se guarda qué versión se espera. Al arrancar se lee y se borra: si no
es la que corre, se dice; no se reintenta.

**Páginas viejas.** Una pestaña con la versión anterior sigue pidiendo sus trozos (`import()`):

- El worker conserva los ficheros del despliegue anterior y los de cualquier versión aún abierta;
  borra el resto al activarse. Con varios despliegues al día, «solo el anterior» se queda corto.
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
pinta. En e2e, en los dos motores y con **builds reales de sellos distintos**, no con un
`/api/version` simulado: cada `vite build` con su carpeta y su sello (el fichero del sello, por
variable de entorno), y el test cambia cuál se sirve. Sin service worker, las que apliquen:

1. De A a B: aviso, «Actualizar», y después corre B y la sección dice que es la última.
2. De A a B a C sin recargar la pestaña de A: sigue cargando sus trozos.
3. Con un formulario a medias: no recarga, dice qué hay en medio y lo escrito sigue ahí.
4. El servidor aún da la anterior: lo dice y recarga una vez como mucho.
5. Sin conexión: ni una petición, y su texto.
6. «Ahora no»: no vuelve hasta la siguiente versión o el día siguiente.

`behaviors:check` no deja esta fila pendiente. Lo que Playwright no prueba es una app instalada en un
iPhone de verdad: dilo en el informe.
