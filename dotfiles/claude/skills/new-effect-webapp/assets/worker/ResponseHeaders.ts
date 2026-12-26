// Template (apps/worker/src/ResponseHeaders.ts): add it to the Worker's router as a global
// middleware so API answers, refusals, 404s and 500s all carry the security headers.
import { Array, Cause, Config, Effect, Option, Record, Schema } from "effect";
import {
  HttpRouter,
  HttpServerError,
  HttpServerRequest,
  HttpServerResponse,
} from "effect/http";
import { securityHeaders } from "./SecurityHeaders";

/** The public origin when it is fixed (the custom domain in `prod`); none elsewhere. */
const appOriginConfig = Config.schema(Schema.URLFromString, "APP_ORIGIN").pipe(
  Config.option,
);

/** A WebSocket handshake: its `Response` carries the socket and must reach the runtime untouched. */
const switchingProtocols = 101;

/** The response a failed handler carries as a defect (see `HttpServerError.causeResponse`). */
const isResponseDefect = <E>(reason: Cause.Reason<E>) =>
  Cause.isDieReason(reason) &&
  HttpServerResponse.isHttpServerResponse(reason.defect);

/**
 * The same failure, now carrying `response` (with the headers) as the one it answers with. The
 * router turns a failed cause into its response further out, and logs the rest as before.
 */
const failWith = <E>(
  rest: Cause.Cause<E>,
  response: HttpServerResponse.HttpServerResponse,
) =>
  Effect.failCause(
    Cause.fromReasons(
      Array.append(
        Array.filter(rest.reasons, (reason) => !isResponseDefect(reason)),
        Cause.makeDieReason(response),
      ),
    ),
  );

/**
 * Adds the security headers (`SecurityHeaders.ts`) to every response the Worker builds: API
 * answers, the guards' refusals, and failures (404 for an unknown route, 500), which reach this
 * middleware as a failed cause: those are turned into their response, given the headers, and
 * failed again with the same reasons, so they are still logged.
 *
 * `Strict-Transport-Security` only when the request came over https (never on the local
 * stage's `http://localhost`). A 101 WebSocket upgrade is left untouched.
 */
export const SecurityHeaders = HttpRouter.middleware(
  Effect.gen(function* () {
    const configured = yield* appOriginConfig;
    const overHttps = securityHeaders({ https: true, appOrigin: configured });
    const overHttp = securityHeaders({ https: false, appOrigin: configured });

    return (httpEffect) =>
      Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest;

        const https = HttpServerRequest.toURL(request).pipe(
          Option.exists((url) => url.protocol === "https:"),
        );

        const headers = Record.fromEntries(https ? overHttps : overHttp);

        const withHeaders = (response: HttpServerResponse.HttpServerResponse) =>
          response.status === switchingProtocols
            ? response
            : HttpServerResponse.setHeaders(response, headers);

        const answerWithHeaders = <E>(cause: Cause.Cause<E>) =>
          HttpServerError.causeResponse(cause).pipe(
            Effect.flatMap(([response, rest]) =>
              failWith(rest, withHeaders(response)),
            ),
          );

        return yield* httpEffect.pipe(
          Effect.map(withHeaders),
          Effect.catchCause(answerWithHeaders),
        );
      });
  }),
  { global: true },
);
