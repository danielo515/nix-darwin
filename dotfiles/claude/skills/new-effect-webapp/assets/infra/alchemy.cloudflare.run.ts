// Template: stage-driven Alchemy stack for Cloudflare at the repo root (references/infra-alchemy.md).
//   local   `alchemy dev --stage local` only: workerd on this machine, the test entry, no account.
//   pr-<n>  previews on workers.dev (preview.yml), production code.
//   prod    the custom domain (deploy.yml).
// Remove the D1 / Durable Object / assets parts the project does not use. Secrets come from the
// deploy's environment (GitHub Environment secrets) through Config.Redacted.
import * as Alchemy from "alchemy";
import { passphraseEncryption } from "alchemy/State/PassphraseEncryption";
import * as Cloudflare from "@alchemy.run/cloudflare";
import { Config, Effect, Layer, Option } from "effect";
import {
  assetHeaderRules,
  type SecurityHeaderSite,
} from "./apps/worker/src/SecurityHeaders.ts";
import { buildEnv, readBuildInfo } from "./scripts/build-info.ts";
import { localStage, workerEntry } from "./scripts/stage-entry.ts";

const prodStage = "prod";

const prodDomain = "__PROD_DOMAIN__";

const prodOrigin = new URL(`https://${prodDomain}`);

/**
 * Paths that reach the Worker before the assets. `/__test/*` is listed in every stage so that,
 * outside `local`, the production Worker answers it with 404 (the post-deploy check) instead of
 * the SPA's index.html.
 */
const workerFirst: Array<string> = ["/api/*", "/__test/*"];

/** The built web app (`pnpm run build` runs before every deploy and `alchemy dev`). */
const assetsFor = (site: SecurityHeaderSite) => ({
  directory: "./apps/web/dist",
  notFoundHandling: "single-page-application" as const,
  runWorkerFirst: workerFirst,
  headers: assetHeaderRules(site),
});

/** Secrets and settings of deployed stages, from the deploy's environment. */
const deployedEnv = {
  SESSION_SECRET: Config.Redacted("SESSION_SECRET"),
};

/** The local stage needs no secrets: fixed, harmless values (never real data there). */
const localEnv = {
  SESSION_SECRET: "local-stage-session-secret",
  LOCAL_TEST: "1",
};

/** Bindings shared by every stage: database, Durable Objects, the build stamp. */
const appBindings = Effect.gen(function* () {
  const db = yield* Cloudflare.D1.Database("AppDb", {
    migrations: "./apps/worker/migrations",
  });

  // The stamp of the `vite build` that made apps/web/dist; the Worker answers it on
  // `GET /api/version`, so the app can tell the device runs an older build than the deployed one.
  const build = yield* readBuildInfo(".").pipe(Effect.orDie);

  return {
    APP_DB: db,
    // SYNC_BACKEND: Cloudflare.DurableObject("SyncBackend"), // with LiveStore sync
    ...buildEnv(build),
  };
});

const Applications = Effect.gen(function* () {
  const stage = yield* Alchemy.Stage;
  const { dev } = yield* Alchemy.AlchemyContext;
  // Stops the run before anything is created when `local` is not `alchemy dev`.
  const main = yield* workerEntry(stage, dev).pipe(Effect.orDie);
  const bindings = yield* appBindings;

  if (stage === localStage) {
    const worker = yield* Cloudflare.Worker("Worker", {
      main,
      // No HSTS on http://localhost.
      assets: assetsFor({ https: false, appOrigin: Option.none() }),
      env: { ...bindings, ...localEnv, TEST_LOGIN: "1" },
    });

    return { url: worker.url };
  }

  if (stage === prodStage) {
    const worker = yield* Cloudflare.Worker("Worker", {
      main,
      assets: assetsFor({ https: true, appOrigin: Option.some(prodOrigin) }),
      // Passkeys and links are bound to this origin.
      env: { ...bindings, ...deployedEnv, APP_ORIGIN: prodOrigin.origin },
      domain: prodDomain,
    });

    return { url: worker.url };
  }

  // `pr-<n>` previews (and any other stage): production code on workers.dev.
  const worker = yield* Cloudflare.Worker("Worker", {
    main,
    assets: assetsFor({ https: true, appOrigin: Option.none() }),
    env: { ...bindings, ...deployedEnv },
  });

  return { url: worker.url };
});

export default Alchemy.Stack(
  "__PROJECT__",
  {
    providers: Cloudflare.providers(),
    state: Layer.unwrap(
      Effect.gen(function* () {
        const { dev } = yield* Alchemy.AlchemyContext;

        if (dev) {
          return Alchemy.localState();
        }

        // Deployed state lives in Cloudflare; its secrets are encrypted with
        // ALCHEMY_STATE_PASSPHRASE (the only name passphraseEncryption() reads).
        return Cloudflare.state().pipe(
          Layer.provide(passphraseEncryption()),
          // oxlint-disable-next-line anti-slop-effect/no-ordie-in-service-construction -- Alchemy.Stack takes a state layer that cannot fail; a missing ALCHEMY_STATE_PASSPHRASE must stop the deploy with its message.
          Layer.orDie,
        );
      }),
    ),
  },
  Applications,
);
