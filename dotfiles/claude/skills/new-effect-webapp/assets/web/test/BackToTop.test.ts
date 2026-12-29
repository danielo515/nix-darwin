// Template (apps/web/test/BackToTop.test.ts).
import { describe, it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { BackToTop, FollowDepth } from "../src/kit/BackToTop";
import { FocusTop, GoToTop } from "../src/kit/pageTop";

const button = HtmlLocator.role("button", { name: "__BACK_TO_TOP__" });

const shown = "to-top__button to-top__button--shown";

describe("back to the top", () => {
  it.effect(
    "shows two screens down, stays in between and goes in the first screen",
    () =>
      Effect.gen(function* () {
        const s = yield* HtmlScene.make(BackToTop, {});

        s.mounted(FollowDepth, "near")
          .expect(button)
          .toHaveAttribute("class", "to-top__button")
          .mounted(FollowDepth, "deep")
          .expect(button)
          .toHaveAttribute("class", shown)
          .mounted(FollowDepth, "near")
          .expect(button)
          .toHaveAttribute("class", "to-top__button");
      }),
  );

  it.effect("takes the page to its top, and the focus with it", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(BackToTop, {});

      s.mounted(FollowDepth, "deep")
        .click(button)
        .expectExact(FocusTop, GoToTop)
        .resolve(FocusTop, undefined)
        .resolve(GoToTop, undefined);
    }),
  );
});
