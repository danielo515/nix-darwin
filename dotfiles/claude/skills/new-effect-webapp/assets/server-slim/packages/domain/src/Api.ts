import { Schema } from "effect";
import { HttpApi, HttpApiEndpoint, HttpApiGroup } from "effect/http-api";

export class HealthGroup extends HttpApiGroup.make("health").add(
  HttpApiEndpoint.get("get", "/health", { success: Schema.String }),
) {}

export const Api = HttpApi.make("Api").add(HealthGroup);
