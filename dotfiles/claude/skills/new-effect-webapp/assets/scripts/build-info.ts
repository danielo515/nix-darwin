// Template (scripts/build-info.ts). The build stamp: which commit a build of the PWA came from and when it was built. `vite build`
// writes it next to the bundle (apps/web/vite.config.ts) and compiles it into the bundle;
// alchemy.run.ts reads the file and gives the Worker the same values (`GET /api/version`), so the
// app can tell when the device runs an older build than the one deployed.
import {
  type BuildInfo,
  BuildInfoJson,
  BuildSha,
  unknownBuild,
} from "@repo/domain/Version";
import {
  DateTime,
  Effect,
  FileSystem,
  Option,
  Path,
  Schema,
  String as Str,
} from "effect";

/** Where `vite build` writes the stamp: outside `dist`, so it is never served. Not committed. */
export const buildInfoDir = "apps/web/build";

export const buildInfoPath = `${buildInfoDir}/info.json`;

export class BuildInfoError extends Schema.TaggedError<
  BuildInfoError,
  { readonly brand: unique symbol }
>()("BuildInfoError", { message: Schema.String }) {}

const isBuildSha = Schema.is(BuildSha);

/**
 * The stamp of a build made now: CI's `GITHUB_SHA` (shortened to 7, as `git rev-parse --short`)
 * first, then the checkout's short hash, then `dev` when neither is a commit hash.
 */
export const buildStamp = (input: {
  readonly githubSha: Option.Option<string>;
  readonly gitShortSha: Option.Option<string>;
  readonly now: DateTime.Utc;
}): BuildInfo => {
  const fromCi = input.githubSha.pipe(
    Option.map((sha) => Str.slice(0, 7)(Str.toLowerCase(Str.trim(sha)))),
  );

  const fromGit = input.gitShortSha.pipe(
    Option.map((sha) => Str.toLowerCase(Str.trim(sha))),
  );

  const sha = Option.firstSomeOf([fromCi, fromGit]).pipe(
    Option.filter(isBuildSha),
    Option.getOrElse(() => unknownBuild.sha),
  );

  return { sha, builtAt: Option.some(input.now) };
};

/** The stamp as the file's text. */
export const encodeBuildInfo = Schema.encodeEffect(BuildInfoJson);

/**
 * The stamp of the last `vite build` under `root`. No file (a stage run without building the
 * PWA first) is `dev`; a file that does not decode stops the run.
 */
export const readBuildInfo = Effect.fn("readBuildInfo")(function* (
  root: string,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const file = path.join(root, buildInfoPath);

  if (!(yield* fs.exists(file))) {
    yield* Effect.logWarning(
      `${buildInfoPath} is missing: the Worker reports version dev. Build apps/web first.`,
    );

    return unknownBuild;
  }

  const text = yield* fs.readFileString(file);

  return yield* Schema.decodeEffect(BuildInfoJson)(text).pipe(
    Effect.mapError((error) =>
      BuildInfoError.make({
        message: `${buildInfoPath} does not decode: ${error.message}`,
      }),
    ),
  );
});

/** The Worker's variables for a build (read back with `Config` in the Worker's version handler). */
export const buildEnv = (build: BuildInfo) =>
  Option.match(build.builtAt, {
    onNone: () => ({ BUILD_SHA: build.sha }),
    onSome: (builtAt) => ({
      BUILD_SHA: build.sha,
      BUILD_TIME: DateTime.formatIso(builtAt),
    }),
  });
