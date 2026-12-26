// Template: `pnpm run scan:bundle` (CI on every PR, and again in every deploy job right before
// deploying). Fails (exit 1) when test-only code can reach a deployable artifact:
//   1. the production Worker bundle (bundled here with tree-shaking OFF, a superset of what ships)
//      or the built web app contains a test-only marker;
//   2. a non-dev run of some stage would deploy the test entry (scripts/stage-entry.ts);
//   3. a file outside the allow-list names the test entry (an alchemy.run.ts or a workflow that
//      picks it directly).
// Replace __TEST_ONLY_MARKER__ with `<PROJECT>_TEST_ONLY_<4 random hex>` here and in the test code.
// Needs esbuild as a root devDependency.
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { build } from "esbuild";
import {
  Array,
  Console,
  Effect,
  FileSystem,
  Path,
  pipe,
  Result,
  Schema,
  String,
} from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import {
  productionMain,
  type StageEntryRefused,
  testMain,
  workerEntry,
} from "./stage-entry.ts";

/** Strings only test code contains. Their presence in a deployable artifact is a leak. */
const forbiddenStrings = ["__TEST_ONLY_MARKER__", "/__test/"];

/** Built web app folders to scan when they exist (empty when the Worker serves no assets). */
const webDists: ReadonlyArray<string> = ["apps/web/dist"];

/** Stage names a deploy could be given; `local` must be refused, the rest get production. */
const deployedStageSamples = ["prod", "pr-1", "local", "staging", "dev"];

/** Tracked files that may name the test entry; anything else naming it could deploy it. */
const mayNameTestEntry = (file: string) =>
  file === "scripts/stage-entry.ts" ||
  file === "scripts/scan-bundle.ts" ||
  file === "oxlint.config.ts" ||
  String.startsWith("apps/worker/src/testing/")(file) ||
  String.startsWith("apps/worker/test/")(file) ||
  String.endsWith(".md")(file);

class BundleScanError extends Schema.TaggedError<
  BundleScanError,
  { readonly brand: unique symbol }
>()("BundleScanError", {
  message: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {}

interface Finding {
  readonly file: string;
  readonly marker: string;
}

const fromRoot = String.replace(/^\.\//, "");

const testEntryFile = pipe(testMain, String.split("/"), Array.lastNonEmpty);

const findMarkers = (file: string, text: string) =>
  Array.map(
    Array.filter(forbiddenStrings, (marker) => String.includes(marker)(text)),
    (marker): Finding => ({ file, marker }),
  );

/** One ESM bundle for workerd, the way a deploy builds it, but without tree-shaking. */
const scanWorker = Effect.fn("scanWorker")(function* (root: string) {
  const path = yield* Path.Path;
  const entry = fromRoot(productionMain);

  const result = yield* Effect.tryPromise({
    try: () =>
      build({
        absWorkingDir: root,
        entryPoints: [path.join(root, entry)],
        bundle: true,
        write: false,
        format: "esm",
        platform: "neutral",
        target: "es2022",
        conditions: [
          "workerd",
          "worker",
          "browser",
          "import",
          "module",
          "default",
        ],
        mainFields: ["module", "main"],
        external: ["cloudflare:*", "node:*"],
        treeShaking: false,
        logLevel: "silent",
      }),
    catch: (cause) =>
      BundleScanError.make({ message: `could not bundle ${entry}`, cause }),
  });

  return findMarkers(
    entry,
    Array.join(
      Array.map(result.outputFiles, (file) => file.text),
      "\n",
    ),
  );
});

const scanDist = Effect.fn("scanDist")(function* (root: string, dist: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const full = path.join(root, dist);

  if (!(yield* fs.exists(full))) {
    yield* Console.log(`${dist} does not exist yet: not scanned.`);

    return [];
  }

  const files = yield* fs.readDirectory(full, { recursive: true });

  const found = yield* Effect.forEach(
    files,
    (relative) =>
      Effect.gen(function* () {
        const file = path.join(full, relative);
        const info = yield* fs.stat(file);

        if (info.type !== "File") {
          return [];
        }

        const text = yield* fs.readFileString(file);

        return findMarkers(path.join(dist, relative), text);
      }),
    { concurrency: 8 },
  );

  return Array.flatten(found);
});

const scanDeployedEntries = Effect.forEach(
  deployedStageSamples,
  (stage) =>
    workerEntry(stage, false).pipe(
      Effect.catchTag("StageEntryRefused", (refused: StageEntryRefused) =>
        Effect.succeed(`refused ${refused.stage}`),
      ),
      Effect.map((entry) => ({ stage, entry })),
    ),
  { concurrency: 1 },
).pipe(
  Effect.map((entries) =>
    Array.filterMap(entries, ({ stage, entry }) =>
      entry === testMain
        ? Result.succeed<Finding>({
            file: `alchemy deploy --stage ${stage}`,
            marker: testEntryFile,
          })
        : Result.failVoid,
    ),
  ),
);

const scanReferences = Effect.fn("scanReferences")(function* (root: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

  // Tracked and new (untracked, not ignored) files, so a reference is caught before a commit.
  const files = yield* spawner.lines(
    ChildProcess.make(
      "git",
      [
        "ls-files",
        "--cached",
        "--others",
        "--exclude-standard",
        "--deduplicate",
      ],
      { cwd: root, forceKillAfter: "5 seconds" },
    ),
  );

  // An empty or failed listing would pass vacuously.
  if (!Array.contains(files, "alchemy.run.ts")) {
    return yield* BundleScanError.make({
      message:
        "`git ls-files` did not list alchemy.run.ts: cannot scan for the test entry",
    });
  }

  const named = yield* Effect.forEach(
    Array.filter(files, (file) => !mayNameTestEntry(file)),
    (file) =>
      Effect.gen(function* () {
        const full = path.join(root, file);

        // A tracked file deleted in the working tree, or a symlink to a folder.
        if (
          !(yield* fs.exists(full)) ||
          (yield* fs.stat(full)).type !== "File"
        ) {
          return [];
        }

        const text = yield* fs.readFileString(full);

        return String.includes(testEntryFile)(text)
          ? [{ file, marker: testEntryFile }]
          : [];
      }),
    { concurrency: 16 },
  );

  return Array.flatten(named);
});

const program = Effect.gen(function* () {
  const root = process.cwd();
  const worker = yield* scanWorker(root);

  const dists = yield* Effect.forEach(
    webDists,
    (dist) => scanDist(root, dist),
    {
      concurrency: 1,
    },
  );

  const deployed = yield* scanDeployedEntries;
  const references = yield* scanReferences(root);

  const findings = [
    ...worker,
    ...Array.flatten(dists),
    ...deployed,
    ...references,
  ];

  if (findings.length > 0) {
    return yield* BundleScanError.make({
      message: `Test-only code in a deployable artifact, or a way to deploy it:\n${Array.join(
        Array.map(
          findings,
          (finding) => `  ${finding.file}: ${finding.marker}`,
        ),
        "\n",
      )}`,
    });
  }

  yield* Console.log(
    "No test-only markers in the bundles; no stage deploys the test entry; only its selector names it.",
  );
});

NodeRuntime.runMain(program.pipe(Effect.provide(NodeServices.layer)));
