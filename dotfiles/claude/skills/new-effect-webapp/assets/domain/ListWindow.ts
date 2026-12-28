// Template (packages/domain/src/ListWindow.ts): references/lists.md, local-first.
/**
 * Which part of a long list a screen draws: the newest entries, and more as the person goes on.
 * The part is told by the entries at its ends, not by their positions, so what someone is reading
 * stays the same when others arrive, change or go. Only what is drawn is cut: totals and exports
 * count every entry.
 */
import { Array as Arr, Number as Num, Option, Predicate, Schema } from "effect";

/** A number of entries. */
export const EntryCount = Schema.Int.check(
  Schema.isGreaterThanOrEqualTo(0),
).pipe(Schema.brand("EntryCount"));

export type EntryCount = typeof EntryCount.Type;

/** How many entries come at a time: about four screens of a phone. */
export const listPage = EntryCount.make(50);

/**
 * An entry and where it stands: found again by its id, or by its place once it moved or went.
 * `at` is the text the list is sorted by, newest first (`2026-12-28 2026-12-28T10:00:00.000Z`).
 */
export const Place = Schema.Struct({ id: Schema.String, at: Schema.String });

export type Place = typeof Place.Type;

/** The whole list, in the order it is shown, as its places. */
type Places = ReadonlyArray<Place>;

/** The part of the list that is drawn: the screen's state. */
export const ListWindow = Schema.TaggedUnion({
  /** From the newest entry on: what arrives shows at the top. */
  Latest: { shown: EntryCount },
  /** Someone is reading further down: newer entries wait until they are back at the start. */
  Held: { from: Place, to: Place },
  /** From an entry the person jumped to; the newer ones come when asked for. */
  Jumped: { from: Place, to: Place },
});

export type ListWindow = typeof ListWindow.Type;

/** How a list opens. */
export const latestEntries: ListWindow = ListWindow.cases.Latest.make({
  shown: listPage,
});

/** What is drawn, from `start` up to but not including `end`, and how much is left out. */
export interface ListPart {
  readonly start: number;
  readonly end: number;
  readonly newer: EntryCount;
  readonly older: EntryCount;
}

const isAt = (place: Place) => (entry: Place) =>
  entry.id === place.id && entry.at === place.at;

/** The position of the first entry that is `matching`, or the end. */
const firstWhere = (places: Places, matching: (entry: Place) => boolean) =>
  Option.getOrElse(Arr.findFirstIndex(places, matching), () => places.length);

/**
 * Between the two places, both included. One that moved or went leaves its place to those around
 * it; the rows of an import may share `at`, and then all of them stay in.
 */
const between = (
  places: Places,
  { from, to }: { readonly from: Place; readonly to: Place },
) => ({
  start: Option.getOrElse(Arr.findFirstIndex(places, isAt(from)), () =>
    firstWhere(places, (entry) => entry.at <= from.at),
  ),
  end: Arr.findFirstIndex(places, isAt(to)).pipe(
    Option.map(Num.increment),
    Option.getOrElse(() => firstWhere(places, (entry) => entry.at < to.at)),
  ),
});

const rangeOf = (places: Places, window: ListWindow) => {
  // A short list is drawn whole, wherever the person is.
  if (places.length <= listPage) {
    return { start: 0, end: places.length };
  }

  const { start, end } = ListWindow.match(window, {
    Latest: ({ shown }) => ({ start: 0, end: Math.min(shown, places.length) }),
    Held: (ends) => between(places, ends),
    Jumped: (ends) => between(places, ends),
  });

  // Everything between the ends has gone: what is around their place takes over.
  return end > start
    ? { start, end }
    : {
        start: Num.clamp(start, {
          minimum: 0,
          maximum: places.length - listPage,
        }),
        end: Math.min(places.length, start + listPage),
      };
};

/** What `window` draws of the list. */
export const partOf = (places: Places, window: ListWindow): ListPart => {
  const { start, end } = rangeOf(places, window);

  return {
    start,
    end,
    newer: EntryCount.make(start),
    older: EntryCount.make(places.length - end),
  };
};

/** The places at the ends of a range that has at least one entry. */
const endsOf = (places: Places, start: number, end: number) =>
  Option.all({
    from: Arr.get(places, start),
    to: Arr.get(places, Math.min(end, places.length) - 1),
  });

/** `window` with the next entries, older than the ones it draws. */
export const withOlder = (places: Places, window: ListWindow): ListWindow => {
  const { start, end } = rangeOf(places, window);
  const further = endsOf(places, start, end + listPage);

  return ListWindow.match(window, {
    Latest: () =>
      ListWindow.cases.Latest.make({ shown: EntryCount.make(end + listPage) }),
    Held: (held) =>
      Option.match(further, {
        onNone: () => held,
        onSome: (ends) => ListWindow.cases.Held.make(ends),
      }),
    Jumped: (jumped) =>
      Option.match(further, {
        onNone: () => jumped,
        onSome: (ends) => ListWindow.cases.Jumped.make(ends),
      }),
  });
};

/** The id of the first entry after the ones `window` draws: where the focus goes with the button. */
export const firstAfter = (
  places: Places,
  window: ListWindow,
): Option.Option<string> =>
  Option.map(Arr.get(places, rangeOf(places, window).end), (place) => place.id);

/**
 * `window` with the entries just newer than the ones it draws. With the newest of all, the
 * person is simply reading further down.
 */
export const withNewer = (places: Places, window: ListWindow): ListWindow => {
  const { start, end } = rangeOf(places, window);
  const first = Math.max(0, start - listPage);

  return Option.match(endsOf(places, first, end), {
    onNone: () => window,
    onSome: (ends) =>
      first === 0
        ? ListWindow.cases.Held.make(ends)
        : ListWindow.cases.Jumped.make(ends),
  });
};

/** The person has scrolled past the start: what is drawn stays while others arrive. */
export const held = (places: Places, window: ListWindow): ListWindow => {
  const { start, end } = rangeOf(places, window);

  return Predicate.isTagged(window, "Latest") && places.length > listPage
    ? Option.match(endsOf(places, start, end), {
        onNone: () => window,
        onSome: (ends) => ListWindow.cases.Held.make(ends),
      })
    : window;
};

/**
 * The person is back at the start: the newest entries show again, what arrived meanwhile with
 * them. However much that was, no more than a page is added to what was drawn.
 */
export const released = (places: Places, window: ListWindow): ListWindow => {
  if (!Predicate.isTagged(window, "Held")) {
    return window;
  }

  const { start, end } = rangeOf(places, window);

  return ListWindow.cases.Latest.make({
    shown: EntryCount.make(
      Math.max(listPage, Math.min(end, end - start + listPage)),
    ),
  });
};

/** The list from the entry `id` on (the first of a month); the newest one is simply the start. */
export const jumpedTo = (places: Places, id: string): ListWindow => {
  const start = Option.getOrElse(
    Arr.findFirstIndex(places, (place) => place.id === id),
    () => 0,
  );

  return start === 0
    ? latestEntries
    : Option.match(endsOf(places, start, start + listPage), {
        onNone: () => latestEntries,
        onSome: (ends) => ListWindow.cases.Jumped.make(ends),
      });
};

/** Whether the list is long enough to offer a jump: scrolling to its end takes a while. */
export const isLongList = (places: Places): boolean =>
  places.length > listPage * 2;

/** What is drawn of a group (a month), and how many of its entries are left out at each end. */
export interface GroupPart<Row> {
  readonly rows: ReadonlyArray<Row>;
  readonly newer: EntryCount;
  readonly older: EntryCount;
}

/** The groups of the list (its months, in order) that `part` touches, cut where it ends. */
export const groupsIn = <
  Row,
  Group extends { readonly rows: ReadonlyArray<Row> },
>(
  groups: ReadonlyArray<Group>,
  { start, end }: ListPart,
): ReadonlyArray<Group & GroupPart<Row>> => {
  const [, parts] = Arr.mapAccum(groups, 0, (before, group) => {
    const all = { minimum: 0, maximum: group.rows.length };
    const first = Num.clamp(start - before, all);
    const last = Num.clamp(end - before, all);

    const part = {
      ...group,
      rows: group.rows.slice(first, last),
      newer: EntryCount.make(first),
      older: EntryCount.make(group.rows.length - last),
    };

    return [before + group.rows.length, part];
  });

  return Arr.filter(parts, (part) => part.rows.length > 0);
};
