# e2e con Playwright contra el stage local

Por defecto en toda web-app con UI. Implementación de referencia (solo lectura):
`~/GIT/bocado` (`playwright.config.ts`, `e2e/`, `.docs/development/testing.md`).

## Qué se monta

- `@playwright/test` (última) como devDependency raíz; `e2e/` con su `tsconfig.json` (extiende
  `base.json`, `lib: ["ES2023","DOM"]`, `types: ["node"]`) y `"e2e:check": "tsc -p e2e/tsconfig.json --noEmit"`
  dentro de `type-check`, para que el lint y los tipos cubran los tests.
- Scripts: `"e2e": "pnpm run build && playwright test"` y, si hay capturas de referencia,
  `"e2e:visual:update": "pnpm run build && playwright test e2e/visual.test.ts --update-snapshots=changed"`.
- Plantillas en `assets/e2e/`: `playwright.config.ts`, `local-stage.ts` (lanza `alchemy dev --stage local`),
  `workers.ts`, `csp.ts`, y `deploys.ts` con `app-update.test.ts` ([updates.md](updates.md)) y
  `long-lists.test.ts` y `back-to-top.test.ts` ([lists.md](lists.md)).
  `.gitignore`: `playwright-report`, `test-results`.
- Proyectos: `webkit-iphone` (iPhone 15; WebKit hace de Safari iOS), `chromium-mobile` (Pixel 7) y,
  si hay layout de escritorio, `chromium-desktop`. Ajusta al dispositivo principal de la entrevista.
- CI: el bloque `__IF_E2E__` de `assets/workflows/ci.yml` (caché de navegadores por versión,
  `install-deps` aunque haya caché, informe como artefacto si falla).
- Regla de AGENTS.md: **`pnpm run e2e` en local antes de cada push**. No va en el pre-push (tarda
  minutos), pero un e2e rojo no debe llegar a un PR.

## Lecciones que costaron iteraciones (aplícalas de serie)

- **Stage aislado.** `local-stage.ts` da a Alchemy su propio `ALCHEMY_HOME` y `XDG_STATE_HOME`
  en un temporal (si no, se engancha al sidecar de otro checkout/worktree), telemetría off, y
  Playwright lee la URL de la línea `ready at http://localhost:<port>` (el puerto puede variar).
  `reuseExistingServer: false`: nunca reutilizar un servidor que puede ser de otro checkout.
- **Workers según CPU** (`workers.ts`): 3 con ≥4 núcleos, si no 1. El runner de GitHub tiene
  2 vCPU y el WebKit de Linux renderiza por software: con más workers los tests de WebKit se
  ahogan y fallan como «Target page, context or browser has been closed».
- **Rutas ASCII** para perfiles y ficheros temporales de WebKit: con un título de test con tildes
  en la ruta, WebKit no arranca en Linux («Invalid byte sequence in conversion input»). Usa
  `testInfo.testId`, no el título.
- **Cada WebKit, con su carpeta** (macOS): aunque el perfil sea nuevo, WebKit junta el almacenamiento de
  todos en `~/Library/WebKit` y nunca lo vacía. Con los restos de cinco días, la primera escritura grande
  tardaba 6-14 s. En `launchPersistentContext`, `env: { ...process.env, CFFIXED_USER_HOME: profile }`, y
  borra el perfil al cerrar.
- **Los dispositivos de un test se cierran uno tras otro**, no a la vez: en macOS, el servicio del
  portapapeles puede caerse al cerrarse varios WebKit, y entonces ninguno abre durante un rato. Falta medir
  cuánto ayuda.
- **Una sola mirada**: nada de `isVisible()` para esperar y otra vez para decidir, y menos si hay una
  navegación en medio: entre las dos, la pantalla cambia. Espera a estar en la página y decide con lo que
  devolvió esa espera (`textContent()` de `a.or(b)`).
- **Diferencias de WebKit de Playwright con Safari iOS**: no envía cookies `Secure` a
  `http://localhost` (dale la cookie sin `Secure` en el proyecto WebKit); los contextos efímeros no
  tienen OPFS (LiveStore cae a memoria sin fallar: usa `launchPersistentContext` con perfil nuevo);
  `context.setOffline(true)` no corta WebSockets (ni en Chromium los de workers): para pruebas sin
  red, un proxy TCP que el test corta.
- **CSP vigilada en todos los tests** (`csp.ts`): cualquier violación (consola de páginas, workers
  y service worker, y eventos `securitypolicyviolation`) falla el test. Las capturas en WebKit
  pasan por `screenshot`/`expectScreenshot` de `csp.ts` (Playwright inyecta un `<style>` que la CSP
  rechaza).
- **Sin reintentos, sin `waitForTimeout`, sin subir timeouts**: `retries: 0`, `forbidOnly: true`;
  selectores por rol y nombre accesible; esperar a lo que vería el usuario. Un test intermitente
  es un bug (en bocado lo era: LiveStore perdía commits al cerrar la pestaña, ver
  [livestore.md](livestore.md)).
- **Login de test**: cada test crea su usuario con `POST /__test/login` (fixture), así cada test
  tiene sus datos. WebKit no tiene autenticador virtual; los flujos de passkey se prueban en Vitest
  con un autenticador software y en Chromium con el autenticador virtual de DevTools. Barreras en
  [security.md](security.md).
- **Capturas de referencia** (`visual.test.ts`) solo en macOS (Linux renderiza texto distinto;
  CI las salta) y en los móviles; `maxDiffPixelRatio` pequeño.
- `locale` y `timezoneId` fijos en la config (idioma de la UI, zona de los usuarios).

## Comportamientos que no se pueden romper

`.docs/product/behaviors.md` (plantilla `assets/docs/behaviors.md`): tabla de comportamientos
diarios con id `B-…` y sus ficheros de test; cada test acaba su título en `@B-id` y
`pnpm run behaviors:check` (`assets/scripts/behaviors-check.ts`, dentro de `check`) falla si falta
alguno o sobra un id. Empieza con los 3-5 que salgan de los ejemplos de uso de la entrevista.

Tres filas vienen puestas y el script las exige en toda app con UI: `B-app-update`
([updates.md](updates.md)) y `B-back-to-top` ([lists.md](lists.md)), que no pueden quedar pendientes, y
`B-long-lists`, que solo espera (`test.fixme` y su línea en `mayWait`) mientras no haya ninguna lista que pueda crecer. Los
tests unitarios de las piezas no llevan esos ids: uno solo que corra haría pasar la fila por probada.
Sin e2e, sus tests van en Vitest. Lo pendiente se nombra en cada pasada.
