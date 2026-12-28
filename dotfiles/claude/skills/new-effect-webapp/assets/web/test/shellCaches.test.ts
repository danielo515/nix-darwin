// Template (apps/web/test/shellCaches.test.ts).
import { describe, expect, it } from "@effect/vitest";
import {
  cachesToDrop,
  entryLock,
  isPageOf,
  openEntries,
} from "../src/updates/shellCaches";

const lock = (name: string): LockInfo => ({ name, mode: "shared" });

describe("cachesToDrop", () => {
  const names = [
    "__PROJECT__-shell-a",
    "__PROJECT__-pictures",
    "__PROJECT__-shell-b",
    "__PROJECT__-shell-c",
  ];

  it("keeps the deploy before the worker's, and nothing that is not its own", () => {
    expect(cachesToDrop(names, "__PROJECT__-shell-c", [])).toStrictEqual([
      "__PROJECT__-shell-a",
    ]);
  });

  it("keeps the files of a page left open across two deploys", () => {
    expect(
      cachesToDrop(names, "__PROJECT__-shell-c", ["__PROJECT__-shell-a"]),
    ).toStrictEqual([]);
  });
});

describe("openEntries", () => {
  it("reads each open page's entry script from the locks, once", () => {
    expect(
      openEntries([
        lock(entryLock("/assets/index-a.js")),
        lock("__PROJECT__-other:someone"),
        lock(entryLock("/assets/index-a.js")),
        {},
      ]),
    ).toStrictEqual(["/assets/index-a.js"]);
  });
});

describe("isPageOf", () => {
  const html = `<head><script type="module" crossorigin src="/assets/index-b.js"></script></head>`;

  it("knows this deploy's page from the previous one's", () => {
    expect(isPageOf(html, ["/", "/assets/index-b.js"])).toBe(true);
    expect(isPageOf(html, ["/", "/assets/index-c.js"])).toBe(false);
    expect(isPageOf("<p>Maintenance</p>", ["/"])).toBe(false);
  });
});
