// Template: `pnpm run behaviors:check` (part of `pnpm run check`). Fill in `testRoots`.
// Fails (exit 1) when a behaviour of .docs/product/behaviors.md has no test that names it:
// each row lists the test files, and each of them must name the behaviour's tag (`@B-…`, at the
// end of a test title, where Playwright reads it as a tag). A tag no row lists fails too, so a
// typo in a tag is never a quiet gap. A test root that does not exist yet is skipped.
// The rows of `requiredBehaviors` cannot be left out, and a behaviour whose tests are all
// `test.fixme`, `test.skip` or `it.todo` is named as pending on every run.
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import {
  Array,
  Console,
  Effect,
  FileSystem,
  Option,
  Path,
  Schema,
  String,
} from "effect";

export const behaviorsDoc = ".docs/product/behaviors.md";

/** Where tests live: the e2e suite and the Vitest suites of each workspace. */
const testRoots: ReadonlyArray<string> = [
  "e2e",
  "apps/web/test",
  "apps/worker/test",
];

/**
 * What every app with a UI has from its first day, asked for or not (references/updates.md and
 * lists.md of the skill). Take one out only if the user said so, with the reason here.
 */
const requiredBehaviors: ReadonlyArray<string> = [
  "B-app-update",
  "B-back-to-top",
  "B-long-lists",
];

/**
 * The required rows that may still have no test that runs, and why. The first list that can grow
 * takes its line out: from then on the check fails without its test.
 */
const mayWait: ReadonlyArray<{
  readonly id: string;
  readonly because: string;
}> = [{ id: "B-long-lists", because: "the app has no list that can grow yet" }];

class BehaviorsError extends Schema.TaggedError<
  BehaviorsError,
  { readonly brand: unique symbol }
>()("BehaviorsError", { message: Schema.String }) {}

/** One row of the table: `| \`B-id\` | what the user does | \`e2e/a.test.ts\`, … |`. */
interface Behavior {
  readonly id: string;
  readonly files: ReadonlyArray<string>;
}

const tagPattern = /@(B-[a-z0-9-]+)/gu;

const rowPattern = /^\|\s*`(B-[a-z0-9-]+)`\s*\|/u;

const backticked = /`([^`]+)`/gu;

/** The rows of the doc's table whose first cell is a behaviour id. */
export const parseBehaviors = (doc: string): ReadonlyArray<Behavior> =>
  Array.flatMap(String.split("\n")(doc), (line) => {
    const id = rowPattern.exec(line)?.[1];

    if (id === undefined) {
      return [];
    }

    // The last cell: `| … | \`e2e/a.test.ts\`, \`e2e/b.test.ts\` |` splits into […, files, ""].
    const files = String.split("|")(line).at(-2) ?? "";

    return [
      {
        id,
        files: Array.flatMap(
          Array.fromIterable(String.matchAll(files, backticked)),
          (match) => match.slice(1, 2),
        ),
      },
    ];
  });

/** The behaviour ids a test file names (`@B-…`). */
export const tagsIn = (text: string) =>
  Array.dedupe(
    Array.flatMap(
      Array.fromIterable(String.matchAll(text, tagPattern)),
      (match) => match.slice(1, 2),
    ),
  );

/** A test that does not run, up to the end of its title. */
const waitingTest = /\b(?:test|it)\.(?:fixme|skip|todo)\(\s*(["'`])[^]*?\1/gu;

/** The behaviour ids named by the tests of a file that do run. */
export const runningTagsIn = (text: string) =>
  tagsIn(String.replaceAll(waitingTest, "")(text));

const isTestFile = String.endsWith(".test.ts");

interface TaggedFile {
  readonly file: string;
  readonly tags: ReadonlyArray<string>;
  /** Those of `tags` that a test which runs names. */
  readonly running: ReadonlyArray<string>;
}

/** Why the behaviour `id` may wait for its test, if it may. */
const reasonToWait = (id: string) =>
  Option.map(
    Array.findFirst(mayWait, (waiting) => waiting.id === id),
    ({ because }) => because,
  );

/** The behaviours whose tests are all waiting to be written. */
export const pendingBehaviors = (
  behaviors: ReadonlyArray<Behavior>,
  tagged: ReadonlyArray<TaggedFile>,
): ReadonlyArray<string> =>
  Array.difference(
    Array.map(behaviors, (behavior) => behavior.id),
    Array.flatMap(tagged, (entry) => entry.running),
  );

/** Everything wrong between the doc's rows and the tests' tags, one line each. */
export const findProblems = (
  behaviors: ReadonlyArray<Behavior>,
  tagged: ReadonlyArray<TaggedFile>,
): ReadonlyArray<string> => {
  const known = Array.map(behaviors, (behavior) => behavior.id);

  const fileTags = (file: string) =>
    Option.map(
      Array.findFirst(tagged, (entry) => entry.file === file),
      (entry) => entry.tags,
    );

  const listed = (id: string, file: string) =>
    Array.some(
      behaviors,
      (behavior) => behavior.id === id && Array.contains(behavior.files, file),
    );

  const empty =
    behaviors.length === 0
      ? [`no behaviour listed (rows starting with | \`B-…\` |)`]
      : [];

  const pending = pendingBehaviors(behaviors, tagged);

  const missing = Array.flatMap(requiredBehaviors, (id) => {
    if (!Array.contains(known, id)) {
      return [`${id}: every app with a UI has this row`];
    }

    return Array.contains(pending, id) && Option.isNone(reasonToWait(id))
      ? [`${id}: none of its tests runs, and this one cannot wait`]
      : [];
  });

  const twice = Array.flatMap(Array.dedupe(known), (id) =>
    Array.filter(known, (other) => other === id).length > 1
      ? [`${id} is listed twice`]
      : [],
  );

  const untested = Array.flatMap(behaviors, (behavior) =>
    behavior.files.length === 0
      ? [`${behavior.id}: its row names no test file`]
      : Array.flatMap(behavior.files, (file) =>
          Option.match(fileTags(file), {
            onNone: () => [
              `${behavior.id}: ${file} is not a test file under ${Array.join(testRoots, ", ")}`,
            ],
            onSome: (tags) =>
              Array.contains(tags, behavior.id)
                ? []
                : [
                    `${behavior.id}: no test in ${file} is tagged @${behavior.id}`,
                  ],
          }),
        ),
  );

  const unknown = Array.flatMap(tagged, (entry) =>
    Array.flatMap(entry.tags, (tag) => {
      if (!Array.contains(known, tag)) {
        return [`${entry.file}: @${tag} is not a listed behaviour`];
      }

      return listed(tag, entry.file)
        ? []
        : [
            `${entry.file}: tagged @${tag}, but its row does not list this file`,
          ];
    }),
  );

  return [...empty, ...missing, ...twice, ...untested, ...unknown];
};

const program = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const doc = yield* fs.readFileString(behaviorsDoc);
  const behaviors = parseBehaviors(doc);

  const existingRoots = yield* Effect.filter(testRoots, (root) =>
    fs.exists(root),
  );

  const testFiles = yield* Effect.forEach(
    existingRoots,
    (root) =>
      Effect.map(fs.readDirectory(root, { recursive: true }), (files) =>
        Array.map(Array.filter(files, isTestFile), (file) =>
          path.join(root, file),
        ),
      ),
    { concurrency: 4 },
  );

  const tagged = yield* Effect.forEach(
    Array.flatten(testFiles),
    (file) =>
      Effect.map(fs.readFileString(file), (text): TaggedFile => ({
        file,
        tags: tagsIn(text),
        running: runningTagsIn(text),
      })),
    { concurrency: 8 },
  );

  const problems = findProblems(behaviors, tagged);

  if (problems.length > 0) {
    return yield* BehaviorsError.make({
      message: `Behaviours without a test (${behaviorsDoc}):\n${Array.join(
        Array.map(problems, (problem) => `  ${problem}`),
        "\n",
      )}`,
    });
  }

  const pending = pendingBehaviors(behaviors, tagged);

  if (pending.length > 0) {
    yield* Console.log(
      `Pending, with no test that runs: ${Array.join(
        Array.map(pending, (id) =>
          Option.match(reasonToWait(id), {
            onNone: () => id,
            onSome: (because) => `${id} (${because})`,
          }),
        ),
        ", ",
      )}.`,
    );
  }

  yield* Console.log(
    `${behaviors.length} behaviours, each named by a test (${behaviorsDoc}).`,
  );
});

NodeRuntime.runMain(program.pipe(Effect.provide(NodeServices.layer)));
