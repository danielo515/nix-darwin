// Template (apps/web/src/kit/keepPlace.ts, with `keepStill.ts` and `pageTop.ts`): references/lists.md.
// The page needs `overflow-anchor: none`. `keepPlace` is plain DOM; only `KeepPlace`, at the end, is
// effect/ui.
/**
 * Keeps the reader's place in a page with a long list, by hand: Safari does not do it when
 * something above changes, and a list that leaves the page for another view comes back where it
 * was. The page scrolls as always; this only corrects it, before the browser paints.
 *
 * What it reads from the page it is mounted on: the list (`data-place-list`, whose value is
 * whether it holds the reader's place also at its start) and its rows (`data-place-row`, each with
 * its id). When the list's `data-place-jump` changes, the list's start comes into sight.
 *
 * It measures from the page, so it does not see what comes in above it; `keepStill` does that part
 * for whoever is using something on the page.
 */
import { Array as Arr, Deferred, Effect, Option, Queue, Stream } from "effect";
import { Mount } from "effect/ui";
import { keepStill, remainderOf } from "./keepStill";
import { hearToTop, ownMoves } from "./pageTop";

/** Where the list's first row is: in sight or still to come, or above what the reader sees. */
export type ListStart = "ahead" | "passed";

/** What the page hears of the list: where it starts, or that the person goes for its start. */
export type PlaceNews = ListStart | "sought";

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
  /** Where the page started in the document: what is above it may change while the list is away. */
  readonly origin: number;
  /** Whether the list's edge was above the screen: what comes in before a row does not move it. */
  readonly isEdgePassed: boolean;
  /** What the list asked for then: the change that ends it is still to be held. */
  readonly hold: StartHold;
  readonly rows: ReadonlyArray<PlacedRow>;
  /** Those rows on the page, one for one. */
  readonly elements: ReadonlyArray<HTMLElement>;
}

/** Whether what comes in above the rows, in the list too, must not move them. */
const isKept = ({ isEdgePassed, hold }: Place) =>
  isEdgePassed || hold === "holds";

/** How many rows are remembered from the first one in sight: some may be gone, or moved. */
const remembered = 12;

/** Less than this (px) is rounding. */
const noise = 0.5;

/** Less than this (px) is how the browser adds up fractions. */
const unmoved = 0.05;

/** How long after the list comes back its place wins over other scrolls, in ms. */
const settleTime = 600;

const rowId = (row: HTMLElement) => row.dataset["placeRow"] ?? "";

const rowsOf = (list: HTMLElement) =>
  Arr.fromIterable(list.querySelectorAll<HTMLElement>("[data-place-row]"));

/**
 * The remembered rows that are still in the list. It goes through the whole list only when one
 * of them has gone or is drawn anew: every scroll asks, and the list may have thousands.
 */
const stillThere = (list: HTMLElement, { rows, elements }: Place) => {
  const known = Arr.map(rows, ({ id }) => id);

  return Arr.every(
    elements,
    (row, at) => list.contains(row) && rowId(row) === known[at],
  )
    ? elements
    : Arr.filter(rowsOf(list), (row) => known.includes(rowId(row)));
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
  /** How much of what has moved since `place` the page already made up for, when it came back. */
  madeUp: number;
  /**
   * What the last correction could not scroll: Safari scrolls by whole pixels. The next one adds
   * it, or many small ones would end up moving the list.
   */
  owed: number;
  /**
   * Where the page was when the list left it: the Router scrolls there again, and on a busy phone
   * after the page has settled. None once anybody has scrolled elsewhere.
   */
  restores: Option.Option<number>;
  jump: Option.Option<string>;
  reported: ListStart;
  /** The page is on its way to its top (`pageTop.ts`): no place is kept until it is there. */
  isClimbing: boolean;
}

interface PlaceKeeper {
  /** Where the list starts now; none while it is not on the page. */
  readonly start: () => Option.Option<ListStart>;
  readonly stop: () => void;
}

/** What may move the list, or the person along it. */
interface Watcher {
  readonly onChange: () => void;
  readonly onScroll: () => void;
  readonly onOwnMove: () => void;
  readonly onToTop: () => void;
}

/** Tells `watcher` of everything that happens to `page` until the function it gives is called. */
const watch = (page: HTMLElement, watcher: Watcher) => {
  const changes = new MutationObserver(watcher.onChange);
  // What only grows or shrinks (a notice, a picture) says so after the layout, before the paint.
  const sizes = new ResizeObserver(watcher.onChange);
  const listening = new AbortController();
  const { signal } = listening;

  changes.observe(page, {
    childList: true,
    subtree: true,
    attributeFilter: ["data-place-jump", "data-place-list"],
  });
  sizes.observe(page);
  window.addEventListener("scroll", watcher.onScroll, {
    passive: true,
    signal,
  });
  Arr.forEach(ownMoves, (move) =>
    window.addEventListener(move, watcher.onOwnMove, {
      passive: true,
      capture: true,
      signal,
    }),
  );
  hearToTop(watcher.onToTop, signal);

  return () => {
    changes.disconnect();
    sizes.disconnect();
    listening.abort();
  };
};

/** Follows `page` until stopped. `report` hears the news of the list, `seen` of its first look. */
const keepPlace = (
  page: HTMLElement,
  report: (news: PlaceNews) => void,
  seen: () => void,
): PlaceKeeper => {
  const state: Keeping = {
    place: Option.none(),
    list: "here",
    settlesAt: 0,
    madeUp: 0,
    owed: 0,
    restores: Option.none(),
    jump: Option.none(),
    reported: "ahead",
    isClimbing: false,
  };

  const listOf = () =>
    Option.fromNullishOr(page.querySelector<HTMLElement>("[data-place-list]"));

  const originOf = () => page.getBoundingClientRect().top + window.scrollY;

  const placed = (rows: ReadonlyArray<HTMLElement>) => {
    const origin = page.getBoundingClientRect().top;

    return Arr.map(rows, (row) => ({
      id: rowId(row),
      top: row.getBoundingClientRect().top - origin,
    }));
  };

  const isSameJump = (list: HTMLElement) =>
    Option.getOrUndefined(state.jump) === list.dataset["placeJump"];

  /** Only a scroll of the person's ends it: ours is told of later, from the same place. */
  const endDebt = () => {
    if (
      !Option.exists(state.place, ({ scroll }) => scroll === window.scrollY)
    ) {
      state.owed = 0;
    }
  };

  const look = (list: HTMLElement) => {
    const rows = rowsOf(list);
    const first = firstInSight(rows);
    const start = startOf(list);
    const hold = holdOf(list);
    const isFirstLook = Option.isNone(state.place);
    const elements = rows.slice(first, first + remembered);

    const isHoldNew = Option.exists(
      state.place,
      (place) => place.hold !== hold,
    );

    endDebt();
    state.jump = jumpOf(list);
    state.madeUp = 0;
    state.place = Option.some({
      scroll: window.scrollY,
      origin: originOf(),
      isEdgePassed: list.getBoundingClientRect().top < 0,
      hold,
      rows: placed(elements),
      elements,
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
  const shiftSince = (list: HTMLElement, place: Place) =>
    shiftOf(place.rows, placed(stillThere(list, place)));

  const goTo = (top: number) => {
    if (Math.abs(window.scrollY - top) > noise) {
      window.scrollTo({ top, behavior: "instant" });
    }
  };

  /** The scroll that leaves the list where it was. Someone at the top stays there, and sees it all. */
  const scrollFor = ({ scroll, origin }: Place) =>
    scroll + state.madeUp + (scroll > 0 ? originOf() - origin : 0);

  /** Puts the list where it was when it left the page. */
  const bringBack = (list: HTMLElement, place: Place) => {
    state.madeUp = isKept(place) ? shiftSince(list, place) : 0;
    goTo(scrollFor(place));
  };

  const isSettling = () => performance.now() < state.settlesAt;

  /** The person scrolls: from here on, the place is where they are. */
  const letGo = () => {
    state.restores = Option.none();

    if (isSettling() || state.isClimbing) {
      state.settlesAt = 0;
      state.isClimbing = false;
      Option.map(listOf(), look);
    }
  };

  /** On the way to the top: it is over there, with a list that starts at its start. */
  const climb = (list: HTMLElement) => {
    if (window.scrollY <= noise && holdOf(list) === "pushes") {
      state.isClimbing = false;
      look(list);
    }
  };

  /** The page goes to its top, wherever its list is: the place that was kept is no more. */
  const onToTop = () =>
    Option.map(listOf(), (list) => {
      state.settlesAt = 0;
      state.restores = Option.none();
      state.isClimbing = true;
      // The list goes back to its start: someone who stops on the way is past it again.
      state.reported = "ahead";
      report("sought");
      climb(list);
    });

  /** The list is on the page, and something on it may have changed since `place`. */
  const correct = (list: HTMLElement, place: Place) => {
    if (state.isClimbing) {
      climb(list);

      return;
    }

    if (state.list === "away") {
      state.list = "here";
      state.settlesAt = performance.now() + settleTime;
      state.restores = Option.some(place.scroll);
    }

    if (isSettling()) {
      bringBack(list, place);

      return;
    }

    if (!isSameJump(list)) {
      list.scrollIntoView({ block: "start", behavior: "instant" });
    } else if (isKept(place)) {
      const top =
        window.scrollY + shiftSince(list, place) - state.madeUp + state.owed;

      goTo(top);
      look(list);
      state.owed = remainderOf(top - window.scrollY);

      return;
    }

    look(list);
  };

  /**
   * The page has scrolled. What changed above meanwhile, and nobody has told of yet, is made up
   * for first: a look would take it for how things were.
   */
  const lookAfresh = (list: HTMLElement) =>
    state.place.pipe(
      Option.filter(
        (place) =>
          state.list === "here" &&
          Math.abs(shiftSince(list, place) - state.madeUp) > unmoved,
      ),
      Option.match({
        onNone: () => look(list),
        onSome: (place) => {
          endDebt();
          correct(list, place);
        },
      }),
    );

  /** Whether the page is where the Router puts it back, and nobody has scrolled since. */
  const isPutBack = () => {
    const isIt = Option.exists(
      state.restores,
      (scroll) => Math.abs(window.scrollY - scroll) <= noise,
    );

    const isOurs = Option.exists(
      state.place,
      (place) => Math.abs(window.scrollY - scrollFor(place)) < 1,
    );

    if (!isIt && !isOurs) {
      state.restores = Option.none();
    }

    return isIt;
  };

  const onChange = () =>
    Option.match(listOf(), {
      onNone: () => {
        state.list = "away";
        state.isClimbing = false;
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
    Option.map(listOf(), (list) => {
      if (state.isClimbing) {
        climb(list);

        return;
      }

      // The Router puts back the position it saved, from before what changed meanwhile.
      state.place.pipe(
        Option.filter(() => isSettling() || isPutBack()),
        Option.match({
          onNone: () => lookAfresh(list),
          onSome: (place) => bringBack(list, place),
        }),
      );
    });

  const stop = watch(page, { onChange, onScroll, onOwnMove: letGo, onToTop });

  onChange();

  return { start: () => Option.map(listOf(), startOf), stop };
};

/**
 * Mount it on the page (its `main`). It emits whenever the list's start is passed or seen again,
 * whenever the list holds its start or stops doing so, «sought» when the person asks for the top of
 * the page, and once where it is after the page has settled: a page that opens far down gets there
 * after its first paint.
 */
export const KeepPlace = Mount.makeStream(
  "KeepPlace",
  {},
  (page: HTMLElement) =>
    Stream.callback<PlaceNews>(
      Effect.fnUntraced(function* (queue) {
        const seen = yield* Deferred.make<void>();

        const keeper = yield* Effect.acquireRelease(
          Effect.sync(() =>
            keepPlace(
              page,
              (news) => Queue.offerUnsafe(queue, news),
              () => Deferred.doneUnsafe(seen, Effect.void),
            ),
          ),
          ({ stop }) => Effect.sync(stop),
        );

        yield* Effect.acquireRelease(
          Effect.sync(() => keepStill(page, "above the page")),
          (stop) => Effect.sync(stop),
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
