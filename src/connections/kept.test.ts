// What is removed as time goes by. What goes with the people it is of is in
// enrollment/people-apps.test.ts.

import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { openDatabase } from "../storage/database.js";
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
import { CONNECTION_TABLES } from "./tables.js";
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
  const database = openDatabase(join(newDir(), "people.sqlite"), [
    CONNECTION_TABLES,
  ]);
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
