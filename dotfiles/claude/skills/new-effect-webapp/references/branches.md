# Ramas, limpieza y orquestación con hilos

## Flujo de ramas

- `main` = producción: cada push despliega (si hay deploy). Nadie salvo el usuario (o el hilo
  orquestador con su permiso) fusiona o empuja a `main`.
- Opcional (pregúntalo): ramas largas de integración/prueba (p. ej. `staging`, `integration`) donde
  se fusionan las ramas de trabajo para probarlas juntas antes de `main`. Se protegen del borrado.
- Ramas de trabajo cortas, una por tarea; se fusionan por PR o en local y se empuja `main`.

## Borrar ramas fusionadas

«Automatically delete head branches» de GitHub solo actúa en PRs fusionados en GitHub. Si también
se fusiona en local y se empuja `main`:

- `assets/workflows/delete-merged-branches.yml` + `assets/scripts/delete-merged-branches.sh` y su
  `.test.sh` (cópialos a `scripts/`, `chmod +x`). En cada push a `main` borra en origin las ramas
  cuya punta está en el `main` nuevo y no estaba en el anterior (no borra una rama recién creada
  desde `main`, ni las fusionadas en pushes anteriores).
- Nunca borra `main`, las de `PROTECTED_BRANCHES` (rellena el placeholder del workflow con las
  ramas largas) ni la cabeza o la base de un PR abierto (borrar una base cerraría el PR apilado).
  Si no puede listar los PRs abiertos, no borra nada.
- `--dry-run` para probar; el test crea un repo desechable y corre en CI
  (`bash scripts/delete-merged-branches.test.sh`).
- Activa también «Automatically delete head branches» en el repo (con un sí).

## Previews por PR

Ver [release.md](release.md) («Previews»): desactivadas hasta `PREVIEWS_ENABLED=true`.

## Orquestación con hilos de bb (si el usuario trabaja así)

Si el proyecto se va a desarrollar con un hilo orquestador y varios hilos trabajadores de bb, deja
escrito en AGENTS.md (o en `.docs/agents/`) y en los prompts de los hilos:

- Crear los hilos trabajadores siempre con `--parent-self`, para que informen al orquestador y no
  al usuario (un hilo sin padre notificó al usuario, este lo tomó por el orquestador y acabó
  empujando a `main`).
- Cada prompt de trabajador dice: no pedir decisiones al usuario (decide y explícalo), no fusionar
  ni empujar a `main` ni a las ramas largas, no reiniciar servicios compartidos (túneles, etc.),
  informar al orquestador.
- Un hilo por área, cada uno en su worktree y rama; el orquestador fusiona, verifica, despliega y
  habla con el usuario, y delega hasta los arreglos pequeños al hilo dueño del área.
- Cada trabajador ejecuta `pnpm run check`, `test` y `e2e` antes de dar su rama por buena; los
  stages locales aislados ([e2e.md](e2e.md)) permiten e2e en paralelo en varios worktrees.
- Archivar los hilos terminados o superados.
