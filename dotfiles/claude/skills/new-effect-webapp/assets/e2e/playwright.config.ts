import { defineConfig, devices } from "@playwright/test";
import { e2eWorkers } from "./e2e/workers";

/*
 * Template. `pnpm run e2e` (= `pnpm run build && playwright test`): Playwright against the local Alchemy stage (workerd, local D1, the Worker's
 * test entry), started by `e2e/local-stage.ts`. Alchemy picks the first free port from 1337 on,
 * so the URL is read from its `ready at …` line; the fixtures pass it on as `baseURL`.
 */

/** Layout tests that only make sense at one width. */
const desktopOnly = "**/desktop.test.ts";

/** Phone-only tests; the reference pictures (`visual.test.ts`) are taken on the phones only. */
const mobileOnly = ["**/mobile.test.ts", "**/visual.test.ts"];

export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.test.ts",
  fullyParallel: true,
  forbidOnly: true,
  retries: 0,
  // One workerd serves every test; see e2e/workers.ts for why CI gets a single worker.
  workers: e2eWorkers,
  expect: {
    timeout: 15_000,
    // Reference pictures (visual.test.ts) are made and compared on the same macOS machine, so
    // they match to the pixel; the margin absorbs anti-aliasing at the edges of a glyph, not
    // a group or a line of text that moves or vanishes.
    toHaveScreenshot: { maxDiffPixelRatio: 0.002 },
  },
  reporter: [
    ["list"],
    ["html", { open: "never" }],
    ["json", { outputFile: "test-results/e2e.json" }],
  ],
  use: {
    // The UI language and the users' time zone.
    locale: "__LOCALE__",
    timezoneId: "__TIMEZONE__",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "webkit-iphone",
      use: { ...devices["iPhone 15"] },
      testIgnore: desktopOnly,
    },
    {
      name: "chromium-mobile",
      use: { ...devices["Pixel 7"] },
      testIgnore: desktopOnly,
    },
    {
      name: "chromium-desktop",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1280, height: 860 },
      },
      testIgnore: mobileOnly,
    },
  ],
  webServer: {
    command: "node e2e/local-stage.ts",
    // Playwright exports the named group to the tests as E2E_URL (the fixtures' baseURL).
    wait: { stdout: /ready at (?<e2e_url>http:\/\/localhost:\d+)/ },
    // Never reuse a server: it could be another checkout's stage.
    reuseExistingServer: false,
    timeout: 180_000,
    stdout: "pipe",
    stderr: "pipe",
    gracefulShutdown: { signal: "SIGTERM", timeout: 20_000 },
  },
});
