// Template (apps/web/src/updates/InstalledApp.ts): references/updates.md.
/**
 * The app as it is installed on this device: the service worker that opens it, the version it
 * opens it with, and bringing a new one. `sw.ts` takes over as soon as it is installed, so the
 * active worker is the one that answers the next opening.
 */
import { isNewerBuild } from "@repo/domain/AppUpdate";
import { type BuildInfo, BuildInfoJson } from "@repo/domain/Version";
import {
  Context,
  Deferred,
  Duration,
  Effect,
  Layer,
  Option,
  Schema,
  Stream,
} from "effect";
import { entryLock, type WorkerQuestion } from "./shellCaches";

/** The new version did not get here; the app says each in its own words. */
export class NotInstalled extends Schema.TaggedError<
  NotInstalled,
  { readonly brand: unique symbol }
>()("NotInstalled", {
  problem: Schema.Literals(["download-failed", "too-slow", "not-arrived"]),
  cause: Schema.optionalKey(Schema.Defect()),
}) {}

/** How long a worker may take to answer: a stopped one starts first, and an older one never does. */
const answerPatience = Duration.seconds(3);

/** How long the app's few megabytes may take to arrive. */
const downloadPatience = Duration.minutes(3);

const downloadFailed = (cause: unknown) =>
  NotInstalled.make({ problem: "download-failed", cause });

/** The worker's registration; none in a browser that runs no workers (a private window). */
const registration = Effect.tryPromise({
  try: () => navigator.serviceWorker.getRegistration(),
  catch: downloadFailed,
}).pipe(
  Effect.map(Option.fromNullishOr),
  Effect.orElseSucceed(() => Option.none<ServiceWorkerRegistration>()),
);

/** What `worker` answers; none when it does not. */
const ask = Effect.fnUntraced(function* (
  worker: ServiceWorker,
  question: WorkerQuestion,
) {
  const answer = yield* Deferred.make<unknown>();
  const { port1, port2 } = new MessageChannel();

  port1.addEventListener("message", ({ data }) => {
    Deferred.doneUnsafe(answer, Effect.succeed(data));
  });
  port1.start();
  worker.postMessage(question, [port2]);

  return yield* Deferred.await(answer).pipe(
    Effect.timeoutOption(answerPatience),
    Effect.ensuring(Effect.sync(() => port1.close())),
  );
});

const decodeBuild = Schema.decodeUnknownOption(BuildInfoJson);

const activeWorker = Effect.map(
  registration,
  Option.flatMapNullishOr(({ active }) => active),
);

const installed = Effect.flatMap(
  activeWorker,
  Option.match({
    onNone: () => Effect.succeedNone,
    onSome: (worker) =>
      Effect.map(ask(worker, "build"), Option.flatMap(decodeBuild)),
  }),
);

/** Whether the app would open with `wanted`, or something later. */
const opensWith = (wanted: BuildInfo) =>
  Effect.map(
    installed,
    Option.exists((build) => !isNewerBuild(wanted, build)),
  );

/** Done once `worker` has taken over; fails if the browser gives it up. */
const takesOver = (worker: ServiceWorker) =>
  Effect.callback<void, NotInstalled>((resume, signal) => {
    const look = () => {
      if (worker.state === "activated") {
        resume(Effect.void);
      }

      // A file did not arrive, or the server does not have them all yet.
      if (worker.state === "redundant") {
        resume(downloadFailed("the browser gave the new worker up"));
      }
    };

    worker.addEventListener("statechange", look, { signal });
    look();
  });

const install = Effect.fn("InstalledApp.install")(
  function* (wanted: BuildInfo) {
    const found = yield* registration;

    // Without a worker the server's page is the app: opening it again brings the new one.
    if (Option.isNone(found) || (yield* opensWith(wanted))) {
      return;
    }

    yield* Effect.tryPromise({
      try: () => found.value.update(),
      catch: downloadFailed,
    });

    const coming = Option.fromNullishOr(
      found.value.installing ?? found.value.waiting,
    );

    yield* Option.match(coming, {
      onNone: () => Effect.void,
      onSome: takesOver,
    });

    if (!(yield* opensWith(wanted))) {
      return yield* NotInstalled.make({ problem: "not-arrived" });
    }
  },
  Effect.timeoutOrElse({
    duration: downloadPatience,
    orElse: () => Effect.fail(NotInstalled.make({ problem: "too-slow" })),
  }),
);

const prepareReopen = Effect.gen(function* () {
  const worker = yield* activeWorker;

  yield* Option.match(worker, {
    onNone: () => Effect.succeedNone,
    onSome: (active) => ask(active, "openOwnShell"),
  });
}).pipe(Effect.withSpan("InstalledApp.prepareReopen"));

export class InstalledApp extends Context.Service<
  InstalledApp,
  {
    /** The version the app opens with next time; none without a worker, or with one that cannot say. */
    readonly installed: Effect.Effect<Option.Option<BuildInfo>>;
    /** Another worker has taken over, from this page or any other. */
    readonly replaced: Stream.Stream<void>;
    /** Brings the version `wanted`, or a later one, and waits until the app opens with it. */
    readonly install: (wanted: BuildInfo) => Effect.Effect<void, NotInstalled>;
    /** Has the next opening use the installed version, whatever page the server gives by then. */
    readonly prepareReopen: Effect.Effect<void>;
    /** Opens the app again, where it was: at once, so nothing can be written meanwhile. */
    readonly reopen: Effect.Effect<void>;
    /** Whether the person has the app in front. */
    readonly isShown: Effect.Effect<boolean>;
  }
>()("@repo/web/updates/InstalledApp") {
  static readonly browser = Layer.sync(this, () => ({
    installed,
    replaced:
      "serviceWorker" in navigator
        ? Stream.fromEventListener<Event>(
            navigator.serviceWorker,
            "controllerchange",
          ).pipe(Stream.map(() => undefined))
        : Stream.empty,
    install,
    prepareReopen,
    reopen: Effect.sync(() => globalThis.location.reload()),
    isShown: Effect.sync(() => document.visibilityState === "visible"),
  }));
}

/**
 * Says, for as long as this page lives, which deploy it runs, so that no worker drops its files:
 * `entry` is the address of the page's entry script.
 */
export const holdOwnFiles = (entry: string) =>
  Effect.callback<never>((_resume, signal) => {
    if (!("locks" in navigator)) {
      return;
    }

    void navigator.locks
      .request(
        entryLock(new URL(entry).pathname),
        { mode: "shared", signal },
        // A race of nobody never ends: the browser lets go of the lock when the page goes.
        () => Promise.race<never>([]),
      )
      .catch(() => undefined);
  });
