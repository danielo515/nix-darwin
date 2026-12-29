// Template (apps/web/src/kit/BackToTop.ts, with `backToTop.css` and `pageTop.ts`): references/lists.md.
import "./backToTop.css";
import {
  Array as Arr,
  Effect,
  Option,
  Order,
  Queue,
  Schema,
  Stream,
} from "effect";
import { Command, Mount, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { FocusTop, GoToTop } from "./pageTop";

export const BackToTopMessage = UiSchema.TaggedEnum({
  /** The page's first two screens are above. */
  WentDeep: {},
  /** The first one is in sight again. */
  CameNear: {},
  Pressed: {},
});

/** In the page's first screen, or more than two screens down it. */
export type Depth = "near" | "deep";

/** The marks at the page's start: one screen high, and two. */
const oneScreen = "to-top__mark";

const twoScreens = "to-top__mark--two";

/**
 * What a report on a mark says, by what it carries: a look at the page now would be of another
 * moment. Out of sight is not enough to be deep: while a page's styles are on their way, Safari
 * says so of a mark it has not drawn, which has no size. In between, it stays as it was.
 */
const depthOf = ({
  target,
  isIntersecting,
  boundingClientRect: { height, bottom },
  rootBounds,
}: IntersectionObserverEntry): Option.Option<Depth> => {
  if (height === 0) {
    return Option.none();
  }

  if (!target.classList.contains(twoScreens)) {
    return isIntersecting ? Option.some("near") : Option.none();
  }

  return !isIntersecting && bottom <= (rootBounds?.top ?? 0)
    ? Option.some("deep")
    : Option.none();
};

/**
 * What reports told together say, the oldest first. A busy page tells of several moments at once,
 * and Chromium puts them together by mark: an old «deep» would come after a newer «near».
 */
const depthsOf = (reports: ReadonlyArray<IntersectionObserverEntry>) =>
  Arr.getSomes(
    Arr.map(
      Arr.sortWith(reports, ({ time }) => time, Order.Number),
      depthOf,
    ),
  );

/**
 * How deep the person is, by the marks in the element it is mounted on. One observer for both, as
 * between two there is no order at all. It only tells of changes, so it is asked again when a mark
 * is drawn, or gets another size.
 */
export const FollowDepth = Mount.makeStream(
  "FollowDepth",
  {},
  (element: HTMLElement) =>
    Stream.callback<Depth>((queue) =>
      Effect.acquireRelease(
        Effect.sync(() => {
          const marks = Arr.fromIterable(
            element.querySelectorAll(`.${oneScreen}`),
          );

          const sight = new IntersectionObserver((reports) =>
            Arr.forEach(depthsOf(reports), (depth) =>
              Queue.offerUnsafe(queue, depth),
            ),
          );

          const sizes = new ResizeObserver(() =>
            Arr.forEach(marks, (mark) => {
              sight.unobserve(mark);
              sight.observe(mark);
            }),
          );

          Arr.forEach(marks, (mark) => sizes.observe(mark));

          return () => {
            sizes.disconnect();
            sight.disconnect();
          };
        }),
        (stop) => Effect.sync(stop),
      ),
    ).pipe(Stream.changes),
);

const depthMessages = {
  near: BackToTopMessage.CameNear(),
  deep: BackToTopMessage.WentDeep(),
} as const;

/**
 * Back to the top: a round button that comes up once the person is two screens down the page, and
 * goes when they are back in the first one, so it never comes and goes around one point.
 * The app's shell draws it once, for every page. Where the person is, the browser says as they cross a
 * line: nothing runs while they scroll.
 */
export const BackToTop = Html.component({
  name: "BackToTop",
  model: Schema.Literals(["near", "deep"]),
  message: BackToTopMessage,
}).make({
  init: () => "near",
  update: {
    WentDeep: () => "deep",
    CameNear: () => "near",
    Pressed: ($) =>
      $.run(FocusTop.make().pipe(Command.asNoop)).run(
        GoToTop.make().pipe(Command.asNoop),
      ),
  },
  view: (h, depth) =>
    h.div
      .class("to-top")
      .onMount(FollowDepth().pipe(Mount.map((now) => depthMessages[now])))
      .children(
        h.span.class(oneScreen).attr("aria-hidden", "true"),
        h.span.class(oneScreen, twoScreens).attr("aria-hidden", "true"),
        h.button
          .class("to-top__button", depth === "deep" && "to-top__button--shown")
          .attr("type", "button")
          .attr("aria-label", "__BACK_TO_TOP__")
          .on("click", BackToTopMessage.Pressed())
          .children(
            h.svg
              .attrs({
                viewBox: "0 0 24 24",
                width: "24",
                height: "24",
                fill: "none",
                stroke: "currentColor",
                "stroke-width": "2",
                "stroke-linecap": "round",
                "stroke-linejoin": "round",
                "aria-hidden": "true",
              })
              .children(h.path.attr("d", "M12 19.5v-15M5.5 11 12 4.5l6.5 6.5")),
          ),
      ),
});
