// Template (apps/web/src/updates/UnsavedWork.ts): references/updates.md.
import { firstObstacle, type Obstacle } from "@repo/domain/AppUpdate";
import {
  Array as Arr,
  Context,
  Effect,
  Layer,
  Option,
  Stream,
  SubscriptionRef,
} from "effect";

/** How long the last changes have to reach the device before they are said to be in the way. */
const savingPatience = "5 seconds";

/** `present` without one of its `gone`. */
const withoutOne = (present: ReadonlyArray<Obstacle>, gone: Obstacle) => {
  const index = present.indexOf(gone);

  return index === -1 ? present : Arr.remove(present, index);
};

/**
 * What a reload would lose: each form says so while it holds something, each upload or import
 * while it runs, and an update waits for them (`AppUpdate`).
 */
export class UnsavedWork extends Context.Service<
  UnsavedWork,
  {
    /** While it runs, the page holds `what`: a component's subscription. */
    readonly whileHeld: (what: Obstacle) => Stream.Stream<never>;
    /** `effect`, which a reload would cut short. */
    readonly during: (
      what: Obstacle,
    ) => <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>;
    /** What is in the way now, once the last changes have had a moment to be saved. */
    readonly first: Effect.Effect<Option.Option<Obstacle>>;
    /** Done once nothing on the page holds `obstacle`. */
    readonly letGo: (obstacle: Obstacle) => Effect.Effect<void>;
  }
>()("@repo/web/updates/UnsavedWork") {
  /** `saved` ends once everything written is on this device (local-first), or at once. */
  static readonly make = Effect.fnUntraced(function* (
    saved: Effect.Effect<void>,
  ) {
    const present = yield* SubscriptionRef.make<ReadonlyArray<Obstacle>>([]);

    const hold = (what: Obstacle) =>
      SubscriptionRef.update(present, Arr.append(what));

    const drop = (what: Obstacle) =>
      SubscriptionRef.update(present, (held) => withoutOne(held, what));

    const first = Effect.gen(function* () {
      const isSaved = yield* Effect.timeoutOption(saved, savingPatience);
      // Last, as the person may have started to write meanwhile.
      const held = yield* SubscriptionRef.get(present);

      return firstObstacle(
        Option.isSome(isSaved) ? held : [...held, "changes"],
      );
    }).pipe(Effect.withSpan("UnsavedWork.first"));

    const letGo = Effect.fn("UnsavedWork.letGo")(function* (
      obstacle: Obstacle,
    ) {
      yield* SubscriptionRef.changes(present).pipe(
        Stream.dropWhile((held) => !Arr.contains(held, obstacle)),
        Stream.filter((held) => !Arr.contains(held, obstacle)),
        Stream.runHead,
      );
    });

    return {
      whileHeld: (what: Obstacle) =>
        Stream.never.pipe(
          Stream.onStart(hold(what)),
          Stream.ensuring(drop(what)),
        ),
      during:
        (what: Obstacle) =>
        <A, E, R>(effect: Effect.Effect<A, E, R>) =>
          Effect.acquireUseRelease(
            hold(what),
            () => effect,
            () => drop(what),
          ),
      first,
      letGo,
    };
  });

  static readonly layer = Layer.effect(this, this.make(Effect.void));
}

/** A component's subscription to say that it holds `what`. */
export const holding = (what: Obstacle) =>
  Stream.unwrap(UnsavedWork.useSync((unsaved) => unsaved.whileHeld(what)));
