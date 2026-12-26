# Seguridad: auth, login de test, cabeceras

Implementación de referencia (solo lectura): `~/GIT/bocado` (`apps/worker/src/{Passkeys,Invites,
Sessions,Origins,SecurityHeaders,ResponseHeaders}.ts`, `.docs/development/architecture.md`).
Hacerlo bien desde el principio evita la ronda de auditoría que en bocado costó varios commits.

## Auth (según la entrevista)

- **Passkeys + invitaciones** (recomendado para apps de pocos usuarios conocidos: familia,
  equipo): sin contraseñas ni email. `@simplewebauthn/server` en el Worker y
  `@simplewebauthn/browser` en el cliente.
  - El admin crea la cuenta y obtiene un enlace de un solo uso `<origin>/invite#<token>` (token en
    el fragmento: nunca llega a logs), caduca (7 días); en la base de datos solo su HMAC.
  - Primer admin: `<origin>/invite#<ADMIN_BOOTSTRAP_TOKEN>` (secreto del deploy), válido solo
    mientras no exista ningún admin. En el stage local, token aleatorio en cada arranque impreso
    una vez en el log, nunca fijo en el repo.
  - Passkeys descubribles con verificación de usuario; entrar sin nombre de usuario; todo fallo
    responde el mismo error. El reto viaja en un ticket firmado (HMAC, 5 min) hasta que se verifica,
    así iniciar sesión no escribe nada.
  - Relying party = `APP_ORIGIN` en `prod`; en previews y local, el host de la petición (una
    passkey de preview no vale en prod). Detrás de un túnel (Tailscale, bb connect) hace falta una
    variable de origen público, y entonces el login de test se apaga.
- **OAuth/OIDC externo** o **sin auth**: si la entrevista lo elige; el resto de esta guía aplica igual.
- **MCP para asistentes** (si se pide): endpoint `/mcp` en el Worker, protegido con un servidor
  OAuth 2.1 propio (metadatos RFC 8414/9728, página de consentimiento en la SPA, grants revocables
  desde la app, tokens guardados como HMAC), lectura primero y escritura como permiso aparte.
  Nombres de herramientas y descripciones en inglés. Añade sus rutas a `runWorkerFirst`.

## Sesiones y peticiones

- Cookie de sesión aleatoria guardada solo como HMAC (`SESSION_SECRET`), nombre `__Host-<app>_session`
  en https (nombre simple solo en `http://localhost`), `HttpOnly`, `Secure`, `SameSite=Lax`.
- CSRF: el Worker rechaza (403) cualquier petición no-GET cuyo `Origin` sea otro sitio, y un
  WebSocket cuyo `Origin` no sea el de la app (un handshake sin `Origin` se rechaza).
- Límites: Workers Rate Limiting en `/api/auth/*` (p. ej. 30/min por IP; más alto en local, donde
  todos los e2e vienen de localhost), tope de tamaño de cuerpo (16 KiB), Cron que borra filas de
  auth caducadas, y topes de coste por usuario/día y globales si hay IA de pago.
- Rutas: decodifica la URL una vez con `Schema` y no reenvíes la petición del cliente a un Durable
  Object; construye una nueva desde la sesión (evita que `//api` o `;` salten guardas).

## Login de test imposible en producción (7 barreras)

Solo si hay e2e con usuarios. `POST /__test/login` crea un usuario de prueba (opcional `isAdmin`).
No quites ni rebajes ninguna barrera: necesitar el login de test en otro sitio es una cuestión de
diseño, no un arreglo de lint.

1. **Carpeta aparte**: `apps/worker/src/testing/`.
2. **Entry aparte**: solo `apps/worker/src/testing/main.test-entry.ts` la importa; `main.ts` nunca.
3. **Regla de lint**: `no-restricted-imports` prohíbe importar `testing/` fuera de esa carpeta (ya
   en `assets/oxlint.config.ts`).
4. **Guarda en runtime**: el entry de test no arranca sin `LOCAL_TEST=1` y sirve la ruta solo con
   `TEST_LOGIN=1`.
5. **Escaneo del bundle**: el código lleva un marcador (`<PROYECTO>_TEST_ONLY_<hex>`);
   `pnpm run scan:bundle` (`assets/scripts/scan-bundle.ts`, necesita `esbuild`) falla si está en el
   bundle de producción (empaquetado sin tree-shaking) o en `apps/web/dist`. Corre en CI y otra vez
   en cada job de deploy justo antes de desplegar.
6. **Comprobación tras el deploy**: el smoke check exige 404 en `POST https://<dominio>/__test/login`
   (por eso `/__test/*` está en `runWorkerFirst` en todos los stages: si no, la SPA respondería 200).
7. **Entry solo en dev**: `scripts/stage-entry.ts` elige el entry; el de test solo con
   `alchemy dev --stage local`; `alchemy deploy/plan --stage local` se para antes de crear nada.
   `scan:bundle` también falla si un deploy de cualquier stage recibiría el entry de test o si otro
   fichero fuera de la lista permitida lo nombra.

Documenta las 7 en `.docs/development/testing.md` y una línea en AGENTS.md.

## Cabeceras de seguridad

Una sola política en `apps/worker/src/SecurityHeaders.ts` (`assets/worker/`): los assets la reciben
como reglas `_headers` (`assets.headers` en `alchemy.run.ts`) y las respuestas del Worker (API,
rechazos, 404, 500) por un middleware global (`assets/worker/ResponseHeaders.ts`; deja pasar el 101
de WebSocket).

- CSP estricta: `default-src 'self'`, sin `unsafe-inline` ni `eval`; `wasm-unsafe-eval` solo si hay
  WebAssembly (SQLite de LiveStore); `frame-ancestors 'none'`, `base-uri 'none'`, `object-src 'none'`;
  los atributos `style` inline que ponga la librería de UI, por hash con `'unsafe-hashes'` y un test
  que recalcule el hash.
- HSTS (`max-age=31536000; includeSubDomains`, sin `preload`) **solo en https**: nunca en
  `http://localhost` (fija localhost a https un año).
- `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`,
  `Referrer-Policy: strict-origin-when-cross-origin` (no `no-referrer`: algunos navegadores mandan
  `Origin: null` en POST del mismo origen y la guarda CSRF los rechazaría), `Permissions-Policy` con
  todo apagado salvo lo que la app usa, `Cross-Origin-Opener-Policy: same-origin`.
- Pruebas: el vigilante de CSP en todos los e2e ([e2e.md](e2e.md)), un e2e de cabeceras y el smoke
  check tras cada deploy (`assets/workflows/deploy-managed.yml`).
