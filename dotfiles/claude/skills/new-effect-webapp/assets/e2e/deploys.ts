// Template (e2e/deploys.ts): references/updates.md. `isWorkers` as in alchemy.run.ts.
/**
 * Several real builds of the app, served one after another at the same address, as deploys are. The
 * local stage only has the one it started with, so here a server of the test's own stands in front
 * of it: it hands out the files of whichever build is published and passes the API and the sync on.
 * Like Cloudflare, it answers a file it does not have with the app's page and a 200, which is what
 * makes a lost chunk hard to notice.
 */
import { once } from "node:events";
import { existsSync, readFileSync } from "node:fs";
import {
  createServer,
  type IncomingMessage,
  request as sendRequest,
  type ServerResponse,
} from "node:http";
import { connect, type Socket } from "node:net";
import { extname, join } from "node:path";
import { NodeServices } from "@effect/platform-node";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Option,
  Record,
  Schema,
} from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { securityHeaders } from "../apps/worker/src/SecurityHeaders.ts";

/** The builds, by age. */
const builds = {
  first: { sha: "aaaaaa1", builtAt: "2026-12-01T09:00:00.000Z" },
  second: { sha: "bbbbbb2", builtAt: "2026-12-02T09:00:00.000Z" },
  third: { sha: "cccccc3", builtAt: "2026-12-03T09:00:00.000Z" },
} as const;

export type BuildName = keyof typeof builds;

export const shaOf = (name: BuildName) => builds[name].sha;

/** Where each build's files are. */
export type BuiltApps = Record.ReadonlyRecord<BuildName, string>;

class BuildFailed extends Schema.TaggedError<
  BuildFailed,
  { readonly brand: unique symbol }
>()("BuildFailed", { name: Schema.String, exitCode: Schema.Int }) {}

const webApp = join(import.meta.dirname, "../apps/web");

/** Builds the app as `name`; it takes a few seconds. */
const buildApp = Effect.fn("buildApp")(function* (
  folder: string,
  name: BuildName,
) {
  const fs = yield* FileSystem.FileSystem;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const stamp = join(folder, `${name}.json`);
  const files = join(folder, name);

  yield* fs.writeFileString(stamp, JSON.stringify(builds[name]));

  const exitCode = yield* spawner.exitCode(
    ChildProcess.make(
      join(webApp, "node_modules/.bin/vite"),
      [
        "build",
        // Vite allows one build at a time, for the folder they share; these have one each.
        "--bypass-lock",
        "--logLevel",
        "error",
        "--emptyOutDir",
        "--outDir",
        files,
      ],
      {
        cwd: webApp,
        env: { BUILD_INFO_FILE: stamp },
        extendEnv: true,
        stderr: "inherit",
        forceKillAfter: "5 seconds",
      },
    ),
  );

  return exitCode === ChildProcessSpawner.ExitCode(0)
    ? files
    : yield* BuildFailed.make({ name, exitCode });
});

/** The three builds, in a folder that goes with the scope. */
export const buildApps = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const folder = yield* fs.makeTempDirectoryScoped({ prefix: "e2e-builds-" });

  const apps: BuiltApps = yield* Effect.all(
    {
      first: buildApp(folder, "first"),
      second: buildApp(folder, "second"),
      third: buildApp(folder, "third"),
    },
    { concurrency: 3 },
  );

  return apps;
}).pipe(Effect.provide(NodeServices.layer));

/** What the server has: usually all of one build, but a deploy does not reach everywhere at once. */
export interface Published {
  /** What `/api/version` says. */
  readonly version: BuildName;
  /** The build of `sw.js` and the assets. */
  readonly files: BuildName;
  /** The build of the app's page, which also answers for the files that are missing. */
  readonly page: BuildName;
}

export interface Deploys {
  readonly url: string;
  readonly publish: (build: BuildName) => void;
  /** A deploy that is only halfway here. */
  readonly publishPart: (part: Partial<Published>) => void;
  /** How many times the version was asked for. */
  readonly timesAsked: () => number;
  /** Cuts the way to the server, or brings it back. `context.setOffline` does not reach workers. */
  readonly setSignal: (signal: "down" | "up") => void;
}

const contentTypes: Record.ReadonlyRecord<string, string> = {
  ".avif": "image/avif",
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".wasm": "application/wasm",
  ".webmanifest": "application/manifest+json",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};

/** The Worker's paths (`workerFirst` in `alchemy.run.ts`): the rest are files. */
const isWorkers = (path: string) => /^\/(?:api|__test)(?:\/|$)/.test(path);

const appHeaders = {
  ...Record.fromEntries(
    securityHeaders({ https: false, appOrigin: Option.none() }),
  ),
  "cache-control": "public, max-age=0, must-revalidate",
};

const answerFile = (
  response: ServerResponse,
  folder: string,
  file: string,
  method: string | undefined,
) => {
  response.writeHead(200, {
    ...appHeaders,
    "content-type": contentTypes[extname(file)] ?? "application/octet-stream",
  });
  response.end(
    method === "HEAD" ? undefined : readFileSync(join(folder, file)),
  );
};

const ListeningAddress = Schema.Struct({ port: Schema.Int });

/** Serves `apps` in front of the stage at `target`, starting with the first; it goes with the scope. */
export const openDeploys = Effect.fn("openDeploys")(function* (
  apps: BuiltApps,
  target: string,
) {
  const stage = new URL(target);
  const sockets = new Set<Socket>();

  const state: { published: Published; asked: number; signal: "down" | "up" } =
    {
      published: { version: "first", files: "first", page: "first" },
      asked: 0,
      signal: "up",
    };

  /** Passes the request on as it is, with its `Host`, so the Worker sees the origin the page has. */
  const passOn = (request: IncomingMessage, response: ServerResponse) => {
    const upstream = sendRequest(
      {
        host: stage.hostname,
        port: stage.port,
        method: request.method,
        path: request.url,
        headers: request.headers,
      },
      (answer) => {
        response.writeHead(answer.statusCode ?? 502, answer.headers);
        answer.pipe(response);
      },
    );

    upstream.on("error", () => response.destroy());
    response.on("close", () => upstream.destroy());
    request.pipe(upstream);
  };

  const server = createServer((request, response) => {
    const { pathname } = new URL(request.url ?? "/", target);
    const { version, files, page } = state.published;

    if (pathname === "/api/version") {
      state.asked += 1;
      response.writeHead(200, {
        "content-type": "application/json",
        "cache-control": "no-store",
      });
      response.end(JSON.stringify(builds[version]));

      return;
    }

    if (isWorkers(pathname)) {
      passOn(request, response);

      return;
    }

    const isFile =
      extname(pathname) !== "" && existsSync(join(apps[files], pathname));

    answerFile(
      response,
      isFile ? apps[files] : apps[page],
      isFile ? pathname : "index.html",
      request.method,
    );
  });

  server.on("connection", (socket: Socket) => {
    if (state.signal === "down") {
      socket.destroy();

      return;
    }

    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });

  // The sync's WebSocket: the request as it came, and from then on whatever either end says.
  server.on(
    "upgrade",
    (request: IncomingMessage, client: Socket, head: Buffer) => {
      const upstream = connect({
        host: stage.hostname,
        port: Number(stage.port),
      });

      const drop = () => {
        client.destroy();
        upstream.destroy();
      };

      const headers = Arr.map(
        Arr.chunksOf(request.rawHeaders, 2),
        ([name, value]) => `${name}: ${value}`,
      );

      client.on("error", drop).on("close", drop);
      upstream.on("error", drop).on("close", drop);
      upstream.write(
        `${Arr.join([`GET ${request.url} HTTP/1.1`, ...headers], "\r\n")}\r\n\r\n`,
      );
      upstream.write(head);
      client.pipe(upstream).pipe(client);
    },
  );

  yield* Effect.acquireRelease(
    Effect.promise(async () => {
      server.listen(0);
      await once(server, "listening");
    }),
    () =>
      Effect.callback<void>((resume) => {
        server.close(() => resume(Effect.void));

        for (const socket of sockets) {
          socket.destroy();
        }
      }),
  );

  const { port } = yield* Schema.decodeUnknownEffect(ListeningAddress)(
    server.address(),
  );

  const deploys: Deploys = {
    url: `http://localhost:${port}`,
    publish: (build) => {
      state.published = { version: build, files: build, page: build };
    },
    publishPart: (part) => {
      state.published = { ...state.published, ...part };
    },
    timesAsked: () => state.asked,
    setSignal: (signal) => {
      state.signal = signal;

      if (signal === "down") {
        for (const socket of sockets) {
          socket.destroy();
        }
      }
    },
  };

  return deploys;
});
