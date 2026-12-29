// Template (packages/domain/src/AppUpdate.ts): references/updates.md.
/**
 * Whether this device runs an older build than the one published, how bringing the new one goes,
 * and when the app may say so. No I/O: the app asks, downloads and reloads
 * (`apps/web/src/updates/`).
 */
import { Array as Arr, DateTime, Option, Schema } from "effect";
import { type BuildInfo, BuildSha } from "./Version";

/**
 * Whether `build` was made after `other`. Two builds of the same commit are the same version, and
 * one that does not know when it was made is never the newer: a server that still answers with the
 * previous build, for some seconds after a deploy, is no update.
 */
export const isNewerBuild = (build: BuildInfo, other: BuildInfo): boolean =>
  build.sha !== other.sha &&
  Option.exists(Option.all([build.builtAt, other.builtAt]), ([made, before]) =>
    DateTime.isGreaterThan(made, before),
  );

/** The latest of `builds` that is newer than the `device`'s. */
export const newerBuild = (
  device: BuildInfo,
  builds: ReadonlyArray<BuildInfo>,
): Option.Option<BuildInfo> =>
  Arr.reduce(builds, Option.none<BuildInfo>(), (latest, build) =>
    isNewerBuild(
      build,
      Option.getOrElse(latest, () => device),
    )
      ? Option.some(build)
      : latest,
  );

/**
 * What a reload would lose or cut short, the most telling first: a form is also an open `sheet`.
 * Fill in the app's own (a comment, an import…), each with its text: what to do first.
 */
export const Obstacle = Schema.Literals([
  /** Something half-written. */
  "form",
  /** A file on its way to the device's storage or to the server. */
  "upload",
  /** An import being reviewed, or bringing its rows in. */
  "import",
  /** Any other sheet or dialog the person has open. */
  "sheet",
  /** Changes the browser has not saved on this device yet (local-first). */
  "changes",
]);

export type Obstacle = typeof Obstacle.Type;

/** The one to tell of `present`: they are told one at a time. */
export const firstObstacle = (
  present: ReadonlyArray<Obstacle>,
): Option.Option<Obstacle> =>
  Arr.findFirst(Obstacle.literals, (obstacle) =>
    Arr.contains(present, obstacle),
  );

/** Why there is no new version yet, each with something else to do about it. */
export const UpdateProblem = Schema.Literals([
  /** The server answered something else to «which version do you have?». */
  "check-failed",
  /** Its files could not be downloaded. */
  "download-failed",
  /** They take longer than anyone waits. */
  "too-slow",
  /** The server says it has it and still hands out the previous one. */
  "not-arrived",
  /** The app opened again and it is still the previous one. */
  "not-applied",
]);

export type UpdateProblem = typeof UpdateProblem.Type;

/** What the app is doing about its version. */
export const UpdateWork = Schema.TaggedUnion({
  Idle: {},
  /** Asking the server, again (`isRetry`) if the last time went wrong. */
  Checking: { isRetry: Schema.Boolean },
  Downloading: {},
  /** The new version is here, and the app did not open again because of `by`. */
  Blocked: { by: Obstacle },
  Failed: { problem: UpdateProblem },
});

export type UpdateWork = typeof UpdateWork.Type;

/** How this device's version stands, for the person. */
export const UpdatePhase = Schema.TaggedUnion({
  /** Nobody has asked the server yet. */
  NotChecked: {},
  Checking: { isRetry: Schema.Boolean },
  UpToDate: {},
  /** There is a new version, still to be downloaded. */
  Available: {},
  Downloading: {},
  /** It is on this device: opening the app again is enough, once nothing is in the way. */
  Ready: { inTheWay: Schema.Option(Obstacle) },
  Offline: {},
  Failed: { problem: UpdateProblem },
});

export type UpdatePhase = typeof UpdatePhase.Type;

/** What is known of the versions, and what the app is doing. */
export interface UpdateFacts {
  readonly device: BuildInfo;
  /** The version the server last said it has. */
  readonly published: Option.Option<BuildInfo>;
  /** The version the app opens with next time, where a service worker keeps one. */
  readonly installed: Option.Option<BuildInfo>;
  readonly connection: "offline" | "online";
  readonly work: UpdateWork;
}

/** The version «Actualizar» brings. */
export const updateOf = ({
  device,
  published,
  installed,
}: UpdateFacts): Option.Option<BuildInfo> =>
  newerBuild(device, Arr.getSomes([installed, published]));

/** Whether the version «Actualizar» brings is already on this device. */
const isInstalled = (facts: UpdateFacts): boolean =>
  Option.exists(
    Option.all([updateOf(facts), facts.installed]),
    ([update, installed]) => !isNewerBuild(update, installed),
  );

/** With nothing going on. */
const restingPhase = (facts: UpdateFacts): UpdatePhase => {
  // It needs no connection to open.
  if (isInstalled(facts)) {
    return UpdatePhase.cases.Ready.make({ inTheWay: Option.none() });
  }

  if (facts.connection === "offline") {
    return UpdatePhase.cases.Offline.make({});
  }

  if (Option.isSome(updateOf(facts))) {
    return UpdatePhase.cases.Available.make({});
  }

  return Option.isSome(facts.published)
    ? UpdatePhase.cases.UpToDate.make({})
    : UpdatePhase.cases.NotChecked.make({});
};

/**
 * The app checks by itself, so a check never takes away a version already on offer: it is only told
 * while there is nothing better to tell.
 */
export const phaseOf = (facts: UpdateFacts): UpdatePhase =>
  UpdateWork.match(facts.work, {
    Idle: () => restingPhase(facts),
    Checking: ({ isRetry }) =>
      Option.isSome(updateOf(facts))
        ? restingPhase(facts)
        : UpdatePhase.cases.Checking.make({ isRetry }),
    Downloading: () => UpdatePhase.cases.Downloading.make({}),
    Blocked: ({ by }) =>
      UpdatePhase.cases.Ready.make({ inTheWay: Option.some(by) }),
    Failed: ({ problem }) =>
      // Without a connection there is nothing else to say about a check.
      problem === "check-failed" &&
      (facts.connection === "offline" || Option.isSome(updateOf(facts)))
        ? restingPhase(facts)
        : UpdatePhase.cases.Failed.make({ problem }),
  });

/** Whether «Actualizar» is offered: a version to bring, and nothing already on its way. */
export const canUpdate = (
  phase: UpdatePhase,
  update: Option.Option<BuildInfo>,
): boolean => {
  const isWaiting = UpdatePhase.match(phase, {
    NotChecked: () => false,
    Checking: () => false,
    UpToDate: () => false,
    Available: () => true,
    Downloading: () => false,
    Ready: () => true,
    Offline: () => false,
    Failed: () => true,
  });

  return isWaiting && Option.isSome(update);
};

/** Whether «Reintentar» is offered: the app checks by itself, unless it tried and could not. */
export const canRetryCheck = (phase: UpdatePhase): boolean =>
  UpdatePhase.guards.Failed(phase) && phase.problem === "check-failed";

/** «Ahora no» to one version, kept on the device. */
export const UpdatePutOff = Schema.Struct({
  sha: BuildSha,
  until: Schema.DateTimeUtcFromString,
});

export type UpdatePutOff = typeof UpdatePutOff.Type;

/** `update` put off at `now`: until the next day starts where the person is. */
export const putOffUpdate = (
  update: BuildInfo,
  now: DateTime.Zoned,
): UpdatePutOff => ({
  sha: update.sha,
  until: now.pipe(
    DateTime.startOf("day"),
    DateTime.add({ days: 1 }),
    DateTime.toUtc,
  ),
});

/** The phases that are about a new version, which the notice shows. */
const isAboutUpdate = (phase: UpdatePhase): boolean =>
  UpdatePhase.match(phase, {
    NotChecked: () => false,
    Checking: () => false,
    UpToDate: () => false,
    Available: () => true,
    Downloading: () => true,
    Ready: () => true,
    Offline: () => false,
    // Only the settings tell how a check went.
    Failed: ({ problem }) => problem !== "check-failed",
  });

/**
 * Whether the app shows its notice of `update` at `now`: not while it is put off, which lasts
 * until the next day or a later version. The settings always tell.
 */
export const suggestsUpdate = (
  phase: UpdatePhase,
  update: Option.Option<BuildInfo>,
  putOff: Option.Option<UpdatePutOff>,
  now: DateTime.Utc,
): boolean =>
  isAboutUpdate(phase) &&
  Option.exists(
    update,
    ({ sha }) =>
      !Option.exists(
        putOff,
        (kept) => kept.sha === sha && DateTime.isLessThan(now, kept.until),
      ),
  );
