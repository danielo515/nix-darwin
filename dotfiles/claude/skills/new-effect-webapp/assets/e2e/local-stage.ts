// Template: runs `alchemy dev --stage local` for Playwright's webServer (playwright.config.ts): the
// test entry of the Worker and its bindings (D1, Durable Objects…), all in workerd, no account.
// Alchemy gets its own ALCHEMY_HOME and XDG_STATE_HOME in a fresh temporary directory, so it never
// attaches to the dev sidecar of another checkout; the directory goes away when the stage stops.
// Playwright reads the real URL from Alchemy's `ready at http://localhost:<port>` line.
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { Effect, FileSystem, Path, Schema } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

export class LocalStageError extends Schema.TaggedError<
  LocalStageError,
  { readonly brand: unique symbol }
>()("LocalStageError", { exitCode: Schema.Int }) {}

const program = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const home = yield* fs.makeTempDirectoryScoped({ prefix: "e2e-stage-" });

  const stage = yield* spawner.spawn(
    ChildProcess.make("alchemy", ["dev", "--stage", "local", "--no-input"], {
      env: {
        ALCHEMY_HOME: path.join(home, "alchemy"),
        XDG_STATE_HOME: path.join(home, "state"),
        ALCHEMY_TELEMETRY_DISABLED: "1",
        DO_NOT_TRACK: "1",
      },
      extendEnv: true,
      stdout: "inherit",
      stderr: "inherit",
      // Alchemy stops its sidecar and workerd on SIGTERM; kill it if it hangs.
      killSignal: "SIGTERM",
      forceKillAfter: "15 seconds",
    }),
  );

  const exitCode = yield* stage.exitCode;

  if (exitCode !== ChildProcessSpawner.ExitCode(0)) {
    return yield* LocalStageError.make({ exitCode });
  }
}).pipe(Effect.scoped, Effect.withSpan("LocalStage"));

NodeRuntime.runMain(program.pipe(Effect.provide(NodeServices.layer)));
