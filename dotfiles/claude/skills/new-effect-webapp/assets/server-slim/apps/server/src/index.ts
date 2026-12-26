import { NodeHttpServer, NodeRuntime } from "@effect/platform-node";
// @effect-diagnostics-next-line nodeBuiltinImport:off -- NodeHttpServer is built on node:http's createServer.
import { createServer } from "node:http";
import { Layer } from "effect";
import { HttpRouter, HttpServer } from "effect/http";
import { ApiRouter } from "./ApiRouter";
import { ServerConfig } from "./ServerConfig";

const main = HttpRouter.serve(ApiRouter).pipe(
  HttpServer.withLogAddress,
  Layer.provide(NodeHttpServer.layerConfig(createServer, ServerConfig)),
  Layer.launch,
);

NodeRuntime.runMain(main);
