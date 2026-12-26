// Template: fails a test on any Content-Security-Policy violation. The fixtures call `watchCsp`
// on every browser context they open and assert `violations()` is empty at teardown.
import {
  type BrowserContext,
  type ConsoleMessage,
  expect,
  type Locator,
  type Page,
  type PageAssertionsToHaveScreenshotOptions,
  type PageScreenshotOptions,
  type Worker,
} from "@playwright/test";
import { Array as Arr, Effect } from "effect";

declare global {
  interface Window {
    /** Set by `watchCsp` (a Playwright binding): hands a violation to the test. */
    e2eCspViolation?: (report: string) => Promise<void>;
  }
}

/**
 * What browsers print when the Content-Security-Policy blocks something: Chromium and WebKit
 * both write «Refused to … because it violates the following Content Security Policy
 * directive» (WebKit: «Refused to apply a stylesheet because …» for styles).
 */
const cspMessage =
  /Content[ -]Security[ -]Policy|Refused to (load|execute|apply|connect|create|frame)/i;

export const isCspMessage = (text: string) => cspMessage.test(text);

/** Hands every `securitypolicyviolation` event of a document to the `e2eCspViolation` binding. */
const reportViolations = () => {
  document.addEventListener("securitypolicyviolation", (event) => {
    void window.e2eCspViolation?.(
      `securitypolicyviolation: ${event.effectiveDirective} blocked ${event.blockedURI || "inline"} in ${event.sourceFile}:${event.lineNumber}`,
    );
  });
};

/** The CSP violations seen in one browser context, in its pages, workers and service workers. */
export interface CspWatch {
  readonly violations: () => ReadonlyArray<string>;
}

/**
 * Playwright's own screenshot probe in WebKit: before each screenshot it appends
 * `<style>body {}</style>` to the page to sync animations (`inPagePrepareForScreenshots` in
 * playwright-core), which the CSP refuses. WebKit reports it with this console text and a
 * `style-src-elem` event without a source file (it is evaluated by Playwright, not loaded).
 * Only these two, and only during `screenshot` below, are not counted. The app's own style
 * violations always name their script (`/assets/index-….js`).
 */
const screenshotProbe = [
  /^Refused to apply a stylesheet because its hash, its nonce, or 'unsafe-inline' does not appear in the style-src directive of the Content Security Policy\.$/,
  /^securitypolicyviolation: style-src-elem blocked inline in :\d+$/,
];

/** Contexts in a `screenshot` call right now. */
const screenshotting = new WeakSet<BrowserContext>();

/**
 * Starts collecting every CSP violation of `context`: the browser's console reports from its
 * pages, the dedicated and shared workers Playwright sees, and its service workers, plus every
 * `securitypolicyviolation` event in its documents.
 */
export const watchCsp = Effect.fn("watchCsp")(function* (
  context: BrowserContext,
) {
  const seen: Array<string> = [];

  const record = (where: string, text: string) => {
    const probe =
      screenshotting.has(context) &&
      Arr.some(screenshotProbe, (pattern) => pattern.test(text));

    if (!probe) {
      seen.push(`${where}: ${text}`);
    }
  };

  const fromConsole = (where: string) => (message: ConsoleMessage) => {
    const text = message.text();

    if (isCspMessage(text)) {
      record(`${where} ${message.type()}`, text);
    }
  };

  const watchWorker = (where: string) => (worker: Worker) => {
    worker.on("console", fromConsole(`${where} ${worker.url()}`));
  };

  yield* Effect.promise(() =>
    context.exposeBinding("e2eCspViolation", ({ page }, report: string) => {
      record(`page ${page.url()}`, report);
    }),
  );
  yield* Effect.promise(() => context.addInitScript(reportViolations));
  context.on("console", fromConsole("page"));
  context.on("serviceworker", watchWorker("service worker"));
  Arr.forEach(context.serviceWorkers(), watchWorker("service worker"));
  context.on("page", (page) => page.on("worker", watchWorker("worker")));
  Arr.forEach(context.pages(), (page) =>
    page.on("worker", watchWorker("worker")),
  );

  const watch: CspWatch = { violations: () => [...seen] };

  return watch;
});

/** Runs `take` (Playwright screenshots of `page`) without counting the WebKit probe. */
const allowingProbe = (page: Page, take: Effect.Effect<void>) => {
  const context = page.context();

  return Effect.runPromise(
    Effect.gen(function* () {
      screenshotting.add(context);
      yield* take;
      yield* Effect.promise(() => page.evaluate(() => document.readyState));
    }).pipe(Effect.ensuring(Effect.sync(() => screenshotting.delete(context)))),
  );
};

/**
 * `page.screenshot` for the pictures tests leave in their output, without counting Playwright's
 * WebKit screenshot probe as a violation (see `screenshotProbe`). The round trip afterwards lets
 * the probe's reports arrive before the window closes.
 */
export const screenshot = (page: Page, options: PageScreenshotOptions) =>
  allowingProbe(
    page,
    Effect.asVoid(Effect.promise(() => page.screenshot(options))),
  );

/**
 * `expect(page).toHaveScreenshot(name)` for the reference pictures of `visual.test.ts`, with the
 * same allowance as `screenshot` for Playwright's WebKit probe (it takes several screenshots
 * until two in a row match).
 */
export const expectScreenshot = (
  page: Page,
  name: string,
  options: PageAssertionsToHaveScreenshotOptions = {},
) =>
  allowingProbe(
    page,
    Effect.promise(() => expect(page).toHaveScreenshot(name, options)),
  );

/** `expectScreenshot` of one element, such as an open sheet without the page behind it. */
export const expectElementScreenshot = (element: Locator, name: string) =>
  allowingProbe(
    element.page(),
    Effect.promise(() => expect(element).toHaveScreenshot(name)),
  );
