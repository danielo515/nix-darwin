import { Layer } from "effect";
import { HttpRouter, HttpServer } from "effect/http";
import { describe, expect, it } from "vitest";
import { ApiRouter } from "../src/ApiRouter";

describe("GET /health", () => {
  it("answers ok", async () => {
    const web = HttpRouter.toWebHandler(
      ApiRouter.pipe(Layer.provide(HttpServer.layerServices)),
      { disableLogger: true },
    );

    try {
      const response = await web.handler(
        new Request("http://localhost/health"),
      );

      expect(response.status).toBe(200);
      expect(await response.json()).toBe("ok");
    } finally {
      await web.dispose();
    }
  });
});
