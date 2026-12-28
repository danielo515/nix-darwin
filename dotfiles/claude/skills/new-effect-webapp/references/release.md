# CI y despliegue según el proyecto

Todo parte de la pregunta de la entrevista **«¿en qué plataforma se despliega?»** (casi siempre Cloudflare). De ella cuelga el flujo
de merge a `main`. Lo único común es el CI de PR.

## Común: CI de PR (`assets/workflows/ci.yml`)

Copia a `.github/workflows/ci.yml` y sustituye los `__PLACEHOLDER__`. Hace `check`,
`format:check`, `check-state-secrets.sh` (solo con infra sellada), `integrity` (solo con anti-slop),
`test`, `build`, `scan:bundle` (con login de test), el test del borrado de ramas y el e2e
(Playwright contra el stage local, sin credenciales) en cada PR. **Borra los pasos que no
apliquen** (marcados `__IF_…__`). También es un workflow reutilizable (`workflow_call`) que los
despliegues invocan para no duplicar pasos. Node con `node-version: "24"` (no `engines`, que
cogería la última).

- Permisos `contents: read`; acciones fijadas por SHA (`sh scripts/pin-actions.sh .github/workflows/*.yml`
  convierte `@LATEST` en `@<SHA> # <tag>` del último tag). `fetch-depth: 0` porque `integrity`
  compara con `origin/main`. Sin credenciales de modelo: Jev solo en pre-push.
- Con un sí, en el repo: `gh api -X PUT repos/<o>/<r>/actions/permissions/workflow -f default_workflow_permissions=read`.

## Un flujo de merge por modelo (copia solo el que aplica)

| Modelo | Plantilla | Qué pasa en cada merge a `main` | Qué NO se copia |
| --- | --- | --- | --- |
| Cloudflare / otra plataforma gestionada (Fly, Vercel…) | `deploy-managed.yml` | CI y deploy desde CI | tarball, manifest, GitHub release, updater |
| Host propio | `deploy-self-hosted.yml` + `assets/updater/` | CI, GitHub release `vX.Y.<run>` con tarball y manifest | — |

Los `deploy-*` llaman a `ci.yml` (`uses: ./.github/workflows/ci.yml`) y despliegan solo si pasa.
Aparte, en cualquier modelo: `delete-merged-branches.yml` ([branches.md](branches.md)) y, con
Cloudflare + Alchemy, `preview.yml` (abajo).
Secretos de Actions, creación del repo y primer despliegue: solo con un sí explícito.

### Plataforma gestionada (`deploy-managed.yml`)

Dos variantes; pregunta cuál: **A) Alchemy** (`alchemy deploy --stage prod --yes` en CI) con
**estado remoto** del proveedor (`Cloudflare.state()` + `passphraseEncryption()`), no el estado
sellado local; **B) despliegue nativo** (`wrangler deploy`, `flyctl deploy`…), sin Alchemy. Sin
GitHub release, sin versionado propio, sin updater (la versión la da `/api/version`, ver
[conventions.md](conventions.md)).

- El job de deploy **construye** (los artefactos no se commitean: en bocado un preview falló por
  desplegar sin `pnpm run build`) y repite `scan:bundle` sobre lo construido en ese commit.
- **Smoke check** tras desplegar: `/api/health` responde `ok`, `/api/version` da el commit desplegado, `POST /__test/login` da 404 y `/` y
  `/api/health` llevan CSP, HSTS, `nosniff` y COOP ([security.md](security.md)).
- Telemetría de Alchemy off (`ALCHEMY_TELEMETRY_DISABLED=1`, `DO_NOT_TRACK=1`).
- `paths-ignore` para cambios solo de docs y hooks; `concurrency` sin cancelar a medias.

### Secretos en GitHub Environments

- Todo secreto en un **Environment** (`production`, `preview`), **ninguno a nivel de repo**: los
  secretos de repo llegan a todos los jobs, previews incluidos. `production` restringido a `main`.
- `assets/scripts/generate-secrets.sh <env>` (con un sí): genera los aleatorios con openssl
  directamente en el Environment sin mostrarlos, conserva los existentes, `--rotate`, nunca rota
  `ALCHEMY_STATE_PASSPHRASE` y deja su copia en `.secrets/` (git-ignored, 600) para el gestor de
  contraseñas. El nombre es **`ALCHEMY_STATE_PASSPHRASE`**: es el único que lee
  `passphraseEncryption()` (en bocado se usó otro nombre y hubo que corregirlo).
- Los que solo tiene el usuario (token y cuenta del proveedor, claves de terceros) los añade a
  mano. Documenta cada secreto y variable en `.docs/development/secrets.md`: qué es, dónde vive,
  cómo rotarlo y qué pasa si se pierde.
- Permisos por defecto del `GITHUB_TOKEN` en solo lectura (comando de arriba, con un sí).

### Previews por PR (`preview.yml`, solo Cloudflare + Alchemy, opcional)

Un stage `pr-<n>` en `workers.dev` tras pasar `ci` (`workflow_run`), destruido al cerrar el PR,
comentario con la URL. **Desactivadas hasta que la variable de repo `PREVIEWS_ENABLED` sea `true`**:
sin credenciales de preview, cada PR mostraría un preview fallido.

- Un preview ejecuta el código del PR con un token: ese token **no debe poder tocar producción**.
  Secretos propios `PREVIEW_CLOUDFLARE_API_TOKEN`/`PREVIEW_CLOUDFLARE_ACCOUNT_ID` solo en el
  Environment `preview`; idealmente otra cuenta de Cloudflare (los permisos de Workers/D1/DO son de
  cuenta entera); token sin permisos de zona.
- Pasos de confianza (vienen de la rama por defecto) antes del código del PR: el stage es
  `pr-<número>`; el token no ve la zona de producción (falla cerrado si la API no responde bien);
  si existe la variable `PRODUCTION_CLOUDFLARE_ACCOUNT_ID`, la cuenta no es esa.
- Solo PRs de ramas del repo (nunca forks); un run de CI que acaba con el PR cerrado no resucita
  el stage; `destroy` hace checkout de la rama base y no necesita build.
- Valores propios del preview (`generate-secrets.sh preview`) y claves de terceros con tope bajo.

### Primer despliegue (manual, una vez; documéntalo en `.docs/development/deploying.md`)

1. Zona del dominio en Cloudflare y token de producción con los permisos mínimos (Workers scripts
   y rutas, DO, D1, Secrets Store, DNS de la zona).
2. Environments `production` (y `preview`) con sus secretos y variables.
3. `alchemy plan --stage prod` desde la máquina del usuario y revisar.
4. Merge a `main` (o lanzar `deploy` a mano). Con passkeys: abrir el enlace del primer admin.
5. Rollback = revertir en `main`; las migraciones no se deshacen, así que deben ser compatibles
   con el Worker anterior.

### Host propio (`deploy-self-hosted.yml`) — el «despertador automático»

Solo aquí aplican el tarball, el manifest y el updater (lo de voice-inbox). Versión
`__MAJOR_MINOR__.<run_number>`, tag `vX.Y.Z`; el job `release` es el único con `contents: write` y
no ejecuta nada del repo. Un timer de systemd se despierta cada 5 minutos, consulta la última
release con un token de solo lectura e instala si hay una nueva; CI nunca entra en la máquina.
Plantillas en `assets/updater/`:

- `app-update.sh` → `/usr/local/bin/<proyecto>-update`: solo releases publicadas (ni draft ni
  prerelease) con tag `vX.Y.Z`, commit alcanzable desde `main` (API `compare`), versión mayor que
  la instalada, SHA256 del manifest; instala en `/opt/<p>/releases/<v>`, cambia el enlace
  `current`, reinicia el servicio, comprueba `/health` 30 s y si falla vuelve atrás y marca
  `failed-<v>` para no reintentarla. Deja `status.json` en `/var/lib/<p>-update`. Guarda tres.
- `app.service`, `app-update.service`, `app-update.timer` → `/etc/systemd/system/`.
- `GITHUB_TOKEN` fine-grained, `contents:read`, solo ese repo, en `/etc/<p>/updater.env` (600).
  Si hay Alchemy, que lo provisione; si no, paso manual documentado.
- Requiere `jq`, `curl`, Node en el host y `GET /health`. Una release que necesite configuración
  nueva exige desplegar antes la infra. Sin firma de releases (decisión de voice-inbox): dilo al
  usuario por si quiere firma.
