import { Api } from "@repo/domain/Api";
import { Layer } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import { HealthHandlers } from "./api/Health";

/** Every HTTP API group with its handlers; the entry point serves it and tests call it directly. */
export const ApiRouter = HttpApiBuilder.layer(Api).pipe(
  Layer.provide(HealthHandlers),
);
