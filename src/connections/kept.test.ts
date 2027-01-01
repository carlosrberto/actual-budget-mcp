// What is removed as time goes by, and with the people it is of.

import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { openDatabase } from "../enrollment/database.js";
import { sealingKeysFrom } from "../enrollment/key-file.js";
import { createPeople } from "../enrollment/people.js";
import { createSealer } from "../enrollment/seal.js";
import {
  holdersIn,
  identityOf,
  PROVIDER,
  personAs,
  rowSealerOf,
} from "../testing/connected-app.js";
import { tempDirs } from "../testing/temp-dir.js";
import type { App } from "./apps.js";
import { type HolderDeps, identityKey } from "./holder.js";
import { type Kept, keepTidy, openKept, tidy } from "./kept.js";
import { connectionFor } from "./storage.js";
import { IDLE_S, lifetimesOf } from "./terms.js";

const newDir = tempDirs("abm-kept-");
const opened: Kept[] = [];
afterEach(() => {
  for (const { database } of opened.splice(0)) database.close();
});

const APP: App = {
  id: "https://app.example.com/client.json",
  name: "An app",
  returnAddresses: ["https://app.example.com/callback"],
  secretHash: null,
};
const RESOURCE = "https://mcp.example.com/mcp";

function setup() {
  let time = Date.parse("2027-01-01T10:00:00Z");
  const now = () => new Date(time);
  const database = openDatabase(join(newDir(), "people.sqlite"));
  const kept = openKept({
    database,
    sealer: rowSealerOf(1),
    resource: RESOURCE,
    lifetimes: lifetimesOf({ tokenMinutes: 60, connectionDays: 180 }),
    now,
  });
  opened.push(kept);
  const connect = (id: string, personId: string) => {
    kept.connections.begin(
      connectionFor({
        id,
        person: {
          id: personId,
          identity: identityKey(identityOf(`${personId}-at-provider`)),
        },
        app: APP,
        returnAddress: APP.returnAddresses[0] ?? "",
        resource: RESOURCE,
        at: now(),
      }),
    );
    kept.connections.addToken(`token of ${id}`, id, null);
  };
  return {
    ...kept,
    now,
    connect,
    count: (table: string) =>
      Number(database.get(`SELECT count(*) AS n FROM ${table}`)?.n),
    pass: (seconds: number) => {
      time += seconds * 1000;
    },
  };
}

/** Of people by id, each with an identity of their own. */
const holding = (byId: HolderDeps["people"]["byId"]): HolderDeps => ({
  provider: PROVIDER,
  people: {
    byId,
    find: ({ value }) => byId(String(value).replace("-at-provider", "")),
  },
});
const everyone = holding((id) => personAs(id));

describe("tidying", () => {
  it("removes what is over, its tokens with it, and a copy nobody needs", () => {
    const t = setup();
    t.connect("one", "person-a");
    t.appRows.keepCopy({ app: APP, readAt: 0 });
    t.pass(IDLE_S - 1);
    t.connect("two", "person-b");
    tidy(t, everyone);
    expect([t.count("connections"), t.count("app_documents")]).toEqual([2, 1]);
    t.pass(1);
    tidy(t, everyone);
    expect(holdersIn(t.connections)).toEqual(["person-b"]);
    expect([t.count("refresh_tokens"), t.count("app_documents")]).toEqual([
      1, 1,
    ]);
    t.connections.endAllOf("person-b");
    tidy(t, everyone);
    expect([t.count("refresh_tokens"), t.count("app_documents")]).toEqual([
      0, 0,
    ]);
  });

  it("ends those of who isn't here, and no one's who can't be told", () => {
    const t = setup();
    for (const id of ["gone", "away", "two", "refused", "renamed"]) {
      t.connect(id, id);
    }
    tidy(
      t,
      holding((id) => {
        if (id === "gone") return { kind: "none" };
        if (id === "two") return { kind: "several" };
        // The id is someone else's now.
        if (id === "renamed") return personAs(id, "another-at-provider");
        return id === "away"
          ? { kind: "unavailable", code: "x" }
          : { kind: "refused", code: "x" };
      }),
    );
    expect(holdersIn(t.connections)).toEqual(["away", "refused", "two"]);
  });

  it("keeps everyone's when the provider or the claim is another", () => {
    const t = setup();
    t.connect("one", "person-a");
    for (const wrong of [
      { issuer: "https://typo.example.com" },
      { claim: "x" },
    ]) {
      tidy(t, { ...everyone, provider: { ...PROVIDER, ...wrong } });
    }
    expect(holdersIn(t.connections)).toEqual(["person-a"]);
  });

  it("removes nothing for its age as it starts, when a clock may be wrong", () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const t = setup();
      t.connect("gone", "gone");
      t.connect("here", "here");
      const people = holding((id) =>
        id === "gone" ? { kind: "none" } : personAs(id),
      );
      const tenYears = 3650 * 24 * 3600;
      keepTidy(t, people, { write: () => undefined });
      expect(holdersIn(t.connections)).toEqual(["here"]);
      t.pass(tenYears);
      keepTidy(t, people, { write: () => undefined });
      expect(t.count("connections")).toBe(1);
      // The network sets it.
      t.pass(-tenYears);
      vi.advanceTimersByTime(3_600_000);
      expect(holdersIn(t.connections)).toEqual(["here"]);
      t.pass(IDLE_S);
      vi.advanceTimersByTime(3_600_000);
      expect(t.count("connections")).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("says so in the log when it can't, and stops nothing", () => {
    const t = setup();
    const logged: unknown[] = [];
    const people = holding(() => {
      throw new Error("a secret");
    });
    t.connect("one", "person-a");
    keepTidy(t, people, { write: (entry) => logged.push(entry) });
    expect(logged).toEqual([
      expect.objectContaining({ event: "connect", code: "not-tidied" }),
    ]);
  });
});

describe("the person who connected an app", () => {
  const WHO = {
    issuer: "https://auth.example.com",
    claim: "sub",
    identity: "subject-a",
  };

  function enrolled() {
    const t = setup();
    const keys = sealingKeysFrom(Buffer.alloc(32, 1).toString("base64url"));
    const people = createPeople({
      database: t.database,
      sealer: createSealer(keys, randomBytes),
      now: t.now,
    });
    const budget = (syncId: string, name: string) => ({
      label: "User A",
      serverUrl: "https://actual.example.test",
      syncId,
      name,
      firstName: "Home",
      credential: { apiKey: "actual_plain-key" },
    });
    people.enroll(WHO, budget("sync-a", "Home"));
    people.enroll(WHO, budget("sync-b", "Shop"));
    const id = people.find(WHO)?.id ?? "";
    t.connect("theirs", id);
    t.connect("another's", "person-b");
    return { ...t, enrolledPeople: people, id };
  }

  it.each(["disable", "leave", "remove"] as const)(
    "loses it with %s, at once, and no one else does",
    (how) => {
      const t = enrolled();
      expect(t.enrolledPeople[how](t.id)).toBe("ok");
      expect(holdersIn(t.connections)).toEqual(["person-b"]);
      expect(t.connections.findToken("token of theirs")).toBeNull();
    },
  );

  it("keeps it while they have a budget, and not without one", () => {
    const t = enrolled();
    t.enrolledPeople.removeBudget(t.id, "sync-a");
    t.enrolledPeople.setWrites(t.id, "sync-b", true);
    expect(t.connections.find("theirs")).not.toBeNull();
    t.enrolledPeople.removeBudget(t.id, "sync-b");
    expect(t.connections.find("theirs")).toBeNull();
  });

  it("doesn't get it back by being enabled again", () => {
    const t = enrolled();
    t.enrolledPeople.disable(t.id);
    t.enrolledPeople.enable(t.id);
    expect(t.connections.find("theirs")).toBeNull();
  });
});
