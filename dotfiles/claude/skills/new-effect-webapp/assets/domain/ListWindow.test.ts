// Template (packages/domain/test/ListWindow.test.ts).
import { Array as Arr, Option, String as Str } from "effect";
import { describe, expect, it } from "vitest";
import {
  groupsIn,
  held,
  isLongList,
  jumpedTo,
  latestEntries,
  listPage,
  type ListWindow,
  partOf,
  type Place,
  released,
  withNewer,
  withOlder,
} from "../src/ListWindow";

/** 30 entries in each month of two years, newest first, all of a month at the same instant. */
const months = Arr.flatMap(["2026", "2025"], (year) =>
  Arr.map(Arr.reverse(Arr.range(1, 12)), (month) => {
    const name = `${year}-${Str.padStart(`${month}`, 2, "0")}`;

    return {
      name,
      rows: Arr.makeBy(30, (index): Place => ({
        id: `${name}-${index}`,
        at: `${name}-15`,
      })),
    };
  }),
);

const places = Arr.flatMap(months, ({ rows }) => rows);

const ids = (all: ReadonlyArray<Place>) => Arr.map(all, ({ id }) => id);

const drawn = (all: ReadonlyArray<Place>, window: ListWindow) => {
  const { start, end } = partOf(all, window);

  return ids(all.slice(start, end));
};

describe("a long list in parts", () => {
  it("starts with the newest page, and says what its last month leaves out", () => {
    const part = partOf(places, latestEntries);

    expect(drawn(places, latestEntries)).toEqual(ids(places.slice(0, 50)));
    expect([part.newer, part.older]).toEqual([0, 670]);
    expect(
      Arr.map(groupsIn(months, part), ({ name, rows, newer, older }) => [
        name,
        rows.length,
        newer,
        older,
      ]),
    ).toEqual([
      ["2026-12", 30, 0, 0],
      ["2026-11", 20, 0, 10],
    ]);
  });

  it("brings older ones until every entry is there, once", () => {
    const all = Arr.reduce(
      Arr.range(1, 20),
      latestEntries,
      (window: ListWindow) => withOlder(places, window),
    );

    expect(drawn(places, all)).toEqual(ids(places));
    expect(partOf(places, all).older).toBe(0);
  });

  it("draws a short or empty list whole, wherever the person is", () => {
    const short = places.slice(0, listPage);

    expect(drawn(short, latestEntries)).toEqual(ids(short));
    expect(held(short, latestEntries)).toEqual(latestEntries);
    expect(drawn(short, jumpedTo(short, "2026-11-3"))).toEqual(ids(short));
    expect(isLongList(short)).toBe(false);
    expect(drawn([], latestEntries)).toEqual([]);
  });

  it("keeps what is being read while others arrive, and shows them back at the start", () => {
    const reading = held(places, latestEntries);
    const arrived = [{ id: "new", at: "2026-12-28" }, ...places];

    expect(drawn(arrived, reading)).toEqual(ids(places.slice(0, 50)));
    expect(partOf(arrived, reading).newer).toBe(1);
    expect(drawn(arrived, released(arrived, reading))).toEqual([
      "new",
      ...ids(places.slice(0, 50)),
    ]);
  });

  it("does not draw a whole import when the person is back at the start", () => {
    const imported = Arr.makeBy(2000, (index) => ({
      id: `import-${index}`,
      at: "2026-12-20",
    }));

    const arrived = [...imported, ...places];
    const back = released(arrived, held(places, latestEntries));

    expect(drawn(arrived, back)).toHaveLength(listPage * 2);
  });

  it("keeps its place when the entries at its ends go or move", () => {
    const reading = held(places, withOlder(places, latestEntries));
    const without = Arr.filter(places, (_, at) => at !== 0 && at !== 99);

    expect(drawn(without, reading).slice(0, 98)).toEqual(
      ids(places.slice(1, 99)),
    );

    const last = Option.getOrThrow(Arr.get(places, 99));
    const moved = [...Arr.remove(places, 99), { ...last, at: "2025-01-02" }];

    // It does not follow the last one to the end of the list.
    expect(drawn(moved, reading).length).toBeLessThan(listPage * 3);
    expect(drawn(moved, reading).slice(0, 99)).toEqual(
      ids(places.slice(0, 99)),
    );
  });

  it("still draws something when everything that was drawn has gone", () => {
    const reading = jumpedTo(places, "2025-01-0");
    const left = Arr.filter(places, ({ at }) => at !== "2025-01-15");

    expect(drawn(left, reading)).toEqual(
      ids(left.slice(left.length - listPage)),
    );
  });

  it("jumps to an entry and goes on from there both ways", () => {
    const start = 17 * 30;
    const july = jumpedTo(places, "2025-07-0");
    const newer = withNewer(places, july);

    expect(drawn(places, july)).toEqual(ids(places.slice(start, start + 50)));
    expect(drawn(places, withOlder(places, july))).toEqual(
      ids(places.slice(start, start + 100)),
    );
    expect(drawn(places, newer)).toEqual(
      ids(places.slice(start - 50, start + 50)),
    );
    // Going back to the start on its own is only for who was reading from the start.
    expect(released(places, newer)).toEqual(newer);
  });

  it("is at the start again once every newer entry is there", () => {
    const all = withNewer(places, jumpedTo(places, "2026-11-0"));

    expect(partOf(places, all).newer).toBe(0);
    expect(released(places, all)).not.toEqual(all);
    expect(jumpedTo(places, "2026-12-0")).toEqual(latestEntries);
  });
});
