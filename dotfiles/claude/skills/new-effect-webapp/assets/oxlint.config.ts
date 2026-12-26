// Template: replaces the oxlint.config.ts that stack-effect generates once anti-slop is vendored
// in tools/oxlint/anti-slop/ (see references/anti-slop.md). Remove the blocks of rule sets the
// user did not pick, together with their jsPlugins entry and wrapper file. Jev rules are added
// separately (references/anti-slop.md, "Jev (optional)").
import { presets } from "@effect/tsgo/oxlint-presets";
import { Array, Record, Struct } from "effect";
import { defineConfig } from "oxlint";
import rules from "./tools/oxlint.rules";

const effectTsgoPresets = Record.values(presets);

const effectTsgoRules = Array.flatMap(effectTsgoPresets, (preset) =>
  preset.rules === undefined ? [] : Struct.keys(preset.rules),
);

const testFiles = [
  "**/*.test.*",
  "**/*.spec.*",
  "**/test/**",
  "**/tests/**",
  "**/__tests__/**",
];

// Files allowed to run Effects (process entry points). Fill in from the scaffolded apps.
const entryPoints: Array<string> = ["apps/*/src/index.ts"];

// With a test login (references/security.md): the test-only code lives here and nothing outside
// it may import it (barrier 3). Add its test entry to `entryPoints`. Remove both without one.
const testingOnly = "apps/worker/src/testing/**";

export default defineConfig({
  extends: [...effectTsgoPresets, rules],
  ignorePatterns: [
    ".agent/**",
    ".agents/**",
    ".claude/**",
    ".codex/**",
    ".cursor/**",
    ".references/**",
    "tools/oxlint/anti-slop/**",
  ],
  jsPlugins: [
    { name: "anti-slop", specifier: "./tools/oxlint/anti-slop/index.ts" },
    {
      name: "anti-slop-effect",
      specifier: "./tools/oxlint/anti-slop/effect/index.ts",
    },
    {
      name: "anti-slop-martinfowler",
      specifier: "./tools/oxlint/anti-slop/martinfowler/index.ts",
    },
    {
      name: "landmines",
      specifier: "./tools/oxlint/anti-slop/plugins/landmines.ts",
    },
    {
      name: "ai-guard",
      specifier: "./tools/oxlint/anti-slop/plugins/ai-guard.ts",
    },
    { name: "enfect", specifier: "./tools/oxlint/anti-slop/plugins/enfect.ts" },
    { name: "effect", specifier: "./tools/oxlint/anti-slop/plugins/effect.ts" },
  ],
  rules: {
    // @effect/tsgo: every language-service rule is an error.
    ...Record.fromEntries(
      Array.map(effectTsgoRules, (rule): [string, "error"] => [rule, "error"]),
    ),
    "effecttsgo/missing-pipeable-signature": "off",
    // Library-maintainer rule: an application built on effect/unstable (http, sql, workflow)
    // cannot avoid exposing unstable types from its own modules. Keep it on for published libraries.
    "effecttsgo/api-stability-leak": "off",
    // Conflicts with anti-slop-effect/require-service-make-layer, which demands
    // `static readonly layer = Layer.effect(this, this.make)` on every service. Both cannot pass;
    // the anti-slop convention wins (do not add per-service suppressions instead).
    "effecttsgo/no-static-layer-on-service": "off",
    // Only when the app is built on effect/ui or other effect/unstable modules on purpose (every
    // effect/ui API is tagged unstable); experimental-api-usage stays an error. Else delete.
    "effecttsgo/unstable-api-usage": "off",

    // Barrier 3 of the test login: nothing outside the testing folder may import it.
    "no-restricted-imports": [
      "error",
      {
        patterns: [
          {
            group: ["**/testing/**", "**/testing"],
            message:
              "Test-only code: only the test entry (apps/worker/src/testing/) may import it.",
          },
        ],
      },
    ],

    // anti-slop core and native companions.
    "anti-slop/max-ternary-depth": ["error", { maxDepth: 2 }],
    "oxc/no-accumulating-spread": "error",
    complexity: ["warn", { max: 15 }],
    "typescript/no-non-null-assertion": "error",
    "anti-slop/no-array-filter-map": "error",
    "anti-slop/no-reduce-accumulator-copy": "error",
    "anti-slop/no-chained-type-assertions": "error",
    "anti-slop/no-conditional-spread": "error",
    "anti-slop/no-dev-env-branch": "error",
    "anti-slop/no-disabled-type-assertion-rules": "error",
    "anti-slop/no-instanceof": "error",
    "anti-slop/no-known-value-widening": "error",
    "anti-slop/no-module-mocking": "error",
    "anti-slop/no-object-parameters": "error",
    "anti-slop/no-reflect-apply": "error",
    "anti-slop/no-reflect-get": "error",
    "anti-slop/no-reprovide-ambient-service": "error",
    "anti-slop/no-runtime-typeof": "error",
    "anti-slop/no-shape-in-symbol-names": "error",
    "anti-slop/no-unknown-parameters": "error",
    "anti-slop/no-unknown-returns": "error",
    "anti-slop/no-unknown-type-aliases": "error",
    "anti-slop/no-unsafe-dictionary-type": "error",
    "anti-slop/no-widen-then-assert": "error",
    "anti-slop/require-readable-spacing": "error",
    "anti-slop/require-safety-comment-for-type-assertion": "error",

    // Testing honesty (landmines) and agent shortcuts (ai-guard).
    "landmines/strict-msw": "error",
    "landmines/no-fixed-sleep": "error",
    "landmines/no-unsignaled-poll": "error",
    "landmines/no-flake-masking": "error",
    "ai-guard/no-placeholder-implementation": "error",
    "ai-guard/no-test-env-branch": "error",
    "ai-guard/no-tautological-assertion": "error",
    "ai-guard/no-assertionless-test": "error",
    "ai-guard/no-undeclared-import": "error",
    "ai-guard/no-silent-fallback": "error",

    // Adopted from cloudflare/oxlint-config.
    eqeqeq: "error",
    curly: "error",
    "prefer-const": "error",
    "no-var": "error",
    "no-self-compare": "error",
    "no-useless-assignment": "error",
    "preserve-caught-error": "error",
    "no-promise-executor-return": "error",
    "no-fallthrough": "error",
    "array-callback-return": "error",
    "no-empty": "error",
    "no-warning-comments": ["error", { terms: ["@nocommit"] }],
    "no-console": "error",
    "typescript/no-explicit-any": "error",
    "typescript/no-unsafe-assignment": "error",
    "typescript/no-unsafe-call": "error",
    "typescript/no-unsafe-member-access": "error",
    "typescript/no-unsafe-argument": "error",
    "typescript/no-unsafe-return": "error",
    "typescript/no-unsafe-type-assertion": "error",
    "typescript/switch-exhaustiveness-check": [
      "error",
      {
        allowDefaultCaseForExhaustiveSwitch: true,
        considerDefaultExhaustiveForUnions: true,
      },
    ],
    "typescript/no-misused-promises": "error",
    "typescript/return-await": ["error", "error-handling-correctness-only"],

    // anti-slop Effect rules.
    "anti-slop-effect/no-manual-effect-error-tag": "error",
    "anti-slop-effect/no-manual-tag-comparison": "error",
    "anti-slop-effect/no-manual-tagged-construction": "error",
    "anti-slop-effect/no-manual-tagged-type": "error",
    "anti-slop-effect/no-ordie-in-service-construction": "error",
    "anti-slop-effect/no-service-constructor-imports": "error",
    "anti-slop-effect/no-service-parameters": "error",
    "anti-slop-effect/no-static-effect-service-forwarders": "error",
    "anti-slop-effect/no-test-code-in-src": "error",
    "anti-slop-effect/no-unbounded-retry": "error",
    "anti-slop-effect/prefer-effect-match": "error",
    "anti-slop-effect/prefer-tagged-error-handling": "error",
    "anti-slop-effect/prefer-yield-service": "error",
    "anti-slop-effect/require-cause-when-narrowing": "error",
    "anti-slop-effect/require-operation-span": "error",
    "anti-slop-effect/require-service-make-layer": "error",
    "anti-slop-effect/stream-large-files": "error",
    "anti-slop-effect/throw-in-effect-gen": "error",

    // cevr/effect-oxlint (Effect 4.1+).
    "effect/noAliasTestLayer": "error",
    "effect/noEagerAcquire": "error",
    "effect/noManagedRuntimeInEffect": "error",
    "effect/noPerCallCacheConstruction": "error",
    "effect/noPointFreeLog": "error",
    "effect/noRunCollectOnUnboundedStream": "error",
    "effect/noSilentCatchAll": "error",
    "effect/noUnboundedConcurrency": "error",
    "effect/requireSuppressionReason": "error",
    "effect/requireForceKillAfter": "error",
    "effect/noLocaleCompare": "error",
    "effect/noDynamicImports": "error",

    // mpsuesser/enfect.
    "enfect/effect-promise-vs-trypromise": "error",
    "enfect/prefer-redacted-config": "error",
    "enfect/avoid-option-getorthrow": "error",
    "enfect/effect-run-in-body": "error",
    "enfect/no-cause-in-http-response": "error",
    "enfect/no-effect-ignore-then-as": "error",
    "enfect/avoid-expect-in-if": "error",
    "enfect/yield-in-for-loop": "warn",
    "enfect/prefer-duration-constructors": "error",
    "enfect/avoid-mutable-state": "error",
    "enfect/prefer-option-over-null": "error",

    // Martin Fowler AST smells: local, free, warnings.
    "anti-slop-martinfowler/global-data": "warn",
    "anti-slop-martinfowler/long-function": "warn",
    "anti-slop-martinfowler/long-parameter-list": "warn",
    "anti-slop-martinfowler/loops": "warn",
    "anti-slop-martinfowler/mutable-data": "warn",
    "anti-slop-martinfowler/mysterious-name": "warn",
    "anti-slop-martinfowler/repeated-switches": "warn",
  },
  overrides: [
    {
      files: [testingOnly, ...testFiles],
      rules: { "no-restricted-imports": "off" },
    },
    {
      files: testFiles,
      rules: {
        complexity: "off",
        "anti-slop-effect/throw-in-effect-gen": "off",
        "effect/noUnboundedConcurrency": "off",
        "enfect/effect-promise-vs-trypromise": "off",
        "enfect/avoid-option-getorthrow": "off",
        "enfect/effect-run-in-body": "off",
        "typescript/no-explicit-any": "off",
        "typescript/no-unsafe-argument": "off",
        "typescript/no-unsafe-assignment": "off",
        "typescript/no-unsafe-member-access": "off",
      },
    },
    {
      files: entryPoints,
      rules: { "enfect/effect-run-in-body": "off" },
    },
    {
      files: ["**/*.{js,jsx,mjs,cjs}"],
      rules: {
        "typescript/no-unsafe-argument": "off",
        "typescript/no-unsafe-assignment": "off",
        "typescript/no-unsafe-call": "off",
        "typescript/no-unsafe-member-access": "off",
        "typescript/no-unsafe-return": "off",
      },
    },
    {
      // CommonJS files and JS tool configs can only load modules with require().
      files: ["**/*.cjs", "**/*.mjs", "**/*.config.js"],
      rules: { "effect/noDynamicImports": "off" },
    },
  ],
});
