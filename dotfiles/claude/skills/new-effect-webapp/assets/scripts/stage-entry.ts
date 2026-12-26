// Template: which Worker entry an Alchemy run deploys. The ONLY file that names the test entry
// for alchemy.run.ts; `pnpm run scan:bundle` fails if any other file outside its allow-list does.
// Barrier 7 of the test login (references/security.md).
import { Effect, Schema } from "effect";

/** The stage for `alchemy dev` and e2e: workerd, local D1, the test entry and test login. */
export const localStage = "local";

/** The production entry: every stage but `local` (`prod`, `pr-<n>`, any other name). */
export const productionMain = "./apps/worker/src/main.ts";

/** The test entry, with `POST /__test/login`. Only `alchemy dev --stage local` runs it. */
export const testMain = "./apps/worker/src/testing/main.test-entry.ts";

export class StageEntryRefused extends Schema.TaggedError<
  StageEntryRefused,
  { readonly brand: unique symbol }
>()("StageEntryRefused", { stage: Schema.String, message: Schema.String }) {}

/**
 * The entry of a run of `stage`; `dev` is `alchemy dev` (workerd on this machine), anything
 * else (`deploy`, `plan`) is not.
 *
 * - `local` in dev: the test entry.
 * - `local` outside dev: refused, before anything is created. That stage carries the test login
 *   and fixed local secrets; `alchemy deploy --stage local` would publish them on workers.dev.
 * - Any other stage: the production entry, in dev or not.
 */
export const workerEntry = Effect.fn("workerEntry")(function* (
  stage: string,
  dev: boolean,
) {
  if (stage !== localStage) {
    return productionMain;
  }

  if (!dev) {
    return yield* StageEntryRefused.make({
      stage,
      message:
        "The `local` stage runs the test entry (POST /__test/login) and only runs under " +
        "`alchemy dev --stage local`. Deploy another stage (`prod`, `pr-<n>`).",
    });
  }

  return testMain;
});
