// Template (apps/web/src/kit/keepPlace.ts): references/lists.md. The page needs
// `overflow-anchor: none`. `keepPlace` is plain DOM; only `KeepPlace`, at the end, is effect/ui.
/**
 * Keeps the reader's place in a page with a long list, by hand: Safari does not do it when
 * something above changes, and a list that leaves the page for another view comes back where it
 * was. The page scrolls as always; this only corrects it, before the browser paints.
 *
 * What it reads from the page it is mounted on: the list (`data-place-list`, whose value is
 * whether it holds the reader's place also at its start) and its rows (`data-place-row`, each with
 * its id). When the list's `data-place-jump` changes, the list's start comes into sight.
 */
import { Array as Arr, Deferred, Effect, Option, Queue, Stream } from "effect";
import { Mount } from "effect/ui";

/** Where the list's first row is: in sight or still to come, or above what the reader sees. */
export type ListStart = "ahead" | "passed";

/** Whether rows that come in at the list's start push the others down, while it is in sight. */
export type StartHold = "pushes" | "holds";

/** A row and where it is in the page's content, whatever the scroll. */
interface PlacedRow {
  readonly id: string;
  readonly top: number;
}

/** What was in sight the last time anybody looked. */
interface Place {
  readonly scroll: number;
  /** Whether the list's edge was above the screen: what comes in before a row does not move it. */
  readonly isEdgePassed: boolean;
  /** What the list asked for then: the change that ends it is still to be held. */
  readonly hold: StartHold;
  readonly rows: ReadonlyArray<PlacedRow>;
}

/** How many rows are remembered from the first one in sight: some may be gone, or moved. */
const remembered = 12;

/** Less than this (px) is rounding. */
const noise = 0.5;

/** How long after the list comes back its place wins over other scrolls, in ms. */
const settleTime = 600;

/** What a person does to scroll by themselves: from then on, the place is theirs. */
const ownMoves = ["touchstart", "wheel", "pointerdown", "keydown"] as const;

const rowId = (row: HTMLElement) => row.dataset["placeRow"] ?? "";

/** The first row that ends below the top of the screen: the rows go down the page in order. */
const firstInSight = (rows: ReadonlyArray<HTMLElement>): number => {
  const search = (from: number, to: number): number => {
    if (from >= to) {
      return from;
    }

    const middle = Math.floor((from + to) / 2);

    const isAbove = Option.exists(
      Arr.get(rows, middle),
      (row) => row.getBoundingClientRect().bottom <= 0,
    );

    return isAbove ? search(middle + 1, to) : search(from, middle);
  };

  return search(0, rows.length);
};

/**
 * How far the remembered rows have moved. One of them may have moved by itself (it got another
 * date): the first distance that two rows agree on, else the first row's.
 */
export const shiftOf = (
  before: ReadonlyArray<PlacedRow>,
  now: ReadonlyArray<PlacedRow>,
): number => {
  const moves = Arr.getSomes(
    Arr.map(before, ({ id, top }) =>
      Option.map(
        Arr.findFirst(now, (row) => row.id === id),
        (row) => row.top - top,
      ),
    ),
  );

  return Arr.findFirst(moves, (move, at) =>
    Arr.some(
      moves,
      (other, otherAt) => otherAt !== at && Math.abs(other - move) <= noise,
    ),
  ).pipe(
    Option.orElse(() => Arr.head(moves)),
    Option.getOrElse(() => 0),
  );
};

/** What the keeper knows between two changes of the page. */
interface Keeping {
  /** None until the list is on the page for the first time. */
  place: Option.Option<Place>;
  /** Whether the list has left the page since `place`. */
  list: "here" | "away";
  /** Until when (`performance.now()`) a list that came back goes where `place` says. */
  settlesAt: number;
  jump: Option.Option<string>;
  reported: ListStart;
}

interface PlaceKeeper {
  /** Where the list starts now; none while it is not on the page. */
  readonly start: () => Option.Option<ListStart>;
  readonly stop: () => void;
}

/** Follows `page` until stopped. `report` hears of the list's start, `seen` of its first look. */
const keepPlace = (
  page: HTMLElement,
  report: (start: ListStart) => void,
  seen: () => void,
): PlaceKeeper => {
  const state: Keeping = {
    place: Option.none(),
    list: "here",
    settlesAt: 0,
    jump: Option.none(),
    reported: "ahead",
  };

  const listOf = () =>
    Option.fromNullishOr(page.querySelector<HTMLElement>("[data-place-list]"));

  const rowsOf = (list: HTMLElement) =>
    Arr.fromIterable(list.querySelectorAll<HTMLElement>("[data-place-row]"));

  const placed = (rows: ReadonlyArray<HTMLElement>) => {
    const origin = page.getBoundingClientRect().top;

    return Arr.map(rows, (row) => ({
      id: rowId(row),
      top: row.getBoundingClientRect().top - origin,
    }));
  };

  /** By its first row, not its edge: while that one is in sight, so is what comes in before it. */
  const startOf = (list: HTMLElement): ListStart =>
    Option.fromNullishOr(
      list.querySelector<HTMLElement>("[data-place-row]"),
    ).pipe(Option.exists((row) => row.getBoundingClientRect().bottom <= 0))
      ? "passed"
      : "ahead";

  const holdOf = (list: HTMLElement): StartHold =>
    list.dataset["placeList"] === "holds" ? "holds" : "pushes";

  const jumpOf = (list: HTMLElement) =>
    Option.fromUndefinedOr(list.dataset["placeJump"]);

  const isSameJump = (list: HTMLElement) =>
    Option.getOrUndefined(state.jump) === list.dataset["placeJump"];

  const look = (list: HTMLElement) => {
    const rows = rowsOf(list);
    const first = firstInSight(rows);
    const start = startOf(list);
    const hold = holdOf(list);
    const isFirstLook = Option.isNone(state.place);

    const isHoldNew = Option.exists(
      state.place,
      (place) => place.hold !== hold,
    );

    state.jump = jumpOf(list);
    state.place = Option.some({
      scroll: window.scrollY,
      isEdgePassed: list.getBoundingClientRect().top < 0,
      hold,
      rows: placed(rows.slice(first, first + remembered)),
    });

    if (isFirstLook) {
      seen();
    }

    // A list that stops holding its start has to hear whether the reader is there, as before.
    if (start !== state.reported || isHoldNew) {
      state.reported = start;
      report(start);
    }
  };

  /** How far what was in sight has moved since the last look. */
  const shiftSince = (list: HTMLElement, place: Place) => {
    const known = Arr.map(place.rows, ({ id }) => id);

    return shiftOf(
      place.rows,
      placed(Arr.filter(rowsOf(list), (row) => known.includes(rowId(row)))),
    );
  };

  const goTo = (top: number) => {
    if (Math.abs(window.scrollY - top) > noise) {
      window.scrollTo({ top, behavior: "instant" });
    }
  };

  /** Puts the list where it was when it left the page. */
  const bringBack = (list: HTMLElement, place: Place) =>
    goTo(place.scroll + (place.isEdgePassed ? shiftSince(list, place) : 0));

  const isSettling = () => performance.now() < state.settlesAt;

  /** The person scrolls: from here on, the place is where they are. */
  const letGo = () => {
    if (isSettling()) {
      state.settlesAt = 0;
      Option.map(listOf(), look);
    }
  };

  /** The list is on the page, and something on it may have changed since `place`. */
  const correct = (list: HTMLElement, place: Place) => {
    if (state.list === "away") {
      state.list = "here";
      state.settlesAt = performance.now() + settleTime;
    }

    if (isSettling()) {
      bringBack(list, place);

      return;
    }

    if (!isSameJump(list)) {
      list.scrollIntoView({ block: "start", behavior: "instant" });
    } else if (place.isEdgePassed || place.hold === "holds") {
      goTo(window.scrollY + shiftSince(list, place));
    }

    look(list);
  };

  const onChange = () =>
    Option.match(listOf(), {
      onNone: () => {
        state.list = "away";
      },
      onSome: (list) =>
        Option.match(state.place, {
          onNone: () => {
            state.list = "here";
            look(list);
          },
          onSome: (place) => correct(list, place),
        }),
    });

  const onScroll = () =>
    Option.map(listOf(), (list) =>
      // The Router puts back the position it saved, from before what changed meanwhile.
      state.place.pipe(
        Option.filter(isSettling),
        Option.match({
          onNone: () => look(list),
          onSome: (place) => bringBack(list, place),
        }),
      ),
    );

  const changes = new MutationObserver(onChange);
  // What only grows or shrinks (a notice, a picture) says so after the layout, before the paint.
  const sizes = new ResizeObserver(onChange);

  changes.observe(page, {
    childList: true,
    subtree: true,
    attributeFilter: ["data-place-jump", "data-place-list"],
  });
  sizes.observe(page);
  window.addEventListener("scroll", onScroll, { passive: true });
  Arr.forEach(ownMoves, (move) =>
    window.addEventListener(move, letGo, { passive: true, capture: true }),
  );
  onChange();

  return {
    start: () => Option.map(listOf(), startOf),
    stop: () => {
      changes.disconnect();
      sizes.disconnect();
      window.removeEventListener("scroll", onScroll);
      Arr.forEach(ownMoves, (move) =>
        window.removeEventListener(move, letGo, { capture: true }),
      );
    },
  };
};

/**
 * Mount it on the page (its `main`). It emits whenever the list's start is passed or seen again,
 * whenever the list holds its start or stops doing so, and once where it is after the page has
 * settled: a page that opens far down gets there after its first paint.
 */
export const KeepPlace = Mount.makeStream(
  "KeepPlace",
  {},
  (page: HTMLElement) =>
    Stream.callback<ListStart>(
      Effect.fnUntraced(function* (queue) {
        const seen = yield* Deferred.make<void>();

        const keeper = yield* Effect.acquireRelease(
          Effect.sync(() =>
            keepPlace(
              page,
              (start) => Queue.offerUnsafe(queue, start),
              () => Deferred.doneUnsafe(seen, Effect.void),
            ),
          ),
          ({ stop }) => Effect.sync(stop),
        );

        yield* Deferred.await(seen).pipe(
          Effect.andThen(Effect.sleep(settleTime)),
          Effect.andThen(
            Effect.sync(() =>
              Option.map(keeper.start(), (start) =>
                Queue.offerUnsafe(queue, start),
              ),
            ),
          ),
          Effect.forkScoped,
        );
      }),
    ),
);
