// Template (apps/web/src/kit/pageTop.ts): references/lists.md.
/**
 * Taking the page to its top: what the button (`BackToTop.ts`) and the tab of the page on
 * screen do. A short way is scrolled; a long one, or with reduced motion, is done at once.
 */
import { Array as Arr, Effect } from "effect";
import { Command } from "effect/ui";

/** Told to the page before it goes: a list that keeps its place (`keepPlace.ts`) lets go of it. */
const leaving = "page-to-top";

/** Up to this many screens, the page scrolls there: any further, it would only be a blur. */
const shortWay = 4;

/** By now a short way is over, in ms, unless something on the page cut it short. */
const wayTime = 1_200;

/** What a person does to scroll by themselves: from then on, the page goes where they say. */
export const ownMoves = [
  "touchstart",
  "wheel",
  "pointerdown",
  "keydown",
] as const;

/** Calls `hear` each time the page is about to go to its top, until the signal aborts. */
export const hearToTop = (hear: () => void, signal: AbortSignal) =>
  window.addEventListener(leaving, hear, { signal });

const isAtOnce = () =>
  window.scrollY > window.innerHeight * shortWay ||
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const jump = Effect.sync(() =>
  window.scrollTo({ top: 0, behavior: "instant" }),
);

/** Until the person moves the page themselves. */
const ownMove = Effect.callback<void>((resume, signal) =>
  Arr.forEach(ownMoves, (move) =>
    window.addEventListener(move, () => resume(Effect.void), {
      capture: true,
      passive: true,
      signal,
    }),
  ),
);

/** Whatever comes into the page on the way, and however long the page is, it ends at its top. */
export const GoToTop = Command.make("GoToTop", {}, () =>
  Effect.gen(function* () {
    const atOnce = isAtOnce();

    window.dispatchEvent(new Event(leaving));

    if (atOnce) {
      return yield* jump;
    }

    window.scrollTo({ top: 0, behavior: "smooth" });

    yield* ownMove.pipe(
      Effect.timeoutOrElse({ duration: wayTime, orElse: () => jump }),
    );
  }),
);

/**
 * The focus goes to the page's title, where a screen reader goes on reading: the button that was
 * pressed goes away.
 */
export const FocusTop = Command.make("FocusTop", {}, () =>
  Effect.sync(() => {
    const title =
      document.querySelector<HTMLElement>("main h1") ??
      document.querySelector("main");

    if (title !== null) {
      title.setAttribute("tabindex", "-1");
      title.focus({ preventScroll: true });
    }
  }),
);
