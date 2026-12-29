// Template (e2e/app-update.test.ts): updating the app with real builds and their real service
// workers, deployed one after another at the same address (`deploys.ts`). Put the UI's own words in
// `words` and fill in `writeSomething`. With a local-first store, add the test that what was saved
// and not sent survives the update.
import type { Page } from "@playwright/test";
import { Effect } from "effect";
import {
  type BuildName,
  type BuiltApps,
  buildApps,
  type Deploys,
  openDeploys,
  shaOf,
} from "./deploys";
import { expect, test as base } from "./fixtures";

/** What the app says, in the UI's language. */
const words = {
  notice: "__NOTICE_TITLE__",
  section: "__VERSION_SECTION_TITLE__",
  update: "__UPDATE_BUTTON__",
  notNow: "__NOT_NOW_BUTTON__",
  retry: "__RETRY_BUTTON__",
  latest: "__IT_IS_THE_LATEST__",
  offline: "__NO_CONNECTION__",
  checkFailed: "__COULD_NOT_CHECK__",
  notArrived: "__NOT_ARRIVED_YET__",
  downloadFailed: "__COULD_NOT_DOWNLOAD__",
} as const;

const settings = "/settings";

const test = base.extend<
  { readonly deploys: Deploys; readonly baseURL: string },
  { readonly apps: BuiltApps }
>({
  apps: [
    ({}, use) =>
      buildApps.pipe(
        Effect.flatMap((apps) => Effect.promise(() => use(apps))),
        Effect.scoped,
        Effect.runPromise,
      ),
    { scope: "worker", timeout: 120_000 },
  ],
  deploys: ({ apps, stageUrl }, use) =>
    openDeploys(apps, stageUrl).pipe(
      Effect.flatMap((deploys) => Effect.promise(() => use(deploys))),
      Effect.scoped,
      Effect.runPromise,
    ),
  baseURL: ({ deploys }, use) => use(deploys.url),
});

// One set of builds for the whole file.
test.describe.configure({ mode: "default" });

const notice = (page: Page) => page.getByRole("region", { name: words.notice });

const section = (page: Page) =>
  page.getByRole("region", { name: words.section });

const updateIn = (page: Page) =>
  notice(page).getByRole("button", { name: words.update });

/** Leaves something half-written in one of the app's forms; the field to look at afterwards. */
const writeSomething = async (page: Page) => {
  const field = page.getByLabel("__FIELD_OF_A_FORM__");

  await field.fill("Half-written");

  return field;
};

/** The build whose code the page runs. */
const expectRuns = (page: Page, build: BuildName) =>
  expect(page.locator("[data-build]").first()).toHaveAttribute(
    "data-build",
    shaOf(build),
    { timeout: 30_000 },
  );

/** Opens `path` and waits until the service worker is in charge of the page. */
const openApp = async (page: Page, path: string, build: BuildName) => {
  await page.goto(path);
  await expectRuns(page, build);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
};

/** The person goes to another app and comes back. */
const comeBack = (page: Page) =>
  page.evaluate(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });

/** The app goes behind another one, or in front again, and knows it. */
const setShown = (page: Page, isShown: boolean) =>
  page.evaluate(
    (state) => {
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        get: () => state,
      });
      document.dispatchEvent(new Event("visibilitychange"));
    },
    isShown ? "visible" : "hidden",
  );

/** Counts how often the page loads from now on. */
const countLoads = (page: Page) => {
  const loads = { count: 0 };

  page.on("load", () => {
    loads.count += 1;
  });

  return () => loads.count;
};

test("a new version is told, and updating opens the app with it, once and also offline @B-app-update", async ({
  page,
  deploys,
}) => {
  await openApp(page, settings, "first");
  await expect(section(page)).toContainText(words.latest);
  // Its first worker has just taken over, which is no new version.
  await expect(notice(page)).toBeHidden();

  deploys.publish("second");
  await comeBack(page);

  const loads = countLoads(page);

  await updateIn(page).click();
  await expectRuns(page, "second");
  await expect(section(page)).toContainText(words.latest);
  await expect(notice(page)).toBeHidden();
  expect(loads()).toBe(1);

  deploys.setSignal("down");
  await page.goto(settings);
  await expectRuns(page, "second");
});

test("put off, the notice comes back with the next version, and the settings still offer it @B-app-update", async ({
  page,
  deploys,
}) => {
  await openApp(page, settings, "first");
  deploys.publish("second");
  await comeBack(page);
  await notice(page).getByRole("button", { name: words.notNow }).click();
  await expect(notice(page)).toBeHidden();
  await expect(
    section(page).getByRole("button", { name: words.update }),
  ).toBeVisible();

  deploys.publish("third");
  await comeBack(page);
  await expect(notice(page)).toBeVisible();
});

test("without a connection it says so, and offers the new version once it returns @B-app-update", async ({
  page,
  deploys,
}) => {
  await openApp(page, settings, "first");
  await expect(section(page)).toContainText(words.latest);
  deploys.setSignal("down");
  deploys.publish("second");
  await comeBack(page);
  await expect(section(page)).toContainText(words.offline);
  await expect(section(page).getByRole("button")).toHaveCount(0);

  deploys.setSignal("up");
  await comeBack(page);
  await expect(updateIn(page)).toBeVisible();
});

test("opening the settings asks for the version, and there is nothing to tap for it @B-app-update", async ({
  page,
  deploys,
}) => {
  await openApp(page, "/", "first");
  await expect.poll(deploys.timesAsked).toBeGreaterThan(0);
  deploys.publish("second");
  await page.locator(`a[href^="${settings}"]`).first().click();
  await expect(section(page).getByRole("button")).toHaveText([words.update]);
});

test("a version published with the app in front, or in the background, is told without a tap @B-app-update", async ({
  page,
  deploys,
}) => {
  await page.clock.install();
  await openApp(page, "/", "first");
  await expect.poll(deploys.timesAsked).toBeGreaterThan(0);

  const loads = countLoads(page);

  // Nobody leaves the app, or touches it.
  deploys.publish("second");
  await expect(notice(page)).toBeHidden();
  await page.clock.fastForward("05:30");
  await expect(notice(page)).toBeVisible();
  await notice(page).getByRole("button", { name: words.notNow }).click();
  await expect(notice(page)).toBeHidden();

  // Now it is behind another app for a while, and asks nothing meanwhile.
  await setShown(page, false);

  const asked = deploys.timesAsked();

  deploys.publish("third");
  await page.clock.fastForward("20:00");
  await page.waitForTimeout(500);
  expect(deploys.timesAsked()).toBe(asked);
  await expect(notice(page)).toBeHidden();
  await setShown(page, true);
  await expect(notice(page)).toBeVisible();

  // Being told is all: it does not open again by itself.
  await expectRuns(page, "first");
  expect(loads()).toBe(0);
});

test.describe("without a service worker", () => {
  // The page's requests reach `page.route` in WebKit too.
  test.use({ serviceWorkers: "block" });

  test("a check that goes wrong is said, and can be tried again @B-app-update", async ({
    page,
  }) => {
    const server = { works: false };

    await page.route(/\/api\/version$/u, (route) =>
      server.works ? route.continue() : route.fulfill({ status: 503 }),
    );
    await page.goto(settings);
    await expect(section(page)).toContainText(words.checkFailed);
    await expect(section(page).getByRole("button")).toHaveText([words.retry]);

    server.works = true;
    await section(page).getByRole("button", { name: words.retry }).click();
    await expect(section(page)).toContainText(words.latest);
    await expect(section(page).getByRole("button")).toHaveCount(0);
  });
});

test("the notice that comes in does not move what is under the finger @B-app-update", async ({
  page,
  deploys,
}) => {
  await openApp(page, settings, "first");

  const field = page.getByLabel("__FIELD_OF_A_FORM__");
  const before = await field.boundingBox();

  if (before === null) {
    throw new Error("The field is not in sight");
  }

  await page.mouse.move(
    before.x + before.width / 2,
    before.y + before.height / 2,
  );
  await page.mouse.down();
  deploys.publish("second");
  await comeBack(page);
  await expect(notice(page)).toBeAttached();
  await page.waitForTimeout(300);

  const after = await field.boundingBox();

  expect(Math.abs((after?.y ?? -9999) - before.y)).toBeLessThan(1.5);
  await page.mouse.up();
  await expect(field).toBeFocused();
});

test("an update does not lose what is being written: it says so and waits @B-app-update", async ({
  page,
  deploys,
}) => {
  await openApp(page, settings, "first");

  const field = await writeSomething(page);

  deploys.publish("second");
  await comeBack(page);

  const loads = countLoads(page);

  await updateIn(page).click();
  await expect(notice(page).getByRole("status")).toBeVisible();
  await expect(field).toHaveValue("Half-written");
  await expectRuns(page, "first");
  expect(loads()).toBe(0);

  await field.fill("");
  await updateIn(page).click();
  await expectRuns(page, "second");
});

test("a deploy that is not all here yet is said, and the app goes on with the version it has @B-app-update", async ({
  page,
  deploys,
}) => {
  await openApp(page, settings, "first");

  const update = section(page).getByRole("button", { name: words.update });
  const loads = countLoads(page);

  // The API is the new one and the files are still the old ones.
  deploys.publishPart({ version: "second" });
  await comeBack(page);
  await update.click();
  await expect(section(page)).toContainText(words.notArrived);

  // The new worker comes, and the page it is to keep does not.
  deploys.publishPart({ files: "second" });
  await update.click();
  await expect(section(page)).toContainText(words.downloadFailed);
  await expectRuns(page, "first");
  expect(loads()).toBe(0);

  deploys.publish("second");
  await update.click();
  await expectRuns(page, "second");
  expect(loads()).toBe(1);
});

test("a page left open through two deploys still finds the parts it had not loaded @B-app-update", async ({
  page: old,
  context,
  deploys,
}) => {
  // A screen that does not load the settings' own chunk.
  await openApp(old, "/", "first");

  const errors: Array<string> = [];

  old.on("pageerror", ({ message }) => errors.push(message));

  const other = await context.newPage();

  await openApp(other, "/", "first");

  for (const build of ["second", "third"] as const) {
    deploys.publish(build);
    await comeBack(other);
    await updateIn(other).click();
    await expectRuns(other, build);
  }

  await old.locator(`a[href^="${settings}"]`).first().click();
  await expect(section(old)).toBeVisible();
  await expectRuns(old, "first");
  expect(errors).toEqual([]);
});
