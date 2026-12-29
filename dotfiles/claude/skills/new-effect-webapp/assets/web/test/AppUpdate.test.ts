// Template (apps/web/test/AppUpdate.test.ts).
import { describe, expect, it } from "@effect/vitest";
import { type Obstacle, UpdatePhase } from "@repo/domain/AppUpdate";
import {
  type BuildInfo,
  BuildInfo as BuildInfoSchema,
  BuildSha,
} from "@repo/domain/Version";
import {
  DateTime,
  Duration,
  Effect,
  Layer,
  Number as Num,
  Option,
  PubSub,
  Ref,
  Schema,
  Stream,
} from "effect";
import {
  HttpClient,
  HttpClientError,
  HttpClientRequest,
  HttpClientResponse,
} from "effect/http";
import { KeyValueStore } from "effect/persistence";
import { TestClock } from "effect/testing";
import { AppUpdate, checkInterval } from "../src/updates/AppUpdate";
import { InstalledApp, NotInstalled } from "../src/updates/InstalledApp";
import { type Hint, PublishedVersion } from "../src/updates/PublishedVersion";
import { UnsavedWork } from "../src/updates/UnsavedWork";

const start = DateTime.makeUnsafe("2026-12-28T10:00:00Z");

const buildAfter = (sha: string, hours: number): BuildInfo => ({
  sha: BuildSha.make(sha),
  builtAt: Option.some(start.pipe(DateTime.add({ hours: hours - 100 }))),
});

const first = buildAfter("aaaaaaa", 1);

const second = buildAfter("bbbbbbb", 2);

const third = buildAfter("ccccccc", 3);

const encodeBuild = Schema.encodeEffect(BuildInfoSchema);

const { cases } = UpdatePhase;

/** How bringing a version goes. */
type Installing = "installs" | "slowly" | NotInstalled["problem"];

/** One phone and the server, in a test's hands, whatever page the phone has open. */
const makeWorld = Effect.gen(function* () {
  const server = yield* Ref.make<BuildInfo | "offline" | "nonsense">(first);
  const asked = yield* Ref.make(0);
  const installing = yield* Ref.make<Installing>("installs");
  const installed = yield* Ref.make(first);
  const obstacle = yield* Ref.make(Option.none<Obstacle>());
  const shown = yield* Ref.make(true);
  const reopened = yield* Ref.make(0);
  const preparing = yield* Ref.make(Duration.zero);
  const hints = yield* PubSub.unbounded<Hint>();
  const released = yield* PubSub.unbounded<void>();
  const replaced = yield* PubSub.unbounded<void>();
  const kept = yield* Layer.build(KeyValueStore.layerMemory);

  const http = HttpClient.make((request) =>
    Effect.gen(function* () {
      yield* Ref.update(asked, Num.increment);

      const answer = yield* Ref.get(server);

      if (answer === "offline") {
        return yield* new HttpClientError.HttpClientError({
          reason: new HttpClientError.TransportError({
            request,
            description: "offline",
          }),
        });
      }

      const body =
        answer === "nonsense" ? {} : yield* Effect.orDie(encodeBuild(answer));

      return HttpClientResponse.fromWeb(request, Response.json(body));
    }),
  ).pipe(
    HttpClient.mapRequest(HttpClientRequest.prependUrl("http://localhost")),
  );

  const install = Effect.fnUntraced(function* (wanted: BuildInfo) {
    const how = yield* Ref.get(installing);

    if (how !== "installs" && how !== "slowly") {
      return yield* NotInstalled.make({ problem: how });
    }

    if (how === "slowly") {
      yield* Effect.sleep("1 minute");
    }

    yield* Ref.set(installed, wanted);
  });

  const services = Layer.mergeAll(
    Layer.succeedContext(kept),
    Layer.succeed(InstalledApp, {
      installed: Ref.get(installed).pipe(Effect.asSome),
      replaced: Stream.fromPubSub(replaced),
      install,
      prepareReopen: preparing.pipe(Ref.get, Effect.flatMap(Effect.sleep)),
      reopen: Ref.update(reopened, Num.increment),
      isShown: Ref.get(shown),
    }),
    Layer.succeed(UnsavedWork, {
      whileHeld: () => Stream.never,
      during: () => (effect) => effect,
      first: Ref.get(obstacle),
      letGo: Effect.fn("UnsavedWork.letGo")(function* () {
        yield* released.pipe(Stream.fromPubSub, Stream.runHead);
      }),
    }),
    Layer.effect(
      PublishedVersion,
      PublishedVersion.make(Stream.fromPubSub(hints)),
    ).pipe(Layer.provide(Layer.succeed(HttpClient.HttpClient, http))),
    DateTime.layerCurrentZoneNamed("Europe/Madrid"),
  );

  /** The app opens on this phone with the code of `build`. */
  const open = Effect.fnUntraced(function* (build: BuildInfo) {
    const context = yield* services.pipe(Layer.fresh, Layer.build);
    const app = yield* AppUpdate.make(build).pipe(Effect.provide(context));

    yield* TestClock.adjust("1 second");

    const now = app.version.pipe(Stream.runHead, Effect.map(Option.getOrThrow));

    return { ...app, now };
  });

  return {
    server,
    asked,
    installing,
    installed,
    obstacle,
    shown,
    reopened,
    preparing,
    hint: (hint: Hint) => PubSub.publish(hints, hint),
    release: PubSub.publish(released, undefined),
    replace: PubSub.publish(replaced, undefined),
    open,
  };
});

const expectValue = <A>(ref: Ref.Ref<A>, expected: A) =>
  ref.pipe(
    Ref.get,
    Effect.map((value) => expect(value).toBe(expected)),
  );

/** The tests start on a real day, as «tomorrow» is part of what they look at. */
const onDay = start.pipe(DateTime.toEpochMillis, TestClock.setTime);

/** One at a time: each question is answered before the next one is due. */
const fourIntervals = TestClock.adjust(checkInterval).pipe(
  Effect.repeat({ times: 3 }),
);

describe("AppUpdate", () => {
  it.effect("tells of a new version as the app opens, and brings it once", () =>
    Effect.gen(function* () {
      yield* onDay;

      const world = yield* makeWorld;

      yield* Ref.set(world.server, second);

      const app = yield* world.open(first);
      const offered = yield* app.now;

      expect(offered.phase).toStrictEqual(cases.Available.make({}));
      expect(offered.update).toStrictEqual(Option.some(second));
      expect(offered.suggested).toBe(true);

      yield* app.update;
      yield* TestClock.adjust("1 second");
      yield* expectValue(world.reopened, 1);

      // The app that opens is the new one.
      const next = yield* world.open(second);
      const after = yield* next.now;

      expect(after.phase).toStrictEqual(cases.UpToDate.make({}));
      expect(after.suggested).toBe(false);
    }),
  );

  it.effect("never opens again by itself, whatever arrives", () =>
    Effect.gen(function* () {
      const world = yield* makeWorld;
      const app = yield* world.open(first);

      yield* Ref.set(world.server, second);
      yield* Ref.set(world.installed, second);
      yield* world.replace;
      yield* TestClock.adjust("3 hours");

      const { phase } = yield* app.now;

      expect(phase).toStrictEqual(
        cases.Ready.make({ inTheWay: Option.none() }),
      );
      yield* expectValue(world.reopened, 0);
    }),
  );

  it.effect("says what is in the way and stops saying it once it is gone", () =>
    Effect.gen(function* () {
      const world = yield* makeWorld;

      yield* Ref.set(world.server, second);
      yield* Ref.set(world.obstacle, Option.some("form"));

      const app = yield* world.open(first);

      yield* app.update;
      yield* TestClock.adjust("1 second");

      const blocked = yield* app.now;

      expect(blocked.phase).toStrictEqual(
        cases.Ready.make({ inTheWay: Option.some("form") }),
      );

      yield* Ref.set(world.obstacle, Option.none());
      yield* world.release;
      yield* TestClock.adjust("1 second");

      const free = yield* app.now;

      expect(free.phase).toStrictEqual(
        cases.Ready.make({ inTheWay: Option.none() }),
      );
      yield* expectValue(world.reopened, 0);

      yield* app.update;
      yield* TestClock.adjust("1 second");
      yield* expectValue(world.reopened, 1);
    }),
  );

  it.effect(
    "sees what the person begins while the worker answers, up to the reload",
    () =>
      Effect.gen(function* () {
        const world = yield* makeWorld;

        yield* Ref.set(world.server, second);
        yield* Ref.set(world.preparing, Duration.seconds(3));

        const app = yield* world.open(first);

        yield* app.update;
        yield* TestClock.adjust("1 second");
        yield* Ref.set(world.obstacle, Option.some("form"));
        yield* TestClock.adjust("5 seconds");

        const { phase } = yield* app.now;

        expect(phase).toStrictEqual(
          cases.Ready.make({ inTheWay: Option.some("form") }),
        );
        yield* expectValue(world.reopened, 0);

        // No try was made, so the next opening does not speak of one that failed.
        const next = yield* world.open(first);
        const later = yield* next.now;

        expect(later.phase).toStrictEqual(
          cases.Ready.make({ inTheWay: Option.none() }),
        );
      }),
  );

  it.effect("does not surprise someone who waited long for the download", () =>
    Effect.gen(function* () {
      const world = yield* makeWorld;

      yield* Ref.set(world.server, second);
      yield* Ref.set(world.installing, "slowly");

      const app = yield* world.open(first);

      yield* app.update;
      yield* TestClock.adjust("30 seconds");

      const during = yield* app.now;

      expect(during.phase).toStrictEqual(cases.Downloading.make({}));

      yield* TestClock.adjust("1 minute");

      const after = yield* app.now;

      expect(after.phase).toStrictEqual(
        cases.Ready.make({ inTheWay: Option.none() }),
      );
      yield* expectValue(world.reopened, 0);
    }),
  );

  it.effect(
    "says when the new version does not come, and can be tried again",
    () =>
      Effect.gen(function* () {
        const world = yield* makeWorld;

        yield* Ref.set(world.server, second);
        yield* Ref.set(world.installing, "not-arrived");

        const app = yield* world.open(first);

        yield* app.update;
        yield* TestClock.adjust("1 second");

        const failed = yield* app.now;

        expect(failed.phase).toStrictEqual(
          cases.Failed.make({ problem: "not-arrived" }),
        );
        yield* expectValue(world.reopened, 0);

        yield* Ref.set(world.installing, "installs");
        yield* app.update;
        yield* TestClock.adjust("1 second");
        yield* expectValue(world.reopened, 1);
      }),
  );

  it.effect(
    "says that it opened with the old version, and does not go round in circles",
    () =>
      Effect.gen(function* () {
        const world = yield* makeWorld;

        yield* Ref.set(world.server, second);

        const app = yield* world.open(first);

        yield* app.update;
        yield* TestClock.adjust("1 second");

        // The page that comes is the old one all the same.
        const again = yield* world.open(first);
        const version = yield* again.now;

        expect(version.phase).toStrictEqual(
          cases.Failed.make({ problem: "not-applied" }),
        );
        expect(version.suggested).toBe(true);

        yield* TestClock.adjust("2 hours");
        yield* expectValue(world.reopened, 1);

        // It says it once: the next opening starts afresh.
        const later = yield* world.open(first);
        const { phase } = yield* later.now;

        expect(phase).toStrictEqual(
          cases.Ready.make({ inTheWay: Option.none() }),
        );
      }),
  );

  it.effect("remembers «Ahora no» until tomorrow or the next version", () =>
    Effect.gen(function* () {
      yield* onDay;

      const world = yield* makeWorld;

      yield* Ref.set(world.server, second);

      const app = yield* world.open(first);

      yield* app.putOff;
      expect((yield* app.now).suggested).toBe(false);

      // Also the next time it opens today; the settings go on offering it.
      const again = yield* world.open(first);
      const today = yield* again.now;

      expect(today.suggested).toBe(false);
      expect(today.update).toStrictEqual(Option.some(second));

      yield* Ref.set(world.server, third);
      yield* world.hint("look");
      yield* TestClock.adjust("1 second");
      expect((yield* again.now).suggested).toBe(true);

      yield* again.putOff;
      expect((yield* again.now).suggested).toBe(false);
      yield* TestClock.adjust("1 day");
      expect((yield* again.now).suggested).toBe(true);
    }),
  );

  it.effect(
    "asks on opening and now and then while in front, never without a connection",
    () =>
      Effect.gen(function* () {
        const world = yield* makeWorld;
        const app = yield* world.open(first);

        yield* expectValue(world.asked, 1);

        yield* fourIntervals;
        yield* expectValue(world.asked, 5);

        yield* Ref.set(world.shown, false);
        yield* fourIntervals;
        yield* expectValue(world.asked, 5);

        // The settings open, again and again while the answer comes: it is one question. Whoever
        // opened them may leave meanwhile, and the answer comes all the same.
        yield* app.check;
        yield* app.check;
        yield* app.check;
        yield* TestClock.adjust("100 millis");
        expect((yield* app.now).phase).toStrictEqual(
          cases.Checking.make({ isRetry: false }),
        );
        yield* TestClock.adjust("1 second");
        yield* expectValue(world.asked, 6);
        expect((yield* app.now).phase).toStrictEqual(cases.UpToDate.make({}));

        // A new version is told as soon as the server says it.
        yield* Ref.set(world.server, second);
        yield* app.check;
        yield* TestClock.adjust("100 millis");
        yield* expectValue(world.asked, 7);
        expect((yield* app.now).phase).toStrictEqual(cases.Available.make({}));
      }),
  );

  it.effect(
    "tells by itself of a version published while the app is in front",
    () =>
      Effect.gen(function* () {
        const world = yield* makeWorld;
        const app = yield* world.open(first);

        yield* Ref.set(world.server, second);
        expect((yield* app.now).suggested).toBe(false);

        yield* TestClock.adjust(checkInterval);

        const told = yield* app.now;

        expect(told.phase).toStrictEqual(cases.Available.make({}));
        expect(told.suggested).toBe(true);
        yield* expectValue(world.reopened, 0);
      }),
  );

  it.effect(
    "tells of a version published in the background on coming back, and not before",
    () =>
      Effect.gen(function* () {
        const world = yield* makeWorld;
        const app = yield* world.open(first);

        yield* Ref.set(world.shown, false);
        yield* Ref.set(world.server, second);
        yield* TestClock.adjust("3 hours");
        yield* expectValue(world.asked, 1);
        expect((yield* app.now).suggested).toBe(false);

        yield* Ref.set(world.shown, true);
        yield* world.hint("look");
        yield* TestClock.adjust("1 second");
        yield* expectValue(world.asked, 2);
        expect((yield* app.now).suggested).toBe(true);
      }),
  );

  it.effect(
    "checks without hiding what it was saying, nor holding «Actualizar» back",
    () =>
      Effect.gen(function* () {
        const world = yield* makeWorld;

        yield* Ref.set(world.server, second);
        yield* Ref.set(world.installing, "not-arrived");

        const app = yield* world.open(first);

        // The settings open and close while the notice says each thing.
        const checkSays = Effect.fnUntraced(function* (phase: UpdatePhase) {
          const asked = yield* Ref.get(world.asked);

          yield* app.check;
          expect((yield* app.now).phase).toStrictEqual(phase);
          yield* TestClock.adjust("1 second");
          expect((yield* app.now).phase).toStrictEqual(phase);
          yield* expectValue(world.asked, asked + 1);
        });

        yield* checkSays(cases.Available.make({}));

        yield* app.update;
        yield* TestClock.adjust("1 second");
        yield* checkSays(cases.Failed.make({ problem: "not-arrived" }));

        yield* Ref.set(world.installing, "installs");
        yield* Ref.set(world.obstacle, Option.some("form"));
        yield* app.update;
        yield* TestClock.adjust("1 second");
        yield* checkSays(cases.Ready.make({ inTheWay: Option.some("form") }));

        // A tap while it checks is not lost, and the check's end does not cut it short.
        const next = yield* world.open(first);

        yield* Ref.set(world.server, third);
        yield* Ref.set(world.installing, "slowly");
        yield* next.check;
        yield* next.update;
        yield* TestClock.adjust("2 seconds");
        expect((yield* next.now).phase).toStrictEqual(
          cases.Downloading.make({}),
        );
      }),
  );

  it.effect("tells no connection from an answer that says nothing", () =>
    Effect.gen(function* () {
      const world = yield* makeWorld;
      const app = yield* world.open(first);
      const checkedAt = (yield* app.now).checkedAt;

      const checkWith = Effect.fnUntraced(function* (
        answer: "offline" | "nonsense",
      ) {
        yield* Ref.set(world.server, answer);
        yield* app.check;
        yield* TestClock.adjust("1 second");

        return yield* app.now;
      });

      const nonsense = yield* checkWith("nonsense");

      expect(nonsense.phase).toStrictEqual(
        cases.Failed.make({ problem: "check-failed" }),
      );

      // «Reintentar», which goes wrong again.
      yield* app.check;
      expect((yield* app.now).phase).toStrictEqual(
        cases.Checking.make({ isRetry: true }),
      );
      yield* TestClock.adjust("1 second");
      expect((yield* app.now).phase).toStrictEqual(nonsense.phase);

      const offline = yield* checkWith("offline");

      expect(offline.phase).toStrictEqual(cases.Offline.make({}));
      // What it knew stays.
      expect(offline.checkedAt).toStrictEqual(checkedAt);

      // Opening the settings now does not say that it looks: there is nobody to ask.
      yield* app.check;
      expect((yield* app.now).phase).toStrictEqual(cases.Offline.make({}));

      yield* Ref.set(world.server, first);
      yield* world.hint("look");
      yield* TestClock.adjust("1 second");
      expect((yield* app.now).phase).toStrictEqual(cases.UpToDate.make({}));
    }),
  );
});
