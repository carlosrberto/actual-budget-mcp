// A refresh token that two have: an app that renews twice at once, or lost an
// answer, and a thief who saw one go by. Whoever it is, two lines of tokens
// from one connection can't both go on: over HTTP, as either would do it.

import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createApp,
  holdersIn,
  startTestServer,
  type TestServer,
} from "../testing/connected-app.js";
import { tempDirs } from "../testing/temp-dir.js";
import { TokenSpentError } from "./connections.js";

const newDir = tempDirs("abm-stolen-");
const running: TestServer[] = [];
const SECOND = 1000;
const HOUR = 3600 * SECOND;
const pass = (ms: number) => vi.setSystemTime(Date.now() + ms);

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ["Date"],
    now: new Date("2027-01-01T10:00:00Z"),
  });
});
afterEach(async () => {
  for (const one of running.splice(0)) await one.close();
  vi.useRealTimers();
});

const startAt = async (path: string) => {
  const t = await startTestServer({ path });
  running.push(t);
  return t;
};

/** An app that is connected, and what each renewal answers. */
async function connected() {
  const path = join(newDir(), "people.sqlite");
  const t = await startAt(path);
  const app = createApp(t);
  const { refresh } = await app.connect();
  return {
    t,
    path,
    first: refresh,
    /** The next token; fails the test when there is none. */
    async renew(token: string): Promise<string> {
      const { status, body } = await app.renew(token);
      expect(status).toBe(200);
      return body.refresh_token ?? "";
    },
    /** It is refused, and it took the whole connection with it. */
    async endsWith(token: string) {
      expect(holdersIn(t.connections)).toEqual(["person-a"]);
      expect(await app.renew(token)).toMatchObject({
        status: 400,
        body: { error: "invalid_grant" },
      });
      expect(holdersIn(t.connections)).toEqual([]);
      expect(t.logged.map(({ code }) => code)).toEqual(
        expect.arrayContaining(["replaced-token-used", "ended"]),
      );
    },
    app,
  };
}

describe("a refresh token that a thief has too", () => {
  it("is noticed when the app renews, if the thief did first", async () => {
    const t = await connected();
    const mine = await t.renew(t.first);
    pass(30 * SECOND);
    const theirs = await t.renew(t.first);
    pass(HOUR);
    await t.renew(theirs);
    await t.endsWith(mine);
  });

  it("is noticed when the thief renews, if the app did first", async () => {
    const t = await connected();
    const mine = await t.renew(t.first);
    pass(30 * SECOND);
    const theirs = await t.renew(t.first);
    pass(HOUR);
    const next = await t.renew(mine);
    await t.endsWith(theirs);
    expect((await t.app.renew(next)).body.error).toBe("invalid_grant");
  });

  it("is noticed though the thief renews twice within the minute", async () => {
    const t = await connected();
    const mine = await t.renew(t.first);
    const theirs = await t.renew(t.first);
    pass(10 * SECOND);
    await t.renew(theirs);
    pass(HOUR);
    await t.endsWith(mine);
  });

  it("is no good in its minute, once what replaced it was renewed", async () => {
    const t = await connected();
    await t.renew(await t.renew(t.first));
    pass(SECOND);
    await t.endsWith(t.first);
  });

  it("is noticed at any time after, not only in the next hour", async () => {
    const t = await connected();
    let mine = await t.renew(t.first);
    const theirs = await t.renew(t.first);
    for (let hours = 0; hours < 30; hours += 1) {
      pass(HOUR);
      mine = await t.renew(mine);
    }
    await t.endsWith(theirs);
  });

  it("doesn't push out the app's by being used again and again", async () => {
    const t = await connected();
    const mine = await t.renew(t.first);
    for (let count = 1; count < 10; count += 1) await t.renew(t.first);
    // The app's is good still: nothing is dropped to make room.
    expect(t.t.connections.findToken(mine)?.isSpent).toBe(false);
    await t.endsWith(t.first);
  });
});

describe("an app that has one token more than once", () => {
  it("stays connected after a lost answer, by asking again", async () => {
    const t = await connected();
    await t.renew(t.first);
    pass(30 * SECOND);
    let kept = await t.renew(t.first);
    for (let hours = 0; hours < 5; hours += 1) {
      pass(HOUR);
      kept = await t.renew(kept);
    }
    expect(holdersIn(t.t.connections)).toEqual(["person-a"]);
  });

  it("stays connected after ten renewals at once, if it keeps one", async () => {
    const t = await connected();
    const all = await Promise.all(
      Array.from({ length: 10 }, () => t.renew(t.first)),
    );
    pass(HOUR);
    await t.renew(await t.renew(all[4] ?? ""));
    expect(holdersIn(t.t.connections)).toEqual(["person-a"]);
  });

  it("is ended when two of it each keep their own", async () => {
    const t = await connected();
    const [one, two] = await Promise.all([t.renew(t.first), t.renew(t.first)]);
    pass(HOUR);
    await t.renew(one);
    await t.endsWith(two);
  });

  it("is ended by two at the very same time, too: one comes first", async () => {
    const t = await connected();
    const mine = await t.renew(t.first);
    const theirs = await t.renew(t.first);
    pass(HOUR);
    const answers = await Promise.all([t.app.renew(mine), t.app.renew(theirs)]);
    // The first may have its answer already; what it was given is no good.
    for (const { status, body } of answers) {
      if (status !== 200) continue;
      expect((await t.app.renew(body.refresh_token ?? "")).status).toBe(400);
    }
    expect(holdersIn(t.t.connections)).toEqual([]);
  });

  it("is refused as it is written, if another was first since it was read", async () => {
    const t = await connected();
    const mine = await t.renew(t.first);
    const theirs = await t.renew(t.first);
    const { connections } = t.t;
    // Both requests found theirs good; then the first one writes.
    expect(connections.findToken(theirs)?.isSpent).toBe(false);
    connections.replaceToken(mine);
    expect(() => connections.replaceToken(theirs)).toThrow(TokenSpentError);
  });

  it("stays spent after a restart, once its family went on", async () => {
    const t = await connected();
    const other = await t.renew(t.first);
    await t.renew(await t.renew(t.first));
    await running.pop()?.close();
    const again = await startAt(t.path);
    expect((await createApp(again).renew(other)).status).toBe(400);
    expect(holdersIn(again.connections)).toEqual([]);
  });

  it("has the rest of its minute after a restart", async () => {
    const t = await connected();
    await t.renew(t.first);
    await running.pop()?.close();
    pass(59 * SECOND);
    const again = createApp(await startAt(t.path));
    expect((await again.renew(t.first)).status).toBe(200);
  });

  it.each([
    ["61 seconds", 61 * SECOND],
    ["20 days", 20 * 24 * HOUR],
  ])(
    "has no other minute after a restart: one of %s ends it",
    async (_age, age) => {
      const t = await connected();
      const mine = await t.renew(t.first);
      pass(age);
      await running.pop()?.close();
      const again = await startAt(t.path);
      const app = createApp(again);
      expect((await app.renew(t.first)).body.error).toBe("invalid_grant");
      expect(holdersIn(again.connections)).toEqual([]);
      expect((await app.renew(mine)).body.error).toBe("invalid_grant");
    },
  );
});

describe("whoever can write to the database, without the sealing key", () => {
  it("can't make a spent token good", async () => {
    const t = await connected();
    const other = await t.renew(t.first);
    await t.renew(await t.renew(t.first));
    t.t.database.run("UPDATE refresh_tokens SET spent = 0");
    expect((await t.app.renew(other)).body.error).toBe("invalid_grant");
  });

  it("can't hide which one a token replaced", async () => {
    const t = await connected();
    await t.renew(t.first);
    const other = await t.renew(t.first);
    t.t.database.run("UPDATE refresh_tokens SET replaces = NULL");
    expect((await t.app.renew(other)).body.error).toBe("invalid_grant");
  });
});
