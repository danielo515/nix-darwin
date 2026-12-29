// Template (e2e/long-lists.test.ts): a list with thousands of rows is drawn in parts, keeps the
// reader's place, and one tap takes the page to its top. It goes by the attributes `keepPlace.ts`
// reads, so it only needs the app's own words and `openLongList`. Add the app's own cases: the
// jump, a row that arrives from another device, no connection, and what the totals count.
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

/** What the app says, in the UI's language. */
const words = {
  backToTop: "__BACK_TO_TOP__",
  showMore: "__SHOW_MORE__",
} as const;

/** As many as `listPage` (packages/domain/src/ListWindow.ts). */
const listPage = 50;

/** Brings thousands of rows in the way people do (an import), and opens their list. */
const openLongList = async (page: Page) => {
  await page.goto("__PATH_OF_A_LONG_LIST__");
  await expect(rows(page)).toHaveCount(listPage);
};

/** Opens a row's detail with its own `click()`: Playwright's may scroll first. */
const openRow = (page: Page, id: string) =>
  row(page, id)
    .locator("a, button")
    .first()
    .evaluate((link: HTMLElement) => link.click());

const rows = (page: Page) => page.locator("[data-place-row]");

const row = (page: Page, id: string) =>
  page.locator(`[data-place-row="${id}"]`);

const backToTop = (page: Page) =>
  page.getByRole("button", { name: words.backToTop });

const depth = (page: Page) => page.evaluate(() => window.scrollY);

const scrollDown = (page: Page) =>
  page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));

/** Goes down until that many rows are drawn. */
const drawRows = (page: Page, count: number) =>
  expect(async () => {
    await scrollDown(page);
    expect(await rows(page).count()).toBeGreaterThanOrEqual(count);
  }).toPass();

/** Brings a row to the middle of the screen, and says which one it is and how high. */
const readRow = async (page: Page, index: number) => {
  const read = await rows(page)
    .nth(index)
    .evaluate((element: HTMLElement) => {
      element.scrollIntoView({ block: "center" });

      return {
        id: element.dataset["placeRow"] ?? "",
        y: element.getBoundingClientRect().top,
      };
    });

  // The page hears of the scroll.
  await page.waitForTimeout(300);

  return read;
};

const expectStill = (page: Page, { id, y }: { id: string; y: number }) =>
  expect
    .poll(async () =>
      Math.abs(((await row(page, id).boundingBox())?.y ?? -9999) - y),
    )
    .toBeLessThan(1.5);

/** Puts something above the list that grows by a fraction of a pixel more than 10 px, ten times. */
const growAbove = (page: Page) =>
  page.locator("[data-place-list]").evaluate(async (list) => {
    const above = document.createElement("div");

    list.before(above);

    for (let step = 1; step <= 10; step += 1) {
      above.style.height = `${step * 10.4}px`;
      await new Promise((resolve) => setTimeout(resolve, 60));
    }
  });

test("a long list opens with its latest rows and brings more on scrolling @B-long-lists", async ({
  page,
}) => {
  await openLongList(page);
  await drawRows(page, listPage * 3);
});

test("the button brings more from the keyboard, and goes on from the first new row @B-long-lists", async ({
  page,
}) => {
  // As in a browser where nothing says that the end is near.
  await page.addInitScript(() => {
    window.IntersectionObserver = class extends IntersectionObserver {
      override observe() {}
    };
  });
  await openLongList(page);
  await scrollDown(page);
  await expect(rows(page)).toHaveCount(listPage);
  await page.getByRole("button", { name: words.showMore }).focus();
  await page.keyboard.press("Enter");
  await expect(rows(page)).toHaveCount(listPage * 2);
  await expect(rows(page).nth(listPage)).toBeFocused();
});

test("back from a row's detail the list is where it was, and what comes in above, late or little by little, does not move it @B-long-lists", async ({
  page,
}) => {
  await openLongList(page);
  await drawRows(page, listPage * 3);

  const read = await readRow(page, listPage * 2);

  await openRow(page, read.id);
  await expect(rows(page)).toHaveCount(0);
  await page.goBack();
  await expectStill(page, read);
  // Longer than the page takes to settle.
  await page.waitForTimeout(1_000);
  await growAbove(page);
  await page.waitForTimeout(300);
  await expectStill(page, read);
});

test("from far down, one tap shows the top of the page with the latest rows @B-long-lists", async ({
  page,
}) => {
  await openLongList(page);

  const latest = await rows(page).first().getAttribute("data-place-row");

  await expect(backToTop(page)).toBeHidden();
  await drawRows(page, listPage * 3);
  await backToTop(page).click();
  await expect.poll(() => depth(page)).toBe(0);
  // Longer than any way there, and than a list takes to settle.
  await page.waitForTimeout(1_500);
  expect(await depth(page)).toBe(0);
  // The end of the list may have been near for a moment on the way: at most one part more.
  expect(await rows(page).count()).toBeLessThanOrEqual(listPage * 2);
  await expect(rows(page).first()).toHaveAttribute(
    "data-place-row",
    latest ?? "",
  );
  await expect(backToTop(page)).toBeHidden();
  await expect(page.locator("main h1")).toBeFocused();
});
