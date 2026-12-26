# infra

Alchemy program for __PROJECT__ (provider: __PROVIDER__). It runs only from the machine that holds
the root `.env`: `pnpm --filter @repo/infra run plan` / `run deploy`. State is sealed with
`ALCHEMY_STATE_PASSPHRASE` and committed in `.alchemy/state/` after each deploy;
`check-state-secrets.sh` (pre-commit and CI) checks that it holds no plaintext secret.

## Secrets backup

The root `.env` is the only source of the project's secrets. Its encrypted copy is committed as
`infra/secrets.env.enc` (AES-256-CBC, PBKDF2-SHA256 600 000 iterations, same passphrase).
**Keep `ALCHEMY_STATE_PASSPHRASE` in your password manager.**

```sh
sh infra/secrets-backup.sh           # after changing .env; commit the result
sh infra/secrets-backup.sh --check   # exit 1 when the backup is missing or behind
sh infra/secrets-restore.sh          # on a new checkout; writes .env (600), asks before replacing
```

Neither script prints a secret.
