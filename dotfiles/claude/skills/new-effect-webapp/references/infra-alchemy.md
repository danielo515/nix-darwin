# Infraestructura con Alchemy y secretos

Alchemy 2 (beta; se resuelve la última: `npm view alchemy dist-tags.latest`; `@alchemy.run/<proveedor>` a la misma versión que `alchemy`) como infraestructura en Effect. El proveedor y el destino se
preguntan; voice-inbox usa Proxmox con proveedores propios, que **no** se copian.

## Paquete `infra/`

Plantillas en `assets/infra/`:

- `alchemy.run.ts`: `Alchemy.Stack("<proyecto>", { providers, state }, ...)` con estado local
  cifrado (`Alchemy.localState()` + `passphraseEncryption()`, passphrase
  `ALCHEMY_STATE_PASSPHRASE`). Sustituye `providers = Layer.empty` por el proveedor elegido
  (`Cloudflare.providers()` de `@alchemy.run/cloudflare`, AWS…, o un proveedor propio en
  `infra/src/`). Los secretos se leen con `Config.Redacted("NOMBRE")` desde el `.env` raíz.
- `README.md` (plantilla, ver abajo), `package.json` (`@repo/infra`; scripts `plan`/`deploy` con `--env-file ../.env --stage prod`),
  `tsconfig.json`, `gitignore` → `infra/.gitignore` (solo se commitea `.alchemy/state/` y
  `state.format.json`).
- Añade `infra` a `pnpm-workspace.yaml` (lista `packages:`) y a `workspaces` del `package.json`.
  Su `type-check` entra en `pnpm run check`.
- Alternativa: con Cloudflare, stack en la raíz con estado remoto (abajo). Elige uno de los dos
  modelos de estado, no ambos.

`alchemy deploy`/`plan` contra un proveedor real solo con un sí explícito del usuario: crea o
cambia recursos fuera del repo.

## Cloudflare: stack por stages en la raíz (lo habitual)

Plantilla `assets/infra/alchemy.cloudflare.run.ts` → `alchemy.run.ts` en la raíz (como el módulo
`alchemy-cloudflare` de stack-effect, pero con stages). Necesita `assets/scripts/stage-entry.ts`,
`assets/scripts/build-info.ts` y `assets/worker/SecurityHeaders.ts`.

| Stage | Dónde | Lo crea | Lo borra |
| --- | --- | --- | --- |
| `local` | workerd en la máquina, sin cuenta | `pnpm run dev` (`alchemy dev --stage local`) | pararlo |
| `pr-<n>` | `*.workers.dev` | `preview.yml` | `preview.yml` al cerrar el PR |
| `prod` | dominio propio | `deploy.yml` en cada push a `main` | nunca automáticamente |

- Estado: `Alchemy.localState()` en dev; en el resto `Cloudflare.state()` con
  `passphraseEncryption()` (`ALCHEMY_STATE_PASSPHRASE`) y `Layer.orDie` con su razón.
- `local` usa el entry de test y valores locales fijos sin secretos; `deploy`/`plan --stage local`
  se niegan ([security.md](security.md)). `prod` fija `APP_ORIGIN` y `domain`; previews sin
  `APP_ORIGIN`.
- Assets de la SPA: `directory: ./apps/web/dist`, `notFoundHandling: "single-page-application"`,
  `runWorkerFirst` con `/api/*`, `/__test/*` (en todos los stages) y las rutas de MCP/OAuth si las
  hay, `headers` con las reglas de seguridad.
- Bindings: D1 con `migrations`, Durable Objects (sync de LiveStore), Rate Limiting, Cron, y la
  build-info (`BUILD_SHA`/`BUILD_TIME`, [conventions.md](conventions.md)).
- Scripts raíz: `"infra:check": "tsc -p tsconfig.infra.json --noEmit"` (dentro de `check`),
  `"infra:dev": "alchemy dev --stage local"`, `"dev": "pnpm run build && pnpm run infra:dev"`,
  `infra:plan`/`infra:deploy`/`infra:destroy`. `tsconfig.infra.json` incluye `alchemy.run.ts` y
  `scripts/`.
- Siempre `ALCHEMY_TELEMETRY_DISABLED=1 DO_NOT_TRACK=1`; en CI `--yes`; con Playwright
  `--no-input` y un `ALCHEMY_HOME` temporal ([e2e.md](e2e.md)).
- `alchemy destroy` importa el stack pero no ejecuta el programa: no necesita build.
- Probar en el móvil: túnel HTTPS (Tailscale, `bb connect expose`) con una variable de origen
  público para el stage local; con ella, sin login de test.

## Estado sellado en el repo

Solo si despliega una máquina concreta (p. ej. host propio). Si despliega CI (plataforma gestionada),
usa el estado remoto del proveedor y omite `check-state-secrets.sh`, el backup de secretos y esta
sección.

- Cada `alchemy deploy` desde la máquina que despliega deja `infra/.alchemy/state/` cifrado
  (cabecera `alchemy:sealed:...`); se hace commit tras cada deploy.
- `infra/check-state-secrets.sh` (de `assets/infra/`): falla si un registro con `__sealed__` no
  tiene la cabecera sellada, si aparece un prefijo de token conocido, o (con `.env`) si aparece el
  valor de algún secreto del `.env`. Lo ejecutan el pre-commit y CI. Nunca imprime valores.
  Añade los prefijos de token de los proveedores del proyecto.
- GitGuardian marca la cabecera sellada como falso positivo: copia `assets/infra/gitguardian.yaml`
  a `.gitguardian.yaml` y pide al usuario la misma exclusión en el dashboard si lo usa.

## Secretos

- Única fuente: el `.env` raíz (600, en `.gitignore`) de la máquina que despliega. Los `.env.example`
  documentan los nombres, nunca valores.
- Copia cifrada commiteada: `sh infra/secrets-backup.sh` → `infra/secrets.env.enc` (AES-256-CBC,
  PBKDF2-SHA256 600 000 iteraciones, misma passphrase). `--check` dice si está atrasada (el
  pre-commit avisa). `sh infra/secrets-restore.sh` la descifra a `.env` (600) sin pisar uno
  existente sin confirmar.
- La passphrase la guarda el usuario en su gestor de contraseñas; díselo explícitamente.
- Para generar la passphrase sin verla: `printf 'ALCHEMY_STATE_PASSPHRASE=%s\n' "$(openssl rand
  -base64 32)" >> .env` (el usuario la copia luego a su gestor).
- Secretos de CI con `gh secret set` solo con un sí. Tokens de mínimo alcance (fine-grained, solo
  el repo).
- `infra/README.md` desde `assets/infra/README.md`: qué hay, cómo desplegar, backup/restore,
  dónde está la passphrase.
