// Template (apps/web/src/kit/comesUnnoticed.ts): references/lists.md. For what appears above a page
// that someone may be reading further down (the notice of a new version, a banner).
import { Effect } from "effect";
import { Mount } from "effect/ui";

/** The room an element takes in its column, with the gap after it. */
const roomOf = (element: HTMLElement) => {
  const gap =
    element.parentElement === null
      ? 0
      : Number.parseFloat(getComputedStyle(element.parentElement).rowGap);

  return element.offsetHeight + (Number.isNaN(gap) ? 0 : gap);
};

/**
 * Scrolls by `top` in place of the browser. Some browsers keep the reader's place by themselves,
 * but not on a page that keeps its own (`keepPlace.ts`), and that one does not look above
 * itself: with theirs off until the change is painted, it is done once everywhere.
 */
const moveWith = (top: number) => {
  const { style } = document.documentElement;

  style.setProperty("overflow-anchor", "none");
  globalThis.scrollBy({ top, behavior: "instant" });
  requestAnimationFrame(() =>
    requestAnimationFrame(() => style.removeProperty("overflow-anchor")),
  );
};

/**
 * What comes and goes above the part of the page the person is reading does not move it.
 */
export const ComesUnnoticed = Mount.make(
  "ComesUnnoticed",
  {},
  (element: HTMLElement) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const isPassed = () => element.getBoundingClientRect().bottom <= 0;

        if (isPassed()) {
          moveWith(roomOf(element));
        }

        return isPassed;
      }),
      (isPassed) =>
        Effect.sync(() => {
          if (!element.isConnected || !isPassed()) {
            return;
          }

          const room = roomOf(element);

          // It is still here: the page moves once it is gone, before anything is painted.
          queueMicrotask(() => {
            if (!element.isConnected) {
              moveWith(-room);
            }
          });
        }),
    ).pipe(Effect.andThen(Effect.never)),
);
