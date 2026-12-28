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

Plantillas: `assets/domain/ListWindow.ts` con su test (qué parte se pinta) y
`assets/web/kit/keepPlace.ts` con el suyo (que nada mueva lo que se lee).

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

## Cómo se comporta

- **Llega más sola** antes del final (`IntersectionObserver` con un margen de pantalla y media), con el
  scroll del navegador y sin zona de scroll interior. El observador solo avisa al cambiar: pon un
  centinela nuevo en cada tanda, o se queda callado si el final sigue a la vista.
- **Siempre hay además un botón** («Ver más …»), para teclado, lector de pantalla y por si lo
  automático no salta. Al pulsarlo, el foco va a la primera fila nueva.
- **El final se dice** («No hay más. Desde marzo de 2021»). Cargando, error con «Reintentar» (se
  conserva lo ya cargado, sin reintentos en bucle) y sin conexión tienen su texto. Un tope fijo («las
  últimas 60») no es paginar: lo anterior no se puede ver, y hay que decirlo.
- **Volver arriba es fácil**: un botón flotante, **uno para toda la app** y no uno por lista. Sale
  cuando se ha bajado un par de pantallas y se va al llegar arriba. No tapa el botón principal, la barra de
  pestañas ni un aviso; 44 px, área segura y nombre accesible («Volver arriba»). Lleva al principio de
  verdad: tras un salto hay que poner `latestEntries` a mano (`released` solo suelta `Held`) y comprobar
  que `keepPlace`, que corrige el scroll cuando cambian las filas, no lo deshace. Sin animación larga
  (ninguna con `prefers-reduced-motion`), y el foco va al principio, no se queda en un botón que ya no está.
- **Volver de un detalle deja la lista donde estaba**: mismas filas y misma posición, también con el
  gesto de atrás de Safari y tras editar o borrar esa fila.
- **Lo que llega de fuera no mueve lo que se lee.** Con `keepPlace.ts` la página corrige el scroll
  ella misma y apaga el anclaje del navegador (`overflow-anchor: none`), que no todos tienen. Solo mira su
  lista: **lo que aparezca encima** (un aviso, un banner) lleva `assets/web/kit/comesUnnoticed.ts`. Cada
  pieza pasaba sus tests por separado y, juntas, el aviso de versión nueva movía la lista 84 px.
- **Los totales lo cuentan todo**: saldos, sumas, «312 movimientos» y exportaciones salen de su propia
  consulta, nunca de las filas pintadas.
- **Saltar** a un año o mes cuando la lista es muy larga (más de dos páginas y de un grupo). Una lista
  corta se ve como siempre: sin botones, salto ni texto de final.
- Virtualizar (quitar del DOM lo que no se ve) rompe buscar en la página, el lector de pantalla y la
  posición: solo si las medidas lo exigen después de cortar.

## Pruebas (`B-long-lists`)

- **Unitarias** del corte: 0 filas, 1, página justa, página más una, fechas empatadas y una fila
  nueva entre dos páginas (ni repetidas ni perdidas).
- **e2e con miles de filas** (5.000) en los dos motores: nodos al abrir acotados, más al bajar, el
  botón con teclado (con el `IntersectionObserver` anulado), el final, el salto, volver arriba, volver al
  mismo sitio, una fila que llega y el total completo. Los casos que fallaron: un salto a menos de una
  página de lo más nuevo, y una fila que llega con la primera a medio salir.
- **La importación también**: importa un fichero de miles de filas por el camino real, mira la
  pantalla de revisión y abre después la lista. Es por donde llegan los datos de golpe.
- **Con el aviso de versión nueva a la vista** ([updates.md](updates.md)): ni al salir ni al irse mueve
  la fila que se lee.
- Mide con selectores CSS: los de rol de Playwright recorren todos los nodos y falsean el tiempo.

Si la app aún no tiene ninguna lista que pueda crecer, la fila `B-long-lists` se queda con un
`test.fixme`: `behaviors:check` la nombra en cada pasada con su motivo, el de `mayWait`. **La primera
lista que pueda crecer escribe el test y borra esa línea de `mayWait`**: desde ahí, sin test no hay
`check` en verde.

## Sin verificar

Dilo en el informe hasta que alguien lo pruebe:

- **Volver arriba** es una regla sin plantilla ni código probado detrás: escríbelo y pruébalo tú.
- `ListWindow.ts`, `keepPlace.ts` y `comesUnnoticed.ts` salen de una app donde pasan sus e2e; aquí, ya
  separados, solo tienen tipos, lint y, menos el último, tests unitarios. Tus e2e son su primera prueba
  en un navegador.
- La inercia y el gesto de atrás en un iPhone de verdad, VoiceOver, y una importación en marcha
  mientras se lee.

Límites conocidos de las plantillas: recargar la página pierde el sitio, y si llegan más de
50 filas con la primera a medio salir, lo que se lee cambia.
