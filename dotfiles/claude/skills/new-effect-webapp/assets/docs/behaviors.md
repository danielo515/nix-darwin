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

## The list

| Id           | Behaviour                                | Tests                  |
| ------------ | ---------------------------------------- | ---------------------- |
| `B-sign-in`  | __WHAT_THE_USER_DOES_AND_SEES__          | `e2e/auth.test.ts`     |
