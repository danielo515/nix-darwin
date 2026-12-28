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

- **Mide antes** con miles de filas y la CPU frenada 4-6 veces: qué tarda, construir los datos o
  pintarlos. Casi siempre es pintar; la consulta (`LIMIT`) se corta solo si los números lo dicen.
- El corte es una función pura del dominio, con tests: cuántas filas, dónde se corta y qué queda. Si
  hay grupos (meses), ninguno sale a medias sin decirlo.
- La lista no va en `history.state` ni en nada que se copie en cada navegación.

## Cómo se comporta

- **Llega más sola** antes del final (`IntersectionObserver` con un margen de una o dos pantallas),
  con el scroll del navegador y sin zona de scroll interior. El observador solo avisa al cambiar: si
  tras cargar el final sigue a la vista, hay que volver a mirar.
- **Siempre hay además un botón** («Ver más …»), para teclado, lector de pantalla y por si lo
  automático no salta. Al pulsarlo, el foco no se pierde y se anuncia cuántas han llegado.
- **El final se dice** («No hay más. Desde marzo de 2021»). Cargando, error con «Reintentar» (se
  conserva lo ya cargado, sin reintentos en bucle) y sin conexión tienen su texto.
- **Volver de un detalle deja la lista donde estaba**: mismas filas y misma posición, también con el
  gesto de atrás de Safari y tras editar o borrar esa fila.
- **Lo que llega de fuera no mueve lo que se lee.** No cuentes con que todos los navegadores anclen
  el scroll: compruébalo en WebKit.
- **Los totales lo cuentan todo**: saldos, sumas, «312 gastos» y exportaciones salen de su propia
  consulta, nunca de las filas pintadas.
- **Saltar** a un año o mes cuando la lista es muy larga; que no aparezca en las cortas. Una lista
  corta se ve como siempre, sin botón ni texto de final.
- Virtualizar (quitar del DOM lo que no se ve) rompe buscar en la página, el lector de pantalla y la
  posición: solo si las medidas lo exigen después de cortar.

## Pruebas (`B-long-lists`)

- **Unitarias** del corte: 0 filas, 1, página justa, página más una, fechas empatadas y una fila
  nueva entre dos páginas (ni repetidas ni perdidas).
- **e2e con miles de filas** (5.000) en los dos motores: nodos al abrir acotados, más al bajar, el
  botón con teclado, el final, volver al mismo sitio, una fila que llega y el total completo.
- **La importación también**: importa un fichero de miles de filas por el camino real, mira la
  pantalla de revisión y abre después la lista. Es por donde llegan los datos de golpe.
- Mide con selectores CSS: los de rol de Playwright recorren todos los nodos y falsean el tiempo.

Si la app aún no tiene ninguna lista que pueda crecer, la fila `B-long-lists` se queda con un
`test.fixme`: `behaviors:check` la nombra en cada pasada con su motivo, el de `mayWait`. **La primera
lista que pueda crecer escribe el test y borra esa línea de `mayWait`**: desde ahí, sin test no hay
`check` en verde.
