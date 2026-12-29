// Template (apps/web/src/updates/AppUpdate.ts): references/updates.md.
/**
 * The app's own version: whether the server has a later one, and bringing it when the person says
 * so. Nothing here opens the app again by itself, and an «Actualizar» does so at most once: if the
 * app comes back with the same version, it says it instead of trying again.
 *
 * Nobody has to look for a new version: the server is asked on opening, every `checkInterval` while
 * the app is in front, on opening the settings (their section calls `check`), and whenever
 * `PublishedVersion` finds a reason (coming back to the app, the connection returning).
 */
import {
  newerBuild,
  phaseOf,
  putOffUpdate,
  suggestsUpdate,
  type UpdateFacts,
  updateOf,
  UpdatePhase,
  UpdatePutOff,
  UpdateWork,
} from "@repo/domain/AppUpdate";
import { BuildInfo } from "@repo/domain/Version";
import {
  Context,
  DateTime,
  Duration,
  Effect,
  Layer,
  Option,
  Schema,
  Stream,
  SubscriptionRef,
} from "effect";
import { KeyValueStore } from "effect/persistence";
import { deviceBuild } from "./deviceBuild";
import { InstalledApp } from "./InstalledApp";
import { PublishedBuild, PublishedVersion } from "./PublishedVersion";
import { UnsavedWork } from "./UnsavedWork";

/**
 * How often the server is asked while the app stays in front. A question is one small GET that needs
 * no database, so the limit is not the cost but how soon it is of use: a deploy is told while whoever
 * is using the app still is. In the background it does not ask: coming back does.
 */
export const checkInterval = Duration.minutes(5);

/** «Buscando…» stays this long at least, or nobody would see that it looked. */
const seenChecking = Duration.millis(500);

/**
 * How long after the tap the app may still open again by itself. Someone who waited longer is
 * doing something else by then: the app says that the new version is ready, and they choose.
 */
export const promptWithin = Duration.seconds(10);

/** What this device keeps, one for whoever uses it: the version is the device's. */
const keys = {
  /** The last version the server said it has. */
  published: "__PROJECT__/published-build",
  putOff: "__PROJECT__/update-put-off",
  /** The version the app is about to open with. */
  attempt: "__PROJECT__/update-attempt",
} as const;

/** The version of this device, as the screens tell it. */
export const AppVersion = Schema.Struct({
  device: BuildInfo,
  /** What «Actualizar» brings, if there is something. */
  update: Schema.Option(BuildInfo),
  phase: UpdatePhase,
  /** When the server last said which version it has. */
  checkedAt: Schema.Option(Schema.DateTimeUtcFromString),
  /** When this was so, on the device's clock and in its zone. */
  now: Schema.DateTimeZonedFromString,
  /** Whether the app shows its notice now. */
  suggested: Schema.Boolean,
});

export type AppVersion = typeof AppVersion.Type;

/** One value kept on the device; one that cannot be read or written only costs a notice more. */
const keptIn = <
  S extends Schema.Constraint & {
    readonly DecodingServices: never;
    readonly EncodingServices: never;
  },
>(
  kvs: KeyValueStore.KeyValueStore,
  schema: S,
  key: string,
) => {
  const store = KeyValueStore.toSchemaStore(kvs, schema);

  const quietly = <A, E>(effect: Effect.Effect<A, E>, otherwise: A) =>
    effect.pipe(
      Effect.catch((error) =>
        Effect.logWarning(`${key} could not be read or saved`, error).pipe(
          Effect.as(otherwise),
        ),
      ),
    );

  return {
    get: quietly(store.get(key), Option.none()),
    set: (value: S["Type"]) =>
      quietly(Effect.asVoid(store.set(key, value)), undefined),
    remove: quietly(Effect.asVoid(kvs.remove(key)), undefined),
  };
};

const idleWork = UpdateWork.cases.Idle.make({});

/** What the device kept from before this page. */
const readKept = Effect.gen(function* () {
  const kvs = yield* KeyValueStore.KeyValueStore;

  const stores = {
    published: keptIn(kvs, PublishedBuild, keys.published),
    putOff: keptIn(kvs, UpdatePutOff, keys.putOff),
    attempt: keptIn(kvs, BuildInfo, keys.attempt),
  };

  const published = yield* stores.published.get;
  const putOff = yield* stores.putOff.get;
  const attempt = yield* stores.attempt.get;

  // Read once: whatever came of it, it is not tried again by itself.
  yield* stores.attempt.remove;

  return { stores, published, putOff, attempt };
});

/** What is known of the versions, and when the server last said something. */
interface Known {
  readonly facts: UpdateFacts;
  readonly checkedAt: Option.Option<DateTime.Utc>;
}

const appVersion = (
  { facts, checkedAt }: Known,
  putOff: Option.Option<UpdatePutOff>,
  now: DateTime.Zoned,
): AppVersion => {
  const phase = phaseOf(facts);
  const update = updateOf(facts);

  return {
    device: facts.device,
    update,
    phase,
    checkedAt,
    now,
    suggested: suggestsUpdate(phase, update, putOff, DateTime.toUtc(now)),
  };
};

/** Asks the server which version it has: on opening, and every `checkInterval` while in front. */
const askNowAndThen = (
  server: PublishedVersion["Service"],
  app: InstalledApp["Service"],
) =>
  server.ask.pipe(
    Effect.andThen(
      Effect.sleep(checkInterval).pipe(
        Effect.andThen(Effect.when(server.ask, app.isShown)),
        Effect.forever,
      ),
    ),
  );

type WorkRef = SubscriptionRef.SubscriptionRef<UpdateWork>;

/** Starts the download unless it is going on: whether it did. A check does not hold it back. */
const beginDownload = (work: WorkRef) =>
  SubscriptionRef.modify(work, (doing) =>
    UpdateWork.guards.Downloading(doing)
      ? [false, doing]
      : [true, UpdateWork.cases.Downloading.make({})],
  );

/** Starts a check if there is nothing else to tell: whether it did. */
const beginCheck = (work: WorkRef) =>
  SubscriptionRef.modify(work, (doing) => {
    const isRetry =
      UpdateWork.guards.Failed(doing) && doing.problem === "check-failed";

    return isRetry || UpdateWork.guards.Idle(doing)
      ? [true, UpdateWork.cases.Checking.make({ isRetry })]
      : [false, doing];
  });

export class AppUpdate extends Context.Service<
  AppUpdate,
  {
    readonly version: Stream.Stream<AppVersion>;
    /**
     * Asks the server now, telling how it goes, unless it is already asking. What the screens are
     * saying that matters more (a problem, what is in the way) stays: then it asks quietly.
     */
    readonly check: Effect.Effect<void>;
    /** Brings the new version and opens the app with it, unless something is in the way. */
    readonly update: Effect.Effect<void>;
    /** «Ahora no»: no notice of this version until tomorrow. */
    readonly putOff: Effect.Effect<void>;
  }
>()("@repo/web/updates/AppUpdate") {
  /** For a page that runs `device`. */
  static readonly make = Effect.fnUntraced(function* (device: BuildInfo) {
    const app = yield* InstalledApp;
    const server = yield* PublishedVersion;
    const unsaved = yield* UnsavedWork;
    const zone = yield* DateTime.CurrentTimeZone;
    const own = yield* Effect.scope;

    const { stores, ...kept } = yield* readKept;

    const work = yield* SubscriptionRef.make<UpdateWork>(
      Option.isSome(newerBuild(device, Option.toArray(kept.attempt)))
        ? UpdateWork.cases.Failed.make({ problem: "not-applied" })
        : idleWork,
    );

    const published = yield* SubscriptionRef.make(kept.published);
    const installed = yield* SubscriptionRef.make(Option.none<BuildInfo>());
    const putOffs = yield* SubscriptionRef.make(kept.putOff);

    const idle = SubscriptionRef.set(work, idleWork);

    const facts = Stream.zipLatestAll(
      SubscriptionRef.changes(published),
      SubscriptionRef.changes(installed),
      SubscriptionRef.changes(work),
      server.state,
    ).pipe(
      Stream.map(([said, opensWith, doing, { connection }]) => ({
        checkedAt: Option.map(said, ({ heardAt }) => heardAt),
        facts: {
          device,
          published: Option.map(said, ({ build }) => build),
          installed: opensWith,
          connection,
          work: doing,
        },
      })),
    );

    const version = Stream.zipLatest(
      facts,
      SubscriptionRef.changes(putOffs),
    ).pipe(
      Stream.mapEffect(([known, putOff]) =>
        Effect.map(DateTime.now, (now) =>
          appVersion(known, putOff, DateTime.setZone(now, zone)),
        ),
      ),
    );

    const lookInstalled = Effect.flatMap(app.installed, (build) =>
      SubscriptionRef.set(installed, build),
    );

    /** What the server said, whoever asked. */
    const hear = Effect.fnUntraced(function* (said: PublishedBuild) {
      yield* SubscriptionRef.set(published, Option.some(said));
      yield* stores.published.set(said);
      // An earlier check that went wrong says nothing any more.
      yield* SubscriptionRef.update(work, (doing) =>
        UpdateWork.guards.Failed(doing) && doing.problem === "check-failed"
          ? idleWork
          : doing,
      );
    });

    const askServer = Effect.gen(function* () {
      const [said] = yield* Effect.all(
        [server.ask, Effect.sleep(seenChecking)],
        { concurrency: "unbounded" },
      );

      const checked = Option.isSome(said)
        ? idleWork
        : UpdateWork.cases.Failed.make({ problem: "check-failed" });

      // «Actualizar» may have been tapped meanwhile.
      yield* SubscriptionRef.update(work, (doing) =>
        UpdateWork.guards.Checking(doing) ? checked : doing,
      );
    });

    const check = Effect.gen(function* () {
      const doing = yield* SubscriptionRef.get(work);

      if (UpdateWork.guards.Checking(doing)) {
        return;
      }

      const known = yield* server.state.pipe(Stream.runHead);

      // Without a connection it goes on saying so, rather than that it looks.
      if (
        Option.exists(known, ({ connection }) => connection === "offline") ||
        !(yield* beginCheck(work))
      ) {
        return yield* server.look;
      }

      // Leaving the screen does not stop it: it would say that it is looking for ever.
      yield* Effect.forkIn(askServer, own);
    }).pipe(Effect.withSpan("AppUpdate.check"));

    /** Opens the app with `update`, or says what is in the way and waits for the next tap. */
    const openWith = Effect.fnUntraced(function* (update: BuildInfo) {
      // The worker may take seconds to answer, so what is in the way is looked at after it: from
      // there to the reload nothing waits.
      yield* app.prepareReopen;

      const obstacle = yield* unsaved.first;

      if (Option.isNone(obstacle)) {
        yield* stores.attempt.set(update);

        return yield* app.reopen;
      }

      const by = obstacle.value;

      yield* SubscriptionRef.set(work, UpdateWork.cases.Blocked.make({ by }));

      // Once the person is done with it, the notice no longer asks them to.
      yield* unsaved
        .letGo(by)
        .pipe(
          Effect.andThen(
            SubscriptionRef.update(work, (doing) =>
              UpdateWork.guards.Blocked(doing) && doing.by === by
                ? idleWork
                : doing,
            ),
          ),
          Effect.forkIn(own),
        );
    });

    const bring = Effect.fnUntraced(function* (update: BuildInfo) {
      const [took] = yield* Effect.timed(app.install(update));

      yield* lookInstalled;

      yield* Duration.isGreaterThan(took, promptWithin)
        ? idle
        : openWith(update);
    });

    const update = Effect.gen(function* () {
      const known = yield* facts.pipe(Stream.runHead);

      const wanted = Option.flatMap(known, ({ facts: current }) =>
        updateOf(current),
      );

      if (Option.isNone(wanted) || !(yield* beginDownload(work))) {
        return;
      }

      yield* bring(wanted.value).pipe(
        Effect.catch((error) =>
          Effect.logWarning("The new version is not here", error).pipe(
            Effect.andThen(
              SubscriptionRef.set(
                work,
                UpdateWork.cases.Failed.make({ problem: error.problem }),
              ),
            ),
          ),
        ),
        // Leaving the screen does not stop it, and must not leave it half said.
        Effect.forkIn(own),
      );
    }).pipe(Effect.withSpan("AppUpdate.update"));

    const putOff = Effect.gen(function* () {
      const known = yield* facts.pipe(Stream.runHead);
      const now = yield* DateTime.now;

      yield* known.pipe(
        Option.flatMap(({ facts: current }) => updateOf(current)),
        Option.match({
          onNone: () => Effect.void,
          onSome: (offered) => {
            const kept = putOffUpdate(offered, DateTime.setZone(now, zone));

            return SubscriptionRef.set(putOffs, Option.some(kept)).pipe(
              Effect.andThen(stores.putOff.set(kept)),
            );
          },
        }),
      );
    }).pipe(Effect.withSpan("AppUpdate.putOff"));

    yield* server.state.pipe(
      Stream.map(({ published: said }) => said),
      Stream.changes,
      Stream.runForEach(
        Option.match({ onNone: () => Effect.void, onSome: hear }),
      ),
      Effect.forkScoped,
    );

    // The worker may be new since the last page, or become so because of another tab.
    yield* Stream.concat(Stream.succeed(undefined), app.replaced).pipe(
      Stream.runForEach(() => lookInstalled),
      Effect.forkScoped,
    );

    yield* Effect.forkScoped(askNowAndThen(server, app));

    return { version, check, update, putOff };
  });

  /** For the build this code came from. */
  static readonly layer = Layer.effect(this, this.make(deviceBuild));
}
