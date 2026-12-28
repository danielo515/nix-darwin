// Template (apps/web/serviceWorker.ts, next to vite.config.ts): the build stamp and the service
// worker of each build (references/updates.md). In vite.config.ts:
//
//   const stamp = buildStampText(process.env["BUILD_INFO_FILE"] ?? `${import.meta.dirname}/build/info.json`);
//   export default defineConfig({
//     define: stampDefine(stamp),
//     plugins: [serviceWorker(import.meta.dirname, stamp)],
//   });
//
// Without a service worker, only the first two.
// oxlint-disable-next-line effecttsgo/node-builtin-import -- the Vite config runs in Node at build time, outside any Effect runtime.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { Array as Arr, Predicate, Record, String as Str } from "effect";
import { build, type Plugin, type Rollup } from "vite";

/** The stamp `scripts/write-build-info.ts` wrote, or an empty text under `vite dev` (`dev`). */
export const buildStampText = (file: string) =>
  existsSync(file) ? readFileSync(file, "utf8") : "";

/** The stamp as the app's code reads it, the same in the page and in its service worker. */
export const stampDefine = (stamp: string) => ({
  // oxlint-disable-next-line effecttsgo/global-json -- Vite's `define` takes source text: this quotes the stamp (already JSON) as a string literal, at build time in Node.
  BUILD_INFO_JSON: JSON.stringify(stamp),
});

const listMarker = "self.precacheList";

// Bundler and public file names: no quotes or backslashes to escape.
const fileListLiteral = (files: ReadonlyArray<string>) =>
  `[${Arr.join(
    Arr.map(files, (file) => `"${file}"`),
    ",",
  )}]`;

const isRollupOutput = (output: unknown): output is Rollup.RollupOutput =>
  Predicate.hasProperty(output, "output");

/** `src/sw.ts` bundled on its own into one file with no imports, as a classic worker script. */
const buildWorker = (entry: string, stamp: string) =>
  build({
    configFile: false,
    logLevel: "warn",
    define: stampDefine(stamp),
    build: {
      write: false,
      target: "es2022",
      rollupOptions: {
        input: entry,
        output: { format: "es", entryFileNames: "sw.js" },
      },
    },
  }).then((result) => {
    const [first] = Arr.isArray(result) ? result : [result];
    const chunk = isRollupOutput(first) ? first.output[0] : undefined;

    return chunk?.code ?? "";
  });

/** Every file under `public`, with subfolders, as paths from that folder. */
const publicFiles = (dir: string) =>
  existsSync(dir)
    ? Arr.map(
        Arr.filter(
          readdirSync(dir, { recursive: true, withFileTypes: true }),
          (entry) => entry.isFile(),
        ),
        (entry) =>
          Str.slice(dir.length + 1)(`${entry.parentPath}/${entry.name}`),
      )
    : [];

/**
 * Emits `/sw.js` (a service worker must live at the scope it controls) with the list of every other
 * emitted file but the page (listed as `/`) and the source maps. A file left out of the list is
 * one that a page still running this build cannot load after the next deploy.
 */
export const serviceWorker = (root: string, stamp: string): Plugin => ({
  name: "__PROJECT__:service-worker",
  apply: "build",
  // After Vite has taken out the chunks that only brought styles: the worker is not installed
  // unless every file of its list is there.
  enforce: "post",
  generateBundle(_options, bundle) {
    const files = Arr.filter(
      [
        ...publicFiles(`${root}/public`),
        ...Arr.map(Record.values(bundle), (file) => file.fileName),
      ],
      // The page itself is «/» in the list: its file name only redirects there.
      (file) => !Str.endsWith(".html")(file) && !Str.endsWith(".map")(file),
    );

    return buildWorker(`${root}/src/sw.ts`, stamp).then((code) => {
      if (!Str.includes(listMarker)(code)) {
        return this.error(`sw.js does not read ${listMarker}`);
      }

      this.emitFile({
        type: "asset",
        fileName: "sw.js",
        source: Str.replace(
          listMarker,
          fileListLiteral(["/", ...Arr.map(files, (file) => `/${file}`)]),
        )(code),
      });
    });
  },
});
