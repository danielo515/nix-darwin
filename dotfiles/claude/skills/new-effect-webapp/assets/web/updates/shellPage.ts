// Template (apps/web/src/updates/shellPage.ts): references/updates.md.
/**
 * The page the service worker (`sw.ts`) answers a navigation with: the server's, or the app shell
 * it cached. Either is handed over complete, never as a stream that may stop half way: a page
 * whose headers arrived and whose body never does stays blank, with nothing to reload it.
 */
import { Effect, Schema } from "effect";

/** The page's body did not arrive whole. */
export class PageUnread extends Schema.TaggedError<
  PageUnread,
  { readonly brand: unique symbol }
>()("PageUnread", { cause: Schema.Defect() }) {}

/** How long the whole page may take, from the server or from the cache. */
const patience = "3 seconds";

/**
 * `response` with its whole body already here. What has none (a redirect, which the browser has to
 * follow itself, or an empty answer) is left as it is.
 */
const whole = (response: Response) =>
  response.body === null
    ? Effect.succeed(response)
    : Effect.tryPromise({
        try: () => response.arrayBuffer(),
        catch: (cause) => PageUnread.make({ cause }),
      }).pipe(
        Effect.map((body) => {
          const headers = new Headers(response.headers);

          // The bytes read are no longer compressed: neither their encoding nor their length is
          // what the server sent.
          headers.delete("content-encoding");
          headers.set("content-length", `${body.byteLength}`);

          return new Response(body, {
            status: response.status,
            statusText: response.statusText,
            headers,
          });
        }),
      );

/**
 * The server's page (`network`), unless it failed (5xx) and the shell is cached; offline, not
 * whole after 3 seconds (a weak signal) or failing, the cached shell (`cached`).
 */
export const shellPage = <E, E2>(
  network: Effect.Effect<Response, E>,
  cached: Effect.Effect<Response, E2>,
) => {
  const shell = cached.pipe(Effect.flatMap(whole), Effect.timeout(patience));

  return network.pipe(
    Effect.flatMap(whole),
    Effect.timeout(patience),
    Effect.filterOrElse(
      (response) => response.status < 500,
      (failed) =>
        shell.pipe(
          Effect.catch((error) =>
            Effect.logWarning(
              "The server failed and no shell is cached",
              error,
            ).pipe(Effect.as(failed)),
          ),
        ),
    ),
    Effect.catch((error) =>
      Effect.logInfo("Offline or too slow: the cached shell opens", error).pipe(
        Effect.andThen(shell),
      ),
    ),
  );
};
