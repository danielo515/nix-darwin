// Template (scripts/write-build-info.ts).
// Writes the build stamp (apps/web/build/info.json) before `vite build`, which compiles it into
// the PWA; alchemy.run.ts reads the same file for the Worker's `GET /api/version`. Run by the root
// `build` script before it builds the workspaces with pnpm (outside vp's task cache, which would
// replay an old stamp), so every build is stamped with the current commit.
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { Config, DateTime, Effect, FileSystem, Option, Path } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import {
  buildInfoDir,
  buildInfoPath,
  buildStamp,
  encodeBuildInfo,
} from "./build-info.ts";

/** The checkout's short hash, or none outside a git checkout. */
const gitShortSha = Effect.gen(function* () {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

  const sha = yield* spawner.string(
    ChildProcess.make("git", ["rev-parse", "--short", "HEAD"], {
      forceKillAfter: "5 seconds",
    }),
  );

  return Option.some(sha);
}).pipe(
  Effect.catch((error) =>
    Effect.logWarning("No git checkout: the build is stamped dev", error).pipe(
      Effect.as(Option.none<string>()),
    ),
  ),
);

const program = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = path.resolve(import.meta.dirname, "..");
  const githubSha = yield* Config.option(Config.String("GITHUB_SHA"));
  const now = yield* DateTime.now;

  const gitSha = yield* gitShortSha;
  const stamp = buildStamp({ githubSha, gitShortSha: gitSha, now });

  const text = yield* encodeBuildInfo(stamp);

  yield* fs.makeDirectory(path.join(root, buildInfoDir), { recursive: true });
  yield* fs.writeFileString(path.join(root, buildInfoPath), text);
  yield* Effect.logInfo(`Build stamp ${stamp.sha} written to ${buildInfoPath}`);
}).pipe(Effect.withSpan("writeBuildInfo"));

NodeRuntime.runMain(program.pipe(Effect.provide(NodeServices.layer)));
