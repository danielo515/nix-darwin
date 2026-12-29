// Template (apps/web/src/kit/comesUnnoticed.ts, with `keepStill.ts`): references/lists.md. For what appears
// above a page that someone may be reading further down (the notice of a new version, a banner).
import { Effect } from "effect";
import { Mount } from "effect/ui";
import { isKeepingStill } from "./keepStill";

/** The room an element takes in its column, with the gap after it. */
const roomOf = (element: HTMLElement) => {
  const gap =
    element.parentElement === null
      ? 0
      : Number.parseFloat(getComputedStyle(element.parentElement).rowGap);

  return element.offsetHeight + (Number.isNaN(gap) ? 0 : gap);
};

/**
 * Until the next change is painted, the browser does not keep the reader's place. Some do, but not
 * on a page that keeps its own (`keepPlace.ts`), which does not look above itself: here it is
 * done once everywhere. It goes before measuring anything, which is when a browser does its part.
 */
const withoutTheirs = () => {
  const { style } = document.documentElement;

  style.setProperty("overflow-anchor", "none");
  requestAnimationFrame(() =>
    requestAnimationFrame(() => style.removeProperty("overflow-anchor")),
  );
};

/**
 * What comes and goes above the part of the page the person is reading does not move it. While they
 * use something there, the page itself keeps it in its place (`keepStill.ts`), wherever it is.
 */
export const ComesUnnoticed = Mount.make(
  "ComesUnnoticed",
  {},
  (element: HTMLElement) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        /** At its top nobody is reading further down: there it is only seen to come and go. */
        const isScrolled = () => globalThis.scrollY > 0;

        if (!isKeepingStill()) {
          withoutTheirs();

          if (isScrolled()) {
            globalThis.scrollBy({ top: roomOf(element), behavior: "instant" });
          }
        }

        return isScrolled;
      }),
      (isScrolled) =>
        Effect.sync(() => {
          if (!element.isConnected || !isScrolled() || isKeepingStill()) {
            return;
          }

          // Where to, not how far: at the end of a page that gets shorter, the browser goes back
          // by itself.
          const top = globalThis.scrollY - roomOf(element);

          // It is still here: the page moves once it is gone, before anything is painted.
          queueMicrotask(() => {
            if (!element.isConnected) {
              withoutTheirs();
              globalThis.scrollTo({ top, behavior: "instant" });
            }
          });
        }),
    ).pipe(Effect.andThen(Effect.never)),
);
