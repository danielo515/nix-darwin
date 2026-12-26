// Template: `pnpm run behaviors:check` (part of `pnpm run check`). Fill in `testRoots`.
// Fails (exit 1) when a behaviour of .docs/product/behaviors.md has no test that names it:
// each row lists the test files, and each of them must name the behaviour's tag (`@B-…`, at the
// end of a test title, where Playwright reads it as a tag). A tag no row lists fails too, so a
// typo in a tag is never a quiet gap. A test root that does not exist yet is skipped.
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

const isTestFile = String.endsWith(".test.ts");

interface TaggedFile {
  readonly file: string;
  readonly tags: ReadonlyArray<string>;
}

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

  return [...empty, ...twice, ...untested, ...unknown];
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

  yield* Console.log(
    `${behaviors.length} behaviours, each named by a test (${behaviorsDoc}).`,
  );
});

NodeRuntime.runMain(program.pipe(Effect.provide(NodeServices.layer)));
