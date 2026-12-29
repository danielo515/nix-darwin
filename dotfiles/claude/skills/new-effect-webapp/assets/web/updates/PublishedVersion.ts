// Template (apps/web/src/updates/PublishedVersion.ts): references/updates.md. If the app already has
// a service that knows whether the server answers, give it `published` and `ask` instead of this.
/** Which build the server has, as far as this device knows, and whether it can be asked. */
import { BrowserStream } from "@effect/platform-browser";
import { BuildInfo } from "@repo/domain/Version";
import {
  Context,
  DateTime,
  Effect,
  Layer,
  Option,
  Queue,
  Schema,
  Semaphore,
  Stream,
  SubscriptionRef,
} from "effect";
import { FetchHttpClient, HttpClient, HttpClientResponse } from "effect/http";

/** How long an answer may take. */
const patience = "5 seconds";

/** What the server said, and when. */
export const PublishedBuild = Schema.Struct({
  build: BuildInfo,
  heardAt: Schema.DateTimeUtcFromString,
});

export type PublishedBuild = typeof PublishedBuild.Type;

export interface ServerState {
  /** Offline once a question got no answer; an answer that is no build still is an answer. */
  readonly connection: "offline" | "online";
  readonly published: Option.Option<PublishedBuild>;
}

/** The browser lost the network, or something happened that is worth asking about. */
export type Hint = "lost" | "look";

/** `navigator.onLine` is only worth believing when it says no. */
const browserHints: Stream.Stream<Hint> = Stream.suspend(() =>
  Stream.mergeAll(
    [
      BrowserStream.fromEventListenerWindow("offline").pipe(
        Stream.as<Hint>("lost"),
      ),
      BrowserStream.fromEventListenerWindow("online").pipe(
        Stream.as<Hint>("look"),
      ),
      BrowserStream.fromEventListenerDocument("visibilitychange").pipe(
        Stream.filter(() => document.visibilityState === "visible"),
        Stream.as<Hint>("look"),
      ),
    ],
    { concurrency: "unbounded" },
  ),
);

export class PublishedVersion extends Context.Service<
  PublishedVersion,
  {
    readonly state: Stream.Stream<ServerState>;
    /** Asks the server now; none when it does not answer, or not with a build. */
    readonly ask: Effect.Effect<Option.Option<PublishedBuild>>;
    /** Asks soon, and nobody waits for the answer. */
    readonly look: Effect.Effect<void>;
  }
>()("@repo/web/updates/PublishedVersion") {
  static readonly make = Effect.fnUntraced(function* (
    hints: Stream.Stream<Hint>,
  ) {
    const http = yield* HttpClient.HttpClient;
    const one = yield* Semaphore.make(1);
    const looks = yield* Queue.sliding<Hint>(1);

    const state = yield* SubscriptionRef.make<ServerState>({
      connection: "online",
      published: Option.none(),
    });

    const connected = (connection: ServerState["connection"]) =>
      SubscriptionRef.update(state, (known) => ({ ...known, connection }));

    const ask = Effect.gen(function* () {
      const response = yield* http
        .get("/api/version")
        .pipe(Effect.timeout(patience), Effect.option);

      yield* connected(Option.isSome(response) ? "online" : "offline");

      const build = yield* Effect.fromOption(response).pipe(
        Effect.flatMap(HttpClientResponse.schemaBodyJson(BuildInfo)),
        Effect.timeout(patience),
        Effect.option,
      );

      const heardAt = yield* DateTime.now;
      const heard = Option.map(build, (said) => ({ build: said, heardAt }));

      if (Option.isSome(heard)) {
        yield* SubscriptionRef.update(state, (known) => ({
          ...known,
          published: heard,
        }));
      }

      return heard;
    }).pipe(Semaphore.withPermit(one), Effect.withSpan("PublishedVersion.ask"));

    // One at a time, and one waiting is enough: they all ask the same.
    yield* Stream.merge(hints, Stream.fromQueue(looks)).pipe(
      Stream.buffer({ capacity: 1, strategy: "sliding" }),
      Stream.runForEach((hint) =>
        hint === "lost" ? connected("offline") : ask,
      ),
      Effect.forkScoped,
    );

    return {
      state: SubscriptionRef.changes(state),
      ask,
      look: Effect.asVoid(Queue.offer(looks, "look")),
    };
  });

  static readonly layer = Layer.effect(this, this.make(browserHints)).pipe(
    Layer.provide(FetchHttpClient.layer),
  );
}
