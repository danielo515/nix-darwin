// Template (apps/web/src/kit/BackToTop.ts, with `backToTop.css`): references/lists.md.
import "./backToTop.css";
import { Schema } from "effect";
import { Command, Component, Mount, UiSchema } from "effect/ui";
import { Html, HtmlMount } from "effect/ui/html";
import { FocusTop, GoToTop } from "./pageTop";

export const BackToTopMessage = UiSchema.TaggedEnum({
  /** The page's first two screens are above. */
  WentDeep: {},
  /** The first one is in sight again. */
  CameNear: {},
  Pressed: {},
});

/** Where a mark at the page's first screen is seen from: that screen, or up to one more below. */
export const firstScreen = HtmlMount.OnScreen({});

export const firstTwoScreens = HtmlMount.OnScreen({
  rootMargin: "100% 0px 0px 0px",
});

/** As high as the first screen: where it is in sight from says how deep the person is. */
const mark = <M>(h: Html.H<M>) =>
  h.span.class("to-top__mark").attr("aria-hidden", "true");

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
    h.div.class("to-top").children(
      mark(h).onMount(
        firstScreen.pipe(
          Mount.map((isInSight) =>
            isInSight ? BackToTopMessage.CameNear() : Component.noop,
          ),
        ),
      ),
      mark(h).onMount(
        firstTwoScreens.pipe(
          Mount.map((isInSight) =>
            isInSight ? Component.noop : BackToTopMessage.WentDeep(),
          ),
        ),
      ),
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
