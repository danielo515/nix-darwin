# __BEHAVIORS_TITLE__

<!-- Template (.docs/product/behaviors.md), written in the UI language like the other guides.
     `pnpm run behaviors:check` (part of `check`) parses the table: first cell `B-id`, last cell
     the test files in backticks. Ids in English, kebab-case. -->

What the users do every day and must never break, even if everything else passes. Each row has a stable id and the tests that cover it; those tests end their title with the id (`test("… @B-id", …)`, which Playwright reads as a tag).

`pnpm run check` fails if a behaviour has no test, if a file in its row has no test with its id, or if a test names an id that is not here.

## How to use it

1. A new or changed behaviour: add or fix its row and put `@B-id` at the end of its test's title.
2. `pnpm exec playwright test --grep @B-id` runs only that behaviour's tests.
3. Reference pictures (`e2e/visual.test.ts`) run inside `pnpm run e2e`, on macOS only. An intended visual change: `pnpm run e2e:visual:update`, review the PNGs in the diff, commit them.
4. `B-app-update`, `B-back-to-top` and `B-long-lists` are required: the check fails without their rows. Only `B-long-lists` may wait (`test.fixme`), until the app has its first list that can grow: that one writes the test and takes the row out of `mayWait` in `scripts/behaviors-check.ts`.

## The list

| Id | Behaviour | Tests |
| -- | --------- | ----- |
| `B-sign-in` | __WHAT_THE_USER_DOES_AND_SEES__ | `e2e/auth.test.ts` |
| `B-app-update` | __SETTINGS_SAY_WHICH_VERSION_THIS_DEVICE_RUNS_AND_I_UPDATE_WITHOUT_LOSING_WHAT_I_WAS_WRITING__ | `e2e/app-update.test.ts` |
| `B-back-to-top` | __TWO_SCREENS_DOWN_ANY_PAGE_A_BUTTON_TAKES_ME_BACK_TO_ITS_TOP__ | `e2e/back-to-top.test.ts` |
| `B-long-lists` | __A_LIST_WITH_THOUSANDS_OF_ROWS_OPENS_AT_ONCE_BRINGS_MORE_AS_I_SCROLL_KEEPS_MY_PLACE_AND_TAKES_ME_BACK_TO_THE_TOP__ | `e2e/long-lists.test.ts` |
