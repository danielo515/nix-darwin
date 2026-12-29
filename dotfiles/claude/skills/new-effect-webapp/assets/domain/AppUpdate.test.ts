// Template (packages/domain/test/AppUpdate.test.ts).
import { describe, expect, it } from "@effect/vitest";
import { DateTime, Option } from "effect";
import {
  canRetryCheck,
  canUpdate,
  firstObstacle,
  isNewerBuild,
  newerBuild,
  phaseOf,
  putOffUpdate,
  suggestsUpdate,
  type UpdateFacts,
  updateOf,
  UpdatePhase,
  UpdateWork,
} from "../src/AppUpdate";
import { type BuildInfo, BuildSha, unknownBuild } from "../src/Version";

const buildAt = (sha: string, builtAt: string): BuildInfo => ({
  sha: BuildSha.make(sha),
  builtAt: Option.some(DateTime.makeUnsafe(builtAt)),
});

const monday = buildAt("aaaaaaa", "2026-12-28T10:00:00Z");

const tuesday = buildAt("bbbbbbb", "2026-12-29T10:00:00Z");

const wednesday = buildAt("ccccccc", "2026-12-30T10:00:00Z");

/** A device on Monday's build, which the server also has. */
const facts: UpdateFacts = {
  device: monday,
  published: Option.some(monday),
  installed: Option.some(monday),
  connection: "online",
  work: UpdateWork.cases.Idle.make({}),
};

const { cases } = UpdatePhase;

const ready = cases.Ready.make({ inTheWay: Option.none() });

describe("isNewerBuild", () => {
  it("tells a later build from the same one and from an earlier one", () => {
    expect(isNewerBuild(tuesday, monday)).toBe(true);
    // A server that still answers with the previous deploy, or one that went back.
    expect(isNewerBuild(monday, tuesday)).toBe(false);
    expect(isNewerBuild(monday, monday)).toBe(false);
  });

  it("takes two builds of one commit for the same version", () => {
    const again = buildAt("aaaaaaa", "2026-12-31T10:00:00Z");

    expect(isNewerBuild(again, monday)).toBe(false);
  });

  it("never offers a build that does not say when it was made", () => {
    expect(isNewerBuild(unknownBuild, monday)).toBe(false);
    expect(isNewerBuild(monday, unknownBuild)).toBe(false);
  });

  it("picks the latest, in any order", () => {
    expect(newerBuild(monday, [wednesday, tuesday])).toStrictEqual(
      Option.some(wednesday),
    );
    expect(newerBuild(wednesday, [monday, tuesday])).toStrictEqual(
      Option.none(),
    );
  });
});

describe("phaseOf", () => {
  it("says how a version stands with nothing going on", () => {
    expect(phaseOf(facts)).toStrictEqual(cases.UpToDate.make({}));
    expect(
      phaseOf({ ...facts, published: Option.none(), installed: Option.none() }),
    ).toStrictEqual(cases.NotChecked.make({}));
    expect(
      phaseOf({ ...facts, published: Option.some(tuesday) }),
    ).toStrictEqual(cases.Available.make({}));
  });

  it("is ready once the device opens with it, also offline", () => {
    const downloaded: UpdateFacts = {
      ...facts,
      published: Option.some(tuesday),
      installed: Option.some(tuesday),
    };

    expect(phaseOf(downloaded)).toStrictEqual(ready);
    expect(phaseOf({ ...downloaded, connection: "offline" })).toStrictEqual(
      ready,
    );
    // Another deploy came meanwhile: that one is still to be downloaded.
    expect(
      phaseOf({ ...downloaded, published: Option.some(wednesday) }),
    ).toStrictEqual(cases.Available.make({}));
  });

  it("does not take a server with the previous build for an update", () => {
    const ahead: UpdateFacts = {
      ...facts,
      device: tuesday,
      installed: Option.some(tuesday),
    };

    expect(updateOf(ahead)).toStrictEqual(Option.none());
    expect(phaseOf(ahead)).toStrictEqual(cases.UpToDate.make({}));
  });

  it("says that there is no connection rather than what it cannot do", () => {
    const offline: UpdateFacts = { ...facts, connection: "offline" };

    expect(phaseOf(offline)).toStrictEqual(cases.Offline.make({}));
    expect(
      phaseOf({ ...offline, published: Option.some(tuesday) }),
    ).toStrictEqual(cases.Offline.make({}));
    expect(
      phaseOf({
        ...offline,
        work: UpdateWork.cases.Failed.make({ problem: "check-failed" }),
      }),
    ).toStrictEqual(cases.Offline.make({}));
  });

  it("checks without taking away a version already on offer", () => {
    const checking: UpdateFacts = {
      ...facts,
      work: UpdateWork.cases.Checking.make({ isRetry: false }),
    };

    const failed: UpdateFacts = {
      ...facts,
      work: UpdateWork.cases.Failed.make({ problem: "check-failed" }),
    };

    expect(phaseOf(checking)).toStrictEqual(
      cases.Checking.make({ isRetry: false }),
    );
    expect(phaseOf(failed)).toStrictEqual(
      cases.Failed.make({ problem: "check-failed" }),
    );

    for (const asking of [checking, failed]) {
      const offered = { ...asking, published: Option.some(tuesday) };

      expect(phaseOf(offered)).toStrictEqual(cases.Available.make({}));
      expect(
        phaseOf({ ...offered, installed: Option.some(tuesday) }),
      ).toStrictEqual(ready);
    }
  });

  it("tells what is in the way, and why it failed", () => {
    expect(
      phaseOf({
        ...facts,
        work: UpdateWork.cases.Blocked.make({ by: "form" }),
      }),
    ).toStrictEqual(cases.Ready.make({ inTheWay: Option.some("form") }));
    expect(
      phaseOf({
        ...facts,
        work: UpdateWork.cases.Failed.make({ problem: "not-arrived" }),
      }),
    ).toStrictEqual(cases.Failed.make({ problem: "not-arrived" }));
  });
});

describe("firstObstacle", () => {
  it("tells of the form rather than of the sheet it is in", () => {
    expect(firstObstacle(["sheet", "form"])).toStrictEqual(Option.some("form"));
    expect(firstObstacle([])).toStrictEqual(Option.none());
  });
});

describe("canUpdate", () => {
  it("offers it once, and only with something to bring", () => {
    const update = Option.some(tuesday);

    expect(canUpdate(cases.Available.make({}), update)).toBe(true);
    expect(canUpdate(ready, update)).toBe(true);
    expect(canUpdate(cases.Downloading.make({}), update)).toBe(false);
    expect(
      canUpdate(cases.Failed.make({ problem: "check-failed" }), Option.none()),
    ).toBe(false);
  });
});

describe("canRetryCheck", () => {
  it("is only for a check that went wrong", () => {
    expect(canRetryCheck(cases.Failed.make({ problem: "check-failed" }))).toBe(
      true,
    );

    for (const phase of [
      cases.Failed.make({ problem: "download-failed" }),
      cases.UpToDate.make({}),
      cases.Offline.make({}),
      cases.NotChecked.make({}),
      cases.Available.make({}),
    ]) {
      expect(canRetryCheck(phase)).toBe(false);
    }
  });
});

describe("suggestsUpdate", () => {
  const available = cases.Available.make({});

  const late = DateTime.makeZonedUnsafe("2026-12-29T22:30:00Z", {
    timeZone: "Europe/Madrid",
  });

  it("stays away until the next day where the person is, or a later version", () => {
    const putOff = Option.some(putOffUpdate(tuesday, late));
    const update = Option.some(tuesday);
    const beforeMidnight = DateTime.makeUnsafe("2026-12-29T22:59:00Z");
    const afterMidnight = DateTime.makeUnsafe("2026-12-29T23:00:00Z");

    expect(
      suggestsUpdate(available, update, Option.none(), beforeMidnight),
    ).toBe(true);
    expect(suggestsUpdate(available, update, putOff, beforeMidnight)).toBe(
      false,
    );
    expect(suggestsUpdate(available, update, putOff, afterMidnight)).toBe(true);
    expect(
      suggestsUpdate(available, Option.some(wednesday), putOff, beforeMidnight),
    ).toBe(true);
  });

  it("only speaks of a new version", () => {
    const now = DateTime.toUtc(late);

    expect(
      suggestsUpdate(
        cases.UpToDate.make({}),
        Option.none(),
        Option.none(),
        now,
      ),
    ).toBe(false);
    expect(
      suggestsUpdate(
        cases.Offline.make({}),
        Option.some(tuesday),
        Option.none(),
        now,
      ),
    ).toBe(false);
    expect(
      suggestsUpdate(
        cases.Failed.make({ problem: "not-applied" }),
        Option.some(tuesday),
        Option.none(),
        now,
      ),
    ).toBe(true);
  });
});
