# Project instructions

<!-- Template. Keep it an index, not a manual: one line per rule, links to .docs/. Delete the
     lines marked (if …) that do not apply. -->

Always run commands inside the Nix dev shell (direnv, or `nix develop -c <command>`); see [Dev environment](.docs/development/dev-environment.md).

Run `pnpm run check` from the workspace root. Before changing a feature, read its [project guide](.docs/README.md) and the README in the app or package you are changing.

(if e2e) Before pushing, run `pnpm run e2e` locally (Playwright, WebKit and Chromium, against the local Alchemy stage). CI runs it too, but a red e2e should never reach a PR.

## Work with Effect

Before changing Effect code, read the [Effect guidance](.docs/agents/effect-guidance.md) and start API lookups in the version-matched `.references/effect/LLMS.md`.

## Project rules

- Never skip the git hooks (`--no-verify`). Fix what they report.
- Never weaken the anti-slop rules: no lowered severities, new `ignorePatterns`, `any`, unexplained `as` or `oxlint-disable` without ` -- reason`.
- (if AI) AI runs only on the server, through `effect/ai` and `@effect/ai-*`. Never add the Vercel AI SDK (`ai`, `@ai-sdk/*`). Tests use a deterministic fake AI Layer.
- (if test login) Only `apps/worker/src/testing/main.test-entry.ts` may import `apps/worker/src/testing/`. See [Testing](.docs/development/testing.md) for the test-login barriers; never remove or weaken one.
- (if UI) The UI uses __UI_STACK__. Design mobile first for __MAIN_DEVICE__. UI text is in __UI_LANGUAGE__.
- A list whose length depends on people's data or on an import is never read or drawn whole: a cursor from the server (`packages/domain/src/Page.ts`), or drawn in parts. Totals count everything, and what appears above it does not move what is being read. The way back to the top is one button for the whole app (`kit/BackToTop.ts`), and the tab of the page on screen does the same. What comes in late does not move what is being used: every page's `main` mounts `KeepsStill` (`kit/keepStill.ts`), or `KeepPlace` if it has a long list, never both. Each new one gets its line in the inventory of [Architecture](.docs/development/architecture.md) and its test under `B-long-lists`, with thousands of rows; the first one also takes `B-long-lists` out of `mayWait` in `scripts/behaviors-check.ts`.
- (if UI) The app looks for new versions by itself; Settings tells the one on the device and brings the new one, with no button to look for it. The app never reloads by itself. Every new form, upload or import that a reload would lose registers in `UnsavedWork`, and the API keeps accepting what the previous version sends.
- Code, the API and URLs are in English: identifiers, file names, comments, test titles, app and API paths, query parameters, JSON fields, error codes and MCP tool names and descriptions. Only what people read is in __UI_LANGUAGE__: UI text, aria-labels, error messages shown to users and the guides in `.docs/`. `pnpm run english:check` (part of `check`) catches paths, query parameters and MCP tool names that are not in English.
- (if behaviours) Every behaviour in [.docs/product/behaviors.md](.docs/product/behaviors.md) keeps a test tagged with its id; `pnpm run check` fails otherwise.
