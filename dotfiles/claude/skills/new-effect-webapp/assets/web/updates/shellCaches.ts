// Template (apps/web/src/updates/shellCaches.ts): references/updates.md.
/**
 * What the service worker (`sw.ts`) keeps of each deploy, and how the pages and the worker talk
 * about it. A deploy's files go when nothing runs them any more: the last one before the worker's
 * is always kept, and so is any that an open page still runs (`openEntries`), however many deploys
 * came meanwhile.
 */
import { Array as Arr, Option, Schema, String as Str } from "effect";

/** The caches with a deploy's files start with this. */
export const cachePrefix = "__PROJECT__-shell-";

/** What a page asks the worker, through a `MessagePort` that brings the answer. */
export const WorkerQuestion = Schema.Literals([
  /** Which build it opens the app with: its stamp, as `BuildInfoJson`. */
  "build",
  /**
   * To open the next page with its own copy of the app, not the server's: a server that still
   * hands out the previous deploy would undo an update. It answers once it will.
   */
  "openOwnShell",
]);

export type WorkerQuestion = typeof WorkerQuestion.Type;

const lockPrefix = "__PROJECT__-page:";

/**
 * The Web Lock an open page holds, shared, for as long as it lives, with the path of its entry
 * script: that names the deploy it runs, as the file is in no other.
 */
export const entryLock = (entry: string) => `${lockPrefix}${entry}`;

/** The entry scripts of the open pages, from the locks held in this origin. */
export const openEntries = (
  held: ReadonlyArray<LockInfo>,
): ReadonlyArray<string> =>
  Arr.dedupe(
    Arr.getSomes(
      Arr.map(held, ({ name }) =>
        Option.fromNullishOr(name).pipe(
          Option.filter(Str.startsWith(lockPrefix)),
          Option.map(Str.slice(lockPrefix.length)),
        ),
      ),
    ),
  );

/**
 * The caches to delete once `current`'s worker takes over: every earlier deploy's but the last one
 * and those in `inUse`. `names` come in the order they were created, as `caches.keys()` lists them.
 */
export const cachesToDrop = (
  names: ReadonlyArray<string>,
  current: string,
  inUse: ReadonlyArray<string>,
): ReadonlyArray<string> => {
  const previous = Arr.filter(
    names,
    (name) => Str.startsWith(cachePrefix)(name) && name !== current,
  );

  return Arr.difference(Arr.dropRight(previous, 1), inUse);
};

const scriptSource = /<script[^>]*\ssrc="(?<source>[^"]+)"/u;

/**
 * Whether the page `html` belongs with `files`: it starts with one of them. For some seconds after
 * a deploy a server may hand out the new worker and still the previous page, which would open the
 * app with files that worker does not have.
 */
export const isPageOf = (html: string, files: ReadonlyArray<string>) =>
  Option.exists(
    Option.fromNullishOr(scriptSource.exec(html)?.groups?.["source"]),
    (source) => Arr.contains(files, source),
  );
