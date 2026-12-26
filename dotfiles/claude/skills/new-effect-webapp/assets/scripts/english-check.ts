// Template: `pnpm run english:check` (part of `pnpm run check`). Fails when a public name is in
// the UI language instead of English: an app or API path, a query parameter in a path, or an MCP
// tool name. Code, the API and URLs are in English; only the text people read is in the UI
// language. Fill in `sourceRoots`, `extraFiles` and `uiLanguageWords` (short on purpose: the
// app's own vocabulary and everyday verbs; leave out words both languages share).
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

/** Folders whose files expose names: apps, the shared contract, the infrastructure. */
const sourceRoots: ReadonlyArray<string> = ["apps", "packages/domain/src"];

/** Single files outside those folders (the stack, the web manifest). */
const extraFiles: ReadonlyArray<string> = ["alchemy.run.ts"];

/** Words of the UI language that must not appear in a public name (example: Spanish). */
const uiLanguageWords: ReadonlySet<string> = new Set([
  "ajustes",
  "borrar",
  "buscar",
  "crear",
  "cuenta",
  "dia",
  "editar",
  "entrar",
  "guardar",
  "hoy",
  "inicio",
  "invitacion",
  "nombre",
  "nuevo",
  "resumen",
  "salir",
  "semana",
  "sesion",
  "usuario",
]);

const ignoredFolders = ["node_modules", "dist", "build", "test"];

const isSource = (file: string) =>
  (String.endsWith(".ts")(file) || String.endsWith(".css")(file)) &&
  !Array.some(ignoredFolders, (folder) => String.includes(`${folder}/`)(file));

/** Paths with their query (`"/settings?day=…"`) and MCP tool names (`Tool.make("x", …)`). */
const namePatterns: ReadonlyArray<RegExp> = [
  /["'`](\/[A-Za-z0-9_\-./:*?=&\u00C0-\u024F]*)/gu,
  /Tool\.make\(\s*"([^"]+)"/gu,
];

/** A name's words: split on what is not a letter and on camelCase, lower case. */
const wordsOf = (name: string) =>
  Array.filter(
    String.split(/[^\p{L}]+/u)(
      String.toLowerCase(String.replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2")(name)),
    ),
    String.isNonEmpty,
  );

/** The first UI-language word of `name`; any non-ASCII letter counts too. */
const foreignWordIn = (name: string) =>
  Array.findFirst(
    wordsOf(name),
    (word) => uiLanguageWords.has(word) || /[^\p{ASCII}]/u.test(word),
  );

const findNames = (file: string, text: string) =>
  Array.flatMap(namePatterns, (pattern) =>
    Array.flatMap(Array.fromIterable(String.matchAll(text, pattern)), (match) =>
      Array.flatMap(match.slice(1, 2), (name) =>
        Option.match(foreignWordIn(name), {
          onNone: () => [],
          onSome: (word) => [
            `  ${file}:${String.split("\n")(String.slice(0, match.index)(text)).length}: ${name} («${word}»)`,
          ],
        }),
      ),
    ),
  );

class EnglishNamesError extends Schema.TaggedError<
  EnglishNamesError,
  { readonly brand: unique symbol }
>()("EnglishNamesError", { message: Schema.String }) {}

const program = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;

  const rooted = yield* Effect.forEach(
    sourceRoots,
    (root) =>
      Effect.map(fs.readDirectory(root, { recursive: true }), (files) =>
        Array.map(Array.filter(files, isSource), (file) =>
          path.join(root, file),
        ),
      ),
    { concurrency: 4 },
  );

  const files = [...Array.flatten(rooted), ...extraFiles];

  const found = yield* Effect.forEach(
    files,
    (file) =>
      Effect.map(fs.readFileString(file), (text) => findNames(file, text)),
    { concurrency: 8 },
  );

  const lines = Array.flatten(found);

  if (lines.length > 0) {
    return yield* EnglishNamesError.make({
      message: `A path, query parameter or MCP tool name is not in English (UI text may be):\n${Array.join(lines, "\n")}`,
    });
  }

  yield* Console.log(
    `${files.length} files: paths, query parameters and MCP tool names are in English.`,
  );
});

NodeRuntime.runMain(program.pipe(Effect.provide(NodeServices.layer)));
