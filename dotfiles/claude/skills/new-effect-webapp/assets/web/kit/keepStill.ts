// Template (apps/web/src/kit/keepStill.ts): references/lists.md. On every page's `main` but those with
// `KeepPlace`, which does its part of this. It needs
// `:root[data-keeps-still] { overflow-anchor: none; }` (`backToTop.css`), and the `main` filling a flex
// column at least as high as the screen: that is where its room comes from.
/**
 * What comes and goes above what the person is using does not move it: the page scrolls by as much,
 * in the same turn, so that a finger already on a button lifts from that same button. No browser
 * does it at the top of a page, nor before a tap that lands in between. Nothing is held back: what
 * came in is there, above. With nobody using the page, it comes in as always.
 */
import { Effect, Number as Num, Option } from "effect";
import { Mount } from "effect/ui";

/** On the document while something is used: the browser keeping the place too would move it twice. */
const keepingAttribute = "data-keeps-still";

/** Whether something is being used, and kept in its place here: nobody else has to move the page. */
export const isKeepingStill = () =>
  document.documentElement.hasAttribute(keepingAttribute);

/**
 * What must not move what is used: everything above it, or only what is above the page, for one
 * that keeps the place of its own content (`keepPlace.ts`). Two would move it twice.
 */
export type KeptFrom = "everything" | "above the page";

/** Of a scroll that fell short: less than a pixel is rounding, more is the page's end. */
export const remainderOf = (left: number) => (Math.abs(left) < 1 ? left : 0);

/** What is used as one thing: a form whole, for its own messages may move its parts. */
const usable = "form, a, button, input, textarea";

/** How long after the last touch (ms) something is still being used, without the focus. */
const usedFor = 1_000;

/** Less than this (px) is rounding. */
const noise = 1;

interface Using {
  readonly element: Element;
  /** Where it was in the frame, whatever the scroll. */
  readonly top: number;
  /** Below the screen: the person has gone up from it, and is looking at something else. */
  readonly isBelow: boolean;
}

/** What the page knows of its use. */
interface Keeping {
  using: Option.Option<Using>;
  /** The page's scroll the last time anybody looked. */
  scroll: number;
  /** What the last scroll of ours could not do, for the next: Safari scrolls by whole pixels. */
  owed: number;
  /** Room lent before the page, where there is nothing to scroll back. */
  before: number;
  /** A finger is down: whatever it is on is being used until it lifts. */
  isHeld: boolean;
  /** The timer that ends the use; 0 for none. */
  resting: number;
}

const usableOf = (element: Element) =>
  Option.fromNullishOr(element.closest("form") ?? element.closest(usable));

const focused = () =>
  Option.fromNullishOr(document.activeElement).pipe(Option.flatMap(usableOf));

const under = ({ clientX, clientY }: PointerEvent) =>
  Option.fromNullishOr(document.elementFromPoint(clientX, clientY)).pipe(
    Option.flatMap(usableOf),
  );

/** What happens to a page, and to what the person uses on it. */
interface Watcher {
  readonly onChange: () => void;
  readonly onScroll: () => void;
  readonly onPress: (event: PointerEvent) => void;
  readonly onLift: () => void;
  /** The browser takes the finger over to scroll: it is on nothing any more. */
  readonly onPan: () => void;
  readonly onFocus: () => void;
  readonly onLeave: () => void;
}

/** What the page is in, with what comes and goes above it: the bar, the notice of a new version. */
const frameOf = (page: HTMLElement) => page.parentElement ?? page;

/**
 * Tells `watcher` of everything that happens to `page` and around it until the function it gives
 * is called.
 */
const watch = (page: HTMLElement, watcher: Watcher) => {
  const frame = frameOf(page);
  const changes = new MutationObserver(watcher.onChange);
  // What only grows or shrinks (a picture, a font) says so after the layout, before the paint.
  const sizes = new ResizeObserver(watcher.onChange);
  const listening = new AbortController();
  const options = { passive: true, signal: listening.signal } as const;

  changes.observe(frame, {
    childList: true,
    subtree: true,
    characterData: true,
    attributeFilter: ["hidden"],
  });
  // The frame grows with what is above, unless the page gives it the room it had to spare.
  sizes.observe(frame);
  sizes.observe(page);
  page.addEventListener("pointerdown", watcher.onPress, options);
  page.addEventListener("focusin", watcher.onFocus, options);
  page.addEventListener("focusout", watcher.onLeave, options);
  // The finger may lift outside the page.
  window.addEventListener("pointerup", watcher.onLift, options);
  window.addEventListener("pointercancel", watcher.onPan, options);
  window.addEventListener("scroll", watcher.onScroll, options);

  return () => {
    changes.disconnect();
    sizes.disconnect();
    listening.abort();
  };
};

/** Follows `page` until the function it gives is called. */
export const keepStill = (page: HTMLElement, from: KeptFrom) => {
  const frame = frameOf(page);

  const state: Keeping = {
    using: Option.none(),
    scroll: window.scrollY,
    owed: 0,
    before: 0,
    isHeld: false,
    resting: 0,
  };

  const topOf = (element: Element) =>
    (from === "everything" ? element : page).getBoundingClientRect().top -
    frame.getBoundingClientRect().top;

  const lendBefore = (room: number) => {
    state.before = room;
    // Outside the page: for one that keeps its own place, nothing in it has moved.
    page.style.marginTop = room === 0 ? "" : `${room}px`;
  };

  /** Makes the page `room` longer than it is, whether or not it fills the screen. */
  const lendAfter = (room: number) => {
    page.style.minHeight = `${page.getBoundingClientRect().height + room}px`;
  };

  /** Scrolls by `distance`, and says how much of it the page had no room for. */
  const scrollBy = (distance: number) => {
    const from = window.scrollY;

    window.scrollBy({ top: distance, behavior: "instant" });

    const left = distance - (window.scrollY - from);

    state.owed = remainderOf(left);

    return left - state.owed;
  };

  const rest = () => {
    clearTimeout(state.resting);
    state.using = Option.none();

    // Any scroll of ours would stop the person's own, so only if something was lent.
    if (state.before > 0 || page.style.minHeight !== "") {
      // From where it was: a page that gets shorter may scroll by itself.
      const top = Math.max(window.scrollY - state.before, 0);

      lendBefore(0);
      page.style.minHeight = "";
      window.scrollTo({ top, behavior: "instant" });
    }

    document.documentElement.removeAttribute(keepingAttribute);
  };

  const look = (element: Element, top = topOf(element)) => {
    const isBelow = element.getBoundingClientRect().top >= window.innerHeight;

    // Only a scroll of the person's ends the debt.
    if (state.scroll !== window.scrollY) {
      state.owed = 0;
    }

    state.using = Option.some({ element, top, isBelow });
    state.scroll = window.scrollY;
    document.documentElement.toggleAttribute(keepingAttribute, !isBelow);
  };

  /**
   * How far the browser has scrolled back by itself: a page that gets shorter does, for someone
   * at its end.
   */
  const scrolledBack = () => {
    const { scrollHeight, clientHeight } = document.documentElement;
    const isAtEnd = window.scrollY >= scrollHeight - clientHeight - noise;

    return isAtEnd ? Math.max(state.scroll - window.scrollY, 0) : 0;
  };

  const follow = ({ element, top, isBelow }: Using) => {
    if (!element.isConnected) {
      rest();

      return;
    }

    if (isBelow) {
      look(element);

      return;
    }

    const moved = topOf(element) - top;

    // With what is owed: many of less than a pixel are more than one.
    if (Math.abs(moved + state.owed) < noise) {
      return;
    }

    // What was lent is given back first.
    const returned = Num.clamp(moved, { minimum: 0, maximum: state.before });

    lendBefore(state.before - returned);

    const left = scrollBy(moved - returned + scrolledBack() + state.owed);

    if (left > 0) {
      lendAfter(left);
      scrollBy(left);
    } else if (left < 0) {
      lendBefore(state.before - left);
    }

    state.scroll = window.scrollY;
    look(element);
  };

  const onChange = () => {
    Option.map(state.using, follow);
  };

  const use = (element: Element) => {
    clearTimeout(state.resting);
    // First: a look would take a change nobody has told of yet for how things were.
    onChange();

    if (!Option.exists(state.using, (using) => using.element === element)) {
      look(element);
    }
  };

  const inPage = Option.filter((element: Element) => page.contains(element));

  /** Only what has the focus is used, if anything. */
  const settle = () =>
    focused().pipe(inPage, Option.match({ onNone: rest, onSome: use }));

  const onLeave = () => {
    clearTimeout(state.resting);

    if (state.isHeld) {
      return;
    }

    state.resting = window.setTimeout(settle, usedFor);
  };

  const stop = watch(page, {
    onChange,
    onScroll: () => {
      // First: the browser may have scrolled for a change nobody has told of yet.
      onChange();
      Option.map(state.using, ({ element, top }) => look(element, top));
    },
    onPress: (event) => {
      state.isHeld = true;
      under(event).pipe(inPage, Option.map(use));
    },
    onLift: () => {
      state.isHeld = false;
      onLeave();
    },
    onPan: () => {
      state.isHeld = false;
      settle();
    },
    onFocus: () => {
      focused().pipe(inPage, Option.map(use));
    },
    onLeave,
  });

  return () => {
    stop();
    rest();
  };
};

/** Mount it on a page's `main`, unless it has `KeepPlace`, which does its part of this. */
export const KeepsStill = Mount.make("KeepsStill", {}, (page: HTMLElement) =>
  Effect.acquireRelease(
    Effect.sync(() => keepStill(page, "everything")),
    (stop) => Effect.sync(stop),
  ).pipe(Effect.andThen(Effect.never)),
);
