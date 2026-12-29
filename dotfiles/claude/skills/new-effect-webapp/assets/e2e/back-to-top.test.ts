// Template (e2e/back-to-top.test.ts): the button that goes back to the top, on any page of the app,
// made long here. Two of its cases are hard to meet by hand: a page that opens with its styles on
// their way, and a busy one that hears of its top late.
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

/** Any page inside the app's shell. */
const path = "__PATH_OF_A_PAGE__";

const button = (page: Page) =>
  page.getByRole("button", { name: "__BACK_TO_TOP__" });

const depth = (page: Page) => page.evaluate(() => window.scrollY);

/** Makes the shell five screens high, whatever is on the page. */
const makeLong = async (page: Page) => {
  await expect(page.locator(".to-top")).toBeAttached();
  await page.locator(".to-top").evaluate((marks) => {
    marks.parentElement?.style.setProperty("min-height", "500vh");
  });
};

/** Scrolls to this many screens from the top. */
const goDown = (page: Page, screens: number) =>
  page.evaluate(
    (count) => window.scrollTo(0, window.innerHeight * count),
    screens,
  );

test("the button comes two screens down, goes in the first one, and one tap goes to the top @B-back-to-top", async ({
  page,
}) => {
  await page.goto(path);
  await makeLong(page);
  await goDown(page, 1.8);
  await page.waitForTimeout(300);
  await expect(button(page)).toBeHidden();
  await goDown(page, 2.2);
  await expect(button(page)).toBeVisible();
  // Around one line it neither comes nor goes.
  await goDown(page, 1.2);
  await page.waitForTimeout(300);
  await expect(button(page)).toBeVisible();

  const box = await button(page).boundingBox();

  expect(box?.width).toBeGreaterThanOrEqual(44);
  expect(box?.height).toBeGreaterThanOrEqual(44);
  await goDown(page, 0.8);
  await expect(button(page)).toBeHidden();

  await goDown(page, 3);
  await button(page).click();
  await expect.poll(() => depth(page)).toBe(0);
  await expect(button(page)).toBeHidden();
  await expect(page.locator("main h1")).toBeFocused();
});

/**
 * Opens the page so that some of its styles start to load in the very frame that was going to draw
 * the button's marks for the first time, as a page that brings its own may do. Until they are
 * there, WebKit draws nothing new: it says that a mark is out of sight, with no size and no screen.
 * They arrive when the function it gives is called. With `isFarDown`, the page is put three screens
 * down right after that frame, as the Router does with one that is opened again.
 */
const openWithLateStyles = async (page: Page, isFarDown = false) => {
  let arrive = () => {};
  const arrived = new Promise<void>((resolve) => {
    arrive = resolve;
  });

  await page.route("**/late.css", async (route) => {
    await arrived;
    await route.fulfill({ contentType: "text/css", body: "" });
  });
  await page.addInitScript((far) => {
    const { observe } = IntersectionObserver.prototype;

    const comeLate = () => {
      const marks = document.querySelector(".to-top");
      const place = document.createComment("");
      const styles = document.createElement("link");

      // Out and in again: if something has already asked where they are, they are drawn anew.
      marks?.replaceWith(place);
      place.replaceWith(...(marks === null ? [] : [marks]));
      styles.rel = "stylesheet";
      styles.href = "/late.css";
      document.head.append(styles);

      if (far) {
        requestAnimationFrame(() => {
          document
            .querySelector(".to-top")
            ?.parentElement?.style.setProperty("min-height", "500vh");
          window.scrollTo(0, window.innerHeight * 3);
        });
      }
    };

    IntersectionObserver.prototype.observe = function (target) {
      if (target.matches(".to-top__mark")) {
        IntersectionObserver.prototype.observe = observe;
        requestAnimationFrame(comeLate);
      }

      observe.call(this, target);
    };

    // Shown for a moment is shown, whenever the test looks.
    new MutationObserver(() => {
      if (document.querySelector(".to-top__button--shown") !== null) {
        document.documentElement.dataset["wasShown"] = "true";
      }
    }).observe(document, { subtree: true, attributeFilter: ["class"] });
  }, isFarDown);

  const asked = page.waitForRequest("**/late.css");

  await page.goto(path, { waitUntil: "commit" });
  await asked;
  await expect(page.locator(".to-top")).toBeAttached();
  // Some frames, for the browser to say where things are.
  await page.waitForTimeout(300);

  return () => arrive();
};

const wasShown = (page: Page) => page.locator("html[data-was-shown]");

test("the button does not come up for a moment on a page that opens at its top with its styles on their way @B-back-to-top", async ({
  page,
}) => {
  const arrive = await openWithLateStyles(page);

  arrive();
  await page.waitForTimeout(500);
  await expect(wasShown(page)).toHaveCount(0);
  await makeLong(page);
  await goDown(page, 2.2);
  await expect(button(page)).toBeVisible();
  await expect(wasShown(page)).toHaveCount(1);
});

test("the button is there on a page that is far down before its styles arrive @B-back-to-top", async ({
  page,
}) => {
  const arrive = await openWithLateStyles(page, true);

  arrive();
  await expect.poll(() => depth(page)).toBeGreaterThan(1_500);
  await expect(button(page)).toBeVisible();
});

/**
 * Opens the page and takes it through some places, in screens down it, before anything is told of
 * its top, as on a busy page. All of it is told then at once: by the observer that was made `first`
 * or `last`, as between two of them there is no order, and by each one mark after mark, which is
 * how Chromium puts together what is of several moments.
 */
const openToldLate = async (
  page: Page,
  turn: "first" | "last",
  places: ReadonlyArray<number>,
) => {
  await page.addInitScript((begins) => {
    const Observer = window.IntersectionObserver;
    const held = new Map<
      IntersectionObserver,
      {
        readonly callback: IntersectionObserverCallback;
        readonly reports: Array<IntersectionObserverEntry>;
      }
    >();
    let isHeld = true;

    window.IntersectionObserver = class extends Observer {
      constructor(
        callback: IntersectionObserverCallback,
        options?: IntersectionObserverInit,
      ) {
        super((reports, observer) => {
          if (!isHeld) {
            callback(reports, observer);

            return;
          }

          const before = held.get(observer)?.reports ?? [];

          held.set(observer, { callback, reports: [...before, ...reports] });
        }, options);
      }
    };
    window.addEventListener("e2e-tell", () => {
      isHeld = false;

      const all = [...held];

      for (const [observer, { callback, reports }] of begins === "first"
        ? all
        : all.reverse()) {
        const marks = [...new Set(reports.map(({ target }) => target))];

        callback(
          marks.flatMap((mark) =>
            reports.filter(({ target }) => target === mark),
          ),
          observer,
        );
      }
    });
  }, turn);
  await page.goto(path);
  await makeLong(page);
  // Some frames in each place, for the browser to say where things are.
  await page.waitForTimeout(300);

  for (const place of places) {
    await goDown(page, place);
    await page.waitForTimeout(300);
  }

  await page.evaluate(() => window.dispatchEvent(new Event("e2e-tell")));
};

for (const turn of ["first", "last"] as const) {
  test(`the button is there on a busy page that is far down when it hears of its top, whoever tells it ${turn} @B-back-to-top`, async ({
    page,
  }) => {
    await openToldLate(page, turn, [3]);
    await expect(button(page)).toBeVisible();
    await goDown(page, 0);
    await expect(button(page)).toBeHidden();
  });

  test(`the button is not there on a busy page that is back at its top when it hears of it, whoever tells it ${turn} @B-back-to-top`, async ({
    page,
  }) => {
    await openToldLate(page, turn, [3, 0]);
    // Time for it to come up, if it were to.
    await page.waitForTimeout(500);
    await expect(button(page)).toBeHidden();
    await goDown(page, 3);
    await expect(button(page)).toBeVisible();
  });
}
