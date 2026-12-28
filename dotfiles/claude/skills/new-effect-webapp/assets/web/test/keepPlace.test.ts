// Template (apps/web/test/keepPlace.test.ts).
import { describe, expect, it } from "@effect/vitest";
import { shiftOf } from "../src/kit/keepPlace";

const before = [
  { id: "a", top: 100 },
  { id: "b", top: 160 },
  { id: "c", top: 220 },
];

describe("how far the list has moved under the reader", () => {
  it("is what the rows in sight have moved", () => {
    expect(
      shiftOf(before, [
        { id: "new", top: 100 },
        { id: "a", top: 160 },
        { id: "b", top: 220 },
        { id: "c", top: 280 },
      ]),
    ).toBe(60);
  });

  it("leaves out a row that went somewhere else by itself", () => {
    expect(
      shiftOf(before, [
        { id: "b", top: 100 },
        { id: "c", top: 160 },
        { id: "a", top: 900 },
      ]),
    ).toBe(-60);
  });

  it("follows the rows that are left when the first one is gone", () => {
    expect(
      shiftOf(before, [
        { id: "b", top: 100 },
        { id: "c", top: 160 },
      ]),
    ).toBe(-60);
  });

  it("is nothing when none of them is left", () => {
    expect(shiftOf(before, [{ id: "z", top: 40 }])).toBe(0);
  });
});
