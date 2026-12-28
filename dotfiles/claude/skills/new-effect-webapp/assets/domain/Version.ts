// Template (packages/domain/src/Version.ts): the contract of `GET /api/version`.
import { Option, Schema } from "effect";

/**
 * The commit a build came from: the short hash (`git rev-parse --short HEAD`, or the first 7
 * characters of `GITHUB_SHA` in CI), or `dev` when the build had no git.
 */
export const BuildSha = Schema.String.check(
  Schema.isPattern(/^(?:[0-9a-f]{7,40}|dev)$/),
);

/**
 * Which build of the app is running: its commit and when it was built (`null` on the wire when
 * unknown). The
 * PWA carries its own, from `vite build`; `GET /api/version` answers the Worker's, which is the
 * one the stage serves (`alchemy.run.ts` passes the same build's values).
 */
export const BuildInfo = Schema.Struct({
  sha: BuildSha,
  builtAt: Schema.OptionFromNullOr(Schema.DateTimeUtcFromString),
});

export type BuildInfo = typeof BuildInfo.Type;

/** A build that does not know where it came from. */
export const unknownBuild: BuildInfo = { sha: "dev", builtAt: Option.none() };

/** The build stamp as JSON text: what `write-build-info.ts` writes and the PWA reads back. */
export const BuildInfoJson = Schema.fromJsonString(BuildInfo);
