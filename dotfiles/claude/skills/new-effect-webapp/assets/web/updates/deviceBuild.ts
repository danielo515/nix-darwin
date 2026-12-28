// Template (apps/web/src/updates/deviceBuild.ts): references/conventions.md.
import { BuildInfoJson, unknownBuild } from "@repo/domain/Version";
import { Option, Schema } from "effect";

/** The stamp of this build (`BuildInfoJson` text), compiled in by `vite.config.ts`. */
declare const BUILD_INFO_JSON: string;

/**
 * The build this code came from: the page's in the page, the service worker's in the worker. A
 * stamp that does not decode (a `vite dev` server without a build) shows as `dev`, like the
 * Worker does.
 */
export const deviceBuild = Schema.decodeOption(BuildInfoJson)(
  BUILD_INFO_JSON,
).pipe(Option.getOrElse(() => unknownBuild));
