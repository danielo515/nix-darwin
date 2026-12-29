# Listas que pueden crecer

De serie: **una lista que puede crecer nunca se pide ni se pinta entera.** Con diez filas de prueba
no se nota; tras importar años de datos, la app se queda clavada.

## Cuándo aplica

- **Sí**: toda lista cuyo largo depende de los datos de la gente o de una importación. También las
  secundarias: comentarios, actividad, historial, avisos, resultados de búsqueda, selectores con
  datos propios, tablas de administración, respuestas de herramientas MCP y la revisión de una
  importación.
- **No**: las que fija el código o una regla del dominio (los 12 meses, los idiomas). Se apunta su
  máximo; «ahora hay pocas» no es un máximo.

El **inventario** sale de la entrevista y vive en `.docs/development/architecture.md`: lista, filas
esperadas en un año y tras importar, cómo se corta, test. Cada lista nueva añade su línea.

## Qué camino

| Dónde están los datos | Qué se corta |
| --- | --- |
| En el servidor | La respuesta: cursor en el contrato de la API |
| En el dispositivo (local-first) | El pintado; la consulta solo si lo pide la medida |

### Desde el servidor

`assets/domain/Page.ts` (`pageQuery`, `pageOf`, `cutPage`) en `packages/domain/src/`, y
`assets/domain/Page.test.ts` en `packages/domain/test/`: ese test recorre la `Api` y falla si un
endpoint responde una lista entera sin decir por qué está acotada (`BoundedList`). No lo rebajes.

- **Orden estable y total**: el campo por el que se ordena y, al final, el id, que deshace los
  empates; los dos en el mismo sentido y con un índice en ese orden.
- **Cursor, nunca `OFFSET`** sobre datos que cambian: una fila nueva repite o se salta otras, y cada
  página cuesta más que la anterior. Se leen `size + 1` filas para saber si hay más:

  ```sql
  SELECT … WHERE owner_id = ? AND (day, id) < (?, ?) ORDER BY day DESC, id DESC LIMIT ?
  ```

- El **tamaño máximo lo pone el servidor**. Un cursor que no se entiende es un 400, no la primera
  página. Los permisos se comprueban en cada página: el cursor no da acceso a nada.
- Filtrar, buscar y ordenar también van en el servidor: hacerlo sobre lo ya cargado miente. Al
  cambiar el filtro se empieza sin cursor.
- El cliente quita repetidos por id: si cambia el campo del orden, una fila puede salir dos veces.

### Local-first

Plantilla: `assets/domain/ListWindow.ts` con su test (qué parte se pinta). Las del kit, [abajo](#piezas).

- **Mide antes** con miles de filas y la CPU frenada 4-6 veces. En una app real con 5.000 filas pintar
  era casi todo: abrir pasó de 19 s a 2,4 s, y una fila nueva, de 26 s a 1,1 s. La consulta (`LIMIT`) se
  corta solo si los números lo dicen.
- **La ventana se guarda por las filas de sus extremos, no por posiciones**: así no se mueve cuando otras
  llegan, cambian o se borran. Tiene tres estados: `Latest` (desde la más nueva), `Held` (alguien lee más
  abajo: lo nuevo espera a que vuelva arriba) y `Jumped` (desde donde saltó, con «Ver más recientes»).
- De 50 en 50, unas cuatro pantallas. Al volver arriba entra como mucho una página más, aunque haya llegado
  una importación entera.
- Si hay grupos (meses), el que sale a medias dice cuántas filas le faltan.
- La lista no va en `history.state` (con 5.000 filas eran 14 MB en cada navegación) ni en comparaciones
  profundas; los formateadores de `Intl` se crean una vez, no por fila.

## Piezas

De `assets/web/kit/` a `apps/web/src/kit/`, y sus tests de `assets/web/test/` a `apps/web/test/`. Con los
datos en el servidor valen igual: `sought` vuelve a la primera página.

| Fichero | Qué es | Dónde se monta |
| --- | --- | --- |
| `keepPlace.ts` | Guarda el sitio de quien lee la lista y lo devuelve al volver de un detalle | El `main` de la página con la lista |
| `BackToTop.ts`, `backToTop.css`, `pageTop.ts` | El botón de volver arriba, y cómo se sube | El armazón de la app, una vez |
| `keepStill.ts` | Lo que entra encima no mueve lo que se está usando | El `main` de todas las demás páginas |
| `comesUnnoticed.ts` | Un aviso que sale o se va encima no mueve a quien lee más abajo | El propio aviso |

Copia todas: se importan entre sí. `KeepPlace` y `KeepsStill` **nunca en la misma página**: corregirían dos
veces, y `KeepPlace` ya pone en marcha su parte. Miden desde el padre del `main`, donde salen la barra y los
avisos, así que el armazón es una columna y **el `main` la llena**; si no, el margen de un título falsea la
medida y en una página corta no hay sitio para corregir:

```css
.shell { display: flex; flex-direction: column; min-height: 100dvh; }
.shell > main { flex: 1; }
```

Son para `effect/ui`; con React,
la parte de DOM vale igual dentro de un hook. Así se conecta la lista:

```ts
h.main.onMount(KeepPlace().pipe(Mount.map((news) => messages[news]))) // y `overflow-anchor: none`
// passed → held(places, window) · ahead → released(places, window) · sought → latestEntries
h.section.attrs({
  "data-place-list": Predicate.isTagged(window, "Jumped") ? "holds" : "pushes",
  "data-place-jump": `${jumps}`, // suma uno en cada salto
})
h.li.attrs({ tabindex: "-1", "data-place-row": entry.id })
```

`sought` es quien pide volver arriba. Sin él, tras un salto se llegaría al principio de la parte antigua.

## Cómo se comporta

- **Llega más sola** antes del final (`IntersectionObserver` con un margen de pantalla y media), con el
  scroll del navegador y sin zona de scroll interior. El observador solo avisa al cambiar: pon un
  centinela nuevo en cada tanda, o se queda callado si el final sigue a la vista.
- **Siempre hay además un botón** («Ver más …»), para teclado, lector de pantalla y por si lo
  automático no salta. Al pulsarlo, el foco va a la primera fila nueva.
- **El final se dice** («No hay más. Desde marzo de 2021»). Cargando, error con «Reintentar» (se
  conserva lo ya cargado, sin reintentos en bucle) y sin conexión tienen su texto. Un tope fijo («las
  últimas 60») no es paginar: lo anterior no se puede ver, y hay que decirlo.
- **Volver arriba es fácil**: un botón flotante, **uno para toda la app** y no uno por lista.
  - Sale al bajar dos pantallas y se va al volver a la primera, así no parpadea en una raya. Lo dice el
    navegador al cruzar dos marcas: nada corre en cada scroll.
  - **Un solo `IntersectionObserver` para las dos marcas**, que decide con lo que trae cada aviso (su
    rectángulo y el de la pantalla), por orden de `time`, y al que se vuelve a preguntar cuando una marca se
    pinta o cambia de tamaño. Con «no se ve» a secas falla de tres formas: WebKit lo dice, sin tamaño, de
    lo que aún no ha pintado mientras cargan los estilos (el botón parpadeaba al abrir); entre dos
    observadores no hay orden; y Chromium junta por marca los avisos atrasados.
  - Abajo a la izquierda, sobre las pestañas: ahí las filas no tienen importes. 44 px, área segura y
    nombre accesible. Si flota algo más (un «Deshacer»), se sube (`--to-top-lift`).
  - No está con el teclado abierto ni mientras se enseña un aviso: quien lo trae a la vista pone
    `data-showing-answer` en `<html>` hasta que la persona toca o mueve la página.
  - Lleva al principio de verdad, con lo más nuevo, también tras un salto. Hasta cuatro pantallas se
    desliza; más, o con `prefers-reduced-motion`, al momento. El foco va al `h1` de la página.
  - **Tocar la pestaña de la página en la que ya se está hace lo mismo** (`GoToTop`). Desde una página de
    dentro, la pestaña sigue yendo a la suya.
- **Volver de un detalle deja la lista donde estaba**: mismas filas y misma posición, también con el
  gesto de atrás de Safari y tras editar o borrar esa fila.
- **Lo que llega de fuera no mueve lo que se lee.** Con `keepPlace.ts` la página corrige el scroll
  ella misma y apaga el anclaje del navegador (`overflow-anchor: none`), que no todos tienen. Solo mira su
  lista: **lo que aparezca encima** (un aviso, un banner) lleva `comesUnnoticed.ts`. Cada pieza pasaba
  sus tests por separado y, juntas, el aviso de versión nueva movía la lista 84 px. Si cambias algo de ahí:
  - Lo que llega tarde, un segundo después de volver de un detalle, también cuenta.
  - Safari hace scroll por píxeles enteros: lo que falta de una corrección se suma a la siguiente, o muchos
    cambios pequeños acaban moviendo la lista.
  - **Nunca leas todas las filas en cada scroll.** Con 5.000 y la CPU frenada 5 veces, un fotograma pasó
    de 14 a 30 ms; con 400 filas no se nota.
- **Ni mueve lo que se usa.** Si algo entra encima de un formulario, el botón se va de debajo del dedo y
  el toque se pierde. `keepStill.ts` hace el scroll en el mismo turno, también arriba del todo, con el
  dedo puesto y cuando lo que entra está encima del `main`. Si nadie usa la página, lo nuevo entra como
  siempre.
- **Los totales lo cuentan todo**: saldos, sumas, «312 movimientos» y exportaciones salen de su propia
  consulta, nunca de las filas pintadas.
- **Saltar** a un año o mes cuando la lista es muy larga (más de dos páginas y de un grupo). Una lista
  corta se ve como siempre: sin botones, salto ni texto de final.
- Virtualizar (quitar del DOM lo que no se ve) rompe buscar en la página, el lector de pantalla y la
  posición: solo si las medidas lo exigen después de cortar.

## Pruebas (`B-long-lists`)

- **Unitarias** del corte: 0 filas, 1, página justa, página más una, fechas empatadas y una fila
  nueva entre dos páginas (ni repetidas ni perdidas).
- **e2e con miles de filas** (5.000) en los dos motores. `assets/e2e/long-lists.test.ts` trae lo común:
  cortada al abrir, más al bajar, el botón con teclado, volver al mismo sitio, lo que entra tarde o poco a
  poco, y volver arriba. Añade tú el final, el salto (y volver arriba desde él), una fila que llega de
  otro dispositivo (también mientras se sube), sin conexión y el total completo. Los casos que
  fallaron: un salto a menos de una página de lo más nuevo, y una fila que llega con la primera a medio
  salir.
- **Volver arriba** tiene su fila, `B-back-to-top`, desde el primer día: `assets/e2e/back-to-top.test.ts` vale
  con cualquier página y fuerza los dos casos raros, los estilos que llegan tarde y los avisos atrasados.
- **La importación también**: importa un fichero de miles de filas por el camino real, mira la
  pantalla de revisión y abre después la lista. Es por donde llegan los datos de golpe.
- **Con el aviso de versión nueva a la vista** ([updates.md](updates.md)): ni al salir ni al irse mueve
  la fila que se lee.
- **Botones bajo algo que llega tarde**: el del aviso de versión ya viene en `app-update.test.ts`. En las
  demás páginas, con el dedo puesto en el botón (`mouse.down`), entra lo de
  encima, se levanta el dedo y cuenta como un toque.
- **Mide el scroll a mano con las 5.000 filas ya pintadas** y la CPU frenada, antes y después de tocar estas
  piezas: ningún test con pocas filas avisa.
- Mide con selectores CSS: los de rol de Playwright recorren todos los nodos y falsean el tiempo.

Si la app aún no tiene ninguna lista que pueda crecer, la fila `B-long-lists` se queda con un
`test.fixme`: `behaviors:check` la nombra en cada pasada con su motivo, el de `mayWait`. **La primera
lista que pueda crecer escribe el test y borra esa línea de `mayWait`**: desde ahí, sin test no hay
`check` en verde.

## Sin verificar

**Nada de esto se ha probado en un iPhone de verdad**, solo en WebKit y Chromium de Playwright. Dilo en el
informe y deja los pasos en `.docs/development/testing.md`: en una lista de cientos de filas, un impulso
largo con el dedo; entrar en una fila y volver con el gesto de atrás; volver arriba con el botón y con la
pestaña; y escribir en un formulario mientras entra algo encima. Tampoco están comprobados VoiceOver ni
una importación en marcha mientras se lee.

Límites conocidos de las plantillas:

- Recargar la página pierde el sitio.
- Si llegan más de 50 filas con la primera a medio salir, lo que se lee cambia.
