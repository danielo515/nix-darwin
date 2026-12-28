// Template (apps/web/src/sw.ts): references/updates.md. The service worker: it caches the app
// shell on install, so the app opens without a network.
//
// - Navigations: network first, the cached shell when offline, when the whole page has not come
//   after a few seconds, or when the server fails.
// - Built assets (hashed names, never change): cache first. A new deploy copies the ones it shares
//   with an earlier one, and keeps the files of the previous deploy and of any deploy a page still
//   runs, so an open page finds its lazy chunks (`updates/shellCaches.ts`).
// - `/api/*`: never cached.
// - Updates: it takes over as soon as it is installed, and it is only installed with every file of
//   its deploy. A page asks it which build it has, and to open the app with it
//   (`updates/InstalledApp.ts`); it never reloads one.
import { BuildInfoJson } from "@repo/domain/Version";
import {
  Array as Arr,
  Clock,
  Duration,
  Effect,
  Ref,
  Schema,
  String as Str,
} from "effect";
import { deviceBuild } from "./updates/deviceBuild";
import {
  cachePrefix,
  cachesToDrop,
  isPageOf,
  openEntries,
  WorkerQuestion,
} from "./updates/shellCaches";
import { shellPage } from "./updates/shellPage";

// The parts of the service worker scope used here. The app compiles against the DOM library, so
// the WebWorker library's types (which clash with it) are not loaded.
interface ExtendableEvent extends Event {
  waitUntil(work: Promise<void>): void;
}

interface FetchEvent extends ExtendableEvent {
  readonly request: Request;
  respondWith(response: Promise<Response>): void;
}

/** A page's question, with the port its answer goes to. */
interface QuestionEvent extends ExtendableEvent {
  readonly data: unknown;
  readonly ports: ReadonlyArray<MessagePort>;
}

interface ServiceWorkerScope {
  readonly location: Location;
  readonly registration: ServiceWorkerRegistration;
  readonly navigator: { readonly locks: LockManager };
  readonly clients: {
    claim(): Promise<void>;
  };
  /** Replaced at build time with every emitted file (the service worker plugin `serviceWorker.ts`). */
  readonly precacheList: ReadonlyArray<string>;
  skipWaiting(): Promise<void>;
  fetch(request: Request): Promise<Response>;
  addEventListener(
    type: "install" | "activate",
    listener: (event: ExtendableEvent) => void,
  ): void;
  addEventListener(type: "fetch", listener: (event: FetchEvent) => void): void;
  addEventListener(
    type: "message",
    listener: (event: QuestionEvent) => void,
  ): void;
}

declare const self: ServiceWorkerScope;

class ShellCacheError extends Schema.TaggedError<
  ShellCacheError,
  { readonly brand: unique symbol }
>()("ShellCacheError", { step: Schema.String, cause: Schema.Defect() }) {}

const attempt = <A>(step: string, run: () => Promise<A>) =>
  Effect.tryPromise({
    try: run,
    catch: (cause) => ShellCacheError.make({ step, cause }),
  });

const precache = self.precacheList;

// Hashed asset names change on every deploy, so the cache is named after the file list: a new
// deploy installs into a fresh cache and the old one is dropped on activation.
const fnv1a = (text: string) =>
  Arr.reduce(
    Arr.fromIterable(new TextEncoder().encode(text)),
    0x811c9dc5,
    (hash, byte) => Math.imul(hash ^ byte, 0x01000193) >>> 0,
  ).toString(36);

const version = `${cachePrefix}${fnv1a(Arr.join(precache, "\n"))}`;

/** Built files carry their content's hash in the name: one cached by an earlier deploy is current. */
const isHashedAsset = Str.startsWith("/assets/");

/**
 * The SPA's `index.html`, which the assets answer (with 200) for any path they lack: a chunk a
 * newer deploy removed, or one an edge still on the older deploy does not have yet. It is never a
 * built file, so it is never cached or served as one: a stylesheet or a script cached as this page
 * would leave the app blank until the next deploy.
 */
const isFallbackPage = (response: Response) =>
  Str.startsWith("text/html")(response.headers.get("content-type") ?? "");

/** `file` from an earlier deploy's cache into this one; false when no cache has it. */
const reuse = (cache: Cache, file: string) =>
  attempt("match", () => caches.match(file)).pipe(
    Effect.flatMap((cached) =>
      cached === undefined || isFallbackPage(cached)
        ? Effect.succeed(false)
        : attempt("put", () => cache.put(file, cached)).pipe(Effect.as(true)),
    ),
  );

/** The app's page, which only belongs in this cache if it starts with this deploy's files. */
const isWhole = Effect.fnUntraced(function* (file: string, response: Response) {
  if (file !== "/") {
    return !isHashedAsset(file) || !isFallbackPage(response);
  }

  const html = yield* attempt("read", () => response.text());

  return isPageOf(html, precache);
});

/**
 * Downloads `file` into `cache`. A server that does not have this deploy yet answers a file it
 * lacks with its own page: the install then fails, and the browser tries again later, rather than
 * leaving a worker without its files.
 */
const download = Effect.fnUntraced(function* (cache: Cache, file: string) {
  const response = yield* attempt("fetch", () => self.fetch(new Request(file)));

  if (!response.ok || !(yield* isWhole(file, response.clone()))) {
    return yield* ShellCacheError.make({
      step: "download",
      cause: `the server does not have this deploy's ${file} yet`,
    });
  }

  yield* attempt("put", () => cache.put(file, response));
});

// One by one, so what an interrupted install did download is there for the next try.
const cacheShell = Effect.gen(function* () {
  const cache = yield* attempt("open", () => caches.open(version));

  const reused = yield* Effect.filter(
    Arr.filter(precache, isHashedAsset),
    (file) => reuse(cache, file),
    { concurrency: 8 },
  );

  yield* Effect.forEach(
    Arr.difference(precache, reused),
    (file) => download(cache, file),
    { concurrency: 8, discard: true },
  );
  yield* attempt("skipWaiting", () => self.skipWaiting());
});

/** The caches among `names` with the files of a page that is open now. */
const cachesInUse = Effect.fnUntraced(function* (names: ReadonlyArray<string>) {
  const { held = [] } = yield* attempt("locks", () =>
    self.navigator.locks.query(),
  );

  const entries = openEntries(held);

  return yield* Effect.filter(
    Arr.filter(names, Str.startsWith(cachePrefix)),
    (cacheName) =>
      Effect.map(
        Effect.forEach(
          entries,
          (entry) => attempt("match", () => caches.match(entry, { cacheName })),
          { concurrency: 4 },
        ),
        Arr.some((found) => found !== undefined),
      ),
    { concurrency: 4 },
  );
});

const dropOldCaches = Effect.gen(function* () {
  const names = yield* attempt("keys", () => caches.keys());
  const inUse = yield* cachesInUse(names);

  yield* Effect.forEach(
    cachesToDrop(names, version, inUse),
    (name) => attempt("delete", () => caches.delete(name)),
    { concurrency: 4 },
  );
}).pipe(
  Effect.timeout("5 seconds"),
  // They take room and nothing else: the next deploy tries again.
  Effect.ignore({ log: "Warn", message: "Old caches could not be dropped" }),
  Effect.andThen(attempt("claim", () => self.clients.claim())),
);

const cachedShell = attempt("match", () =>
  caches.match("/", { cacheName: version }),
).pipe(
  Effect.filterOrFail(
    (shell): shell is Response => shell !== undefined,
    () =>
      ShellCacheError.make({
        step: "shell",
        cause: "the app shell is not cached",
      }),
  ),
);

/** How long a page may take to load after it asked for this worker's own copy of the app. */
const ownShellPatience = Duration.seconds(30);

/** Until when the next page opens with this worker's copy: 0 while nobody has asked. */
const ownShellUntil = Ref.makeUnsafe(0);

/** The page for a navigation: see `shellPage`, and `openOwnShell` for the exception. */
const navigation = Effect.fnUntraced(function* (request: Request) {
  const network = attempt("fetch", () => self.fetch(request));
  const until = yield* Ref.getAndSet(ownShellUntil, 0);
  const now = yield* Clock.currentTimeMillis;

  return yield* now < until
    ? Effect.catch(cachedShell, () => network)
    : shellPage(network, cachedShell);
});

const cachedOrNetwork = Effect.fnUntraced(function* (request: Request) {
  // This deploy's copy first; then any of this app's caches, where a page still running the
  // previous deploy finds its chunks.
  const cached = yield* attempt("match", () =>
    caches
      .match(request, { cacheName: version })
      .then((current) => current ?? caches.match(request)),
  );

  if (cached !== undefined && !isFallbackPage(cached)) {
    return cached;
  }

  const response = yield* attempt("fetch", () => self.fetch(request));

  if (response.ok && !isFallbackPage(response)) {
    const cache = yield* attempt("open", () => caches.open(version));

    yield* attempt("put", () => cache.put(request, response.clone()));
  }

  return response;
});

const handled = (request: Request) => {
  const url = new URL(request.url);

  return (
    request.method === "GET" &&
    url.origin === self.location.origin &&
    !Str.startsWith("/api/")(url.pathname)
  );
};

self.addEventListener("install", (event) => {
  event.waitUntil(Effect.runPromise(cacheShell));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(Effect.runPromise(dropOldCaches));
});

self.addEventListener("fetch", (event) => {
  if (handled(event.request)) {
    event.respondWith(
      Effect.runPromise(
        event.request.mode === "navigate"
          ? navigation(event.request)
          : cachedOrNetwork(event.request),
      ),
    );
  }
});

const decodeQuestion = Schema.decodeUnknownEffect(WorkerQuestion);

const encodeBuild = Schema.encodeEffect(BuildInfoJson);

const answers = {
  build: encodeBuild(deviceBuild),
  openOwnShell: Clock.currentTimeMillis.pipe(
    Effect.flatMap((now) =>
      Ref.set(ownShellUntil, now + Duration.toMillis(ownShellPatience)),
    ),
    Effect.as("done"),
  ),
} as const;

self.addEventListener("message", (event) => {
  event.waitUntil(
    Effect.runPromise(
      decodeQuestion(event.data).pipe(
        Effect.flatMap((question) => answers[question]),
        Effect.flatMap((answer) =>
          Effect.sync(() => event.ports[0]?.postMessage(answer)),
        ),
        Effect.ignore({ log: "Warn", message: "A page's question got lost" }),
      ),
    ),
  );
});
