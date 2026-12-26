// Template (apps/worker/src/SecurityHeaders.ts). Adjust the CSP and Permissions-Policy to what
// the app really uses; the e2e CSP watcher (e2e/csp.ts) proves the policy breaks nothing.
/**
 * The security headers of every response: the static assets get them from the asset layer's
 * `_headers` rules (`assetHeaderRules`, written by `alchemy.run.ts`), and the Worker's own
 * responses (API, sync refusals, 404s) from the `SecurityHeaders` middleware
 * (`ResponseHeaders.ts`). One policy for both, from here.
 *
 * Only package imports: `alchemy.run.ts` loads this file in Node, outside the Worker.
 */
import { Array, Option } from "effect";

/** Where the headers are sent. */
export interface SecurityHeaderSite {
  /**
   * Served over https: adds `Strict-Transport-Security`. Never on `http://localhost` (the local
   * stage), where it would pin localhost to https for a year.
   */
  readonly https: boolean;
  /**
   * The public origin, when it is known in advance (the custom domain in `prod`). Its
   * `wss://` form is listed in `connect-src` next to `'self'` for the sync WebSocket. CSP 3's
   * `'self'` already allows a same-host `wss:` from an https page (and `ws:` from http), which is
   * all previews and the local stage rely on.
   */
  readonly appOrigin: Option.Option<URL>;
}

const socketSources = (site: SecurityHeaderSite) =>
  site.appOrigin.pipe(
    Option.filter((url) => url.protocol === "https:"),
    Option.match({
      onNone: () => "'self'",
      onSome: (url) => `'self' wss://${url.host}`,
    }),
  );

/**
 * Inline `style` attributes the UI library sets with `setAttribute` (effect/ui's route announcer,
 * for one), allowed by their SHA-256 alone with `'unsafe-hashes'`. Keep a test that recomputes
 * each hash from the library's text. Empty: no inline style attribute is allowed.
 */
const allowedStyleAttributeHashes: ReadonlyArray<string> = [];

const styleAttributeSources =
  allowedStyleAttributeHashes.length === 0
    ? "'none'"
    : `'unsafe-hashes' ${Array.join(
        Array.map(allowedStyleAttributeHashes, (hash) => `'${hash}'`),
        " ",
      )}`;

/**
 * `wasm-unsafe-eval`: only when the app compiles WebAssembly (LiveStore's SQLite does, in its
 * workers); it allows WebAssembly compilation only, not `eval` or `new Function`. Workers are
 * same-origin script files, so `worker-src 'self'` needs no `blob:`. Stylesheets only from the
 * app, no `'unsafe-inline'`; styles set through the CSSOM (`element.style`) are not restricted.
 */
const contentSecurityPolicy = (site: SecurityHeaderSite) =>
  Array.join(
    [
      "default-src 'self'",
      "script-src 'self' 'wasm-unsafe-eval'",
      "style-src 'self'",
      `style-src-attr ${styleAttributeSources}`,
      "img-src 'self' data: blob:",
      "font-src 'self'",
      `connect-src ${socketSources(site)}`,
      "worker-src 'self'",
      "manifest-src 'self'",
      "frame-src 'none'",
      "frame-ancestors 'none'",
      "base-uri 'none'",
      "form-action 'self'",
      "object-src 'none'",
    ],
    "; ",
  );

/**
 * Features the app uses keep `self` (here: passkeys, the share sheet, writing a link to the
 * clipboard; remove what the app does not use). Everything else is off.
 */
const permissionsPolicy = Array.join(
  [
    "accelerometer=()",
    "autoplay=()",
    "camera=()",
    "display-capture=()",
    "encrypted-media=()",
    "fullscreen=()",
    "geolocation=()",
    "gyroscope=()",
    "magnetometer=()",
    "microphone=()",
    "midi=()",
    "payment=()",
    "picture-in-picture=()",
    "screen-wake-lock=()",
    "usb=()",
    "xr-spatial-tracking=()",
    "clipboard-write=(self)",
    "web-share=(self)",
    "publickey-credentials-create=(self)",
    "publickey-credentials-get=(self)",
  ],
  ", ",
);

/**
 * One year, over https only (never on http://localhost: it would pin localhost to https for a
 * year). `includeSubDomains` covers only the hosts under the served one, never its parent
 * domain. No `preload`: it is hard to undo.
 */
const strictTransportSecurity = "max-age=31536000; includeSubDomains";

type Header = readonly [name: string, value: string];

/** The headers for `site`, in the order they are written. */
export const securityHeaders = (
  site: SecurityHeaderSite,
): ReadonlyArray<Header> => {
  const always: ReadonlyArray<Header> = [
    ["Content-Security-Policy", contentSecurityPolicy(site)],
    ["X-Content-Type-Options", "nosniff"],
    ["X-Frame-Options", "DENY"],
    // Not `no-referrer`: with it, some browsers send `Origin: null` on same-origin POSTs, which
    // a cross-origin guard that checks `Origin` would refuse.
    ["Referrer-Policy", "strict-origin-when-cross-origin"],
    ["Permissions-Policy", permissionsPolicy],
    ["Cross-Origin-Opener-Policy", "same-origin"],
  ];

  return site.https
    ? Array.append(always, [
        "Strict-Transport-Security",
        strictTransportSecurity,
      ])
    : always;
};

/**
 * The asset layer's `_headers` rules (Cloudflare's format): every path gets the headers. The
 * Worker-first paths (`/api/*`, `/__test/*`) never reach the asset layer; the middleware covers
 * them.
 */
export const assetHeaderRules = (site: SecurityHeaderSite) =>
  Array.join(
    [
      "/*",
      ...Array.map(
        securityHeaders(site),
        ([name, value]) => `  ${name}: ${value}`,
      ),
      "",
    ],
    "\n",
  );
