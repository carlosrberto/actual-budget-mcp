// What becomes of the apps someone connected, with what is done to them here.

import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { identityKey } from "../connections/holder.js";
import { openKept } from "../connections/kept.js";
import { connectionFor } from "../connections/storage.js";
import { lifetimesOf } from "../connections/terms.js";
import { type Database, openDatabase } from "../storage/database.js";
import { sealingKeysFrom } from "../storage/key-file.js";
import { createRowSealer } from "../storage/row-seal.js";
import { holdersIn, identityOf } from "../testing/connected-app.js";
import { tempDirs } from "../testing/temp-dir.js";
import { MIGRATIONS } from "./migrations.js";
import { createPeople } from "./people.js";
import { createSealer } from "./seal.js";

const newDir = tempDirs("abm-people-apps-");
const opened: Database[] = [];
afterEach(() => {
  for (const database of opened.splice(0)) database.close();
});

const RESOURCE = "https://mcp.example.com/mcp";
const BACK = "https://app.example.com/callback";
const WHO = {
  issuer: "https://auth.example.com",
  claim: "sub",
  identity: "subject-a",
};
const now = () => new Date("2027-01-01T10:00:00Z");

function enrolled() {
  const database = openDatabase(join(newDir(), "people.sqlite"), MIGRATIONS);
  opened.push(database);
  const keys = sealingKeysFrom(Buffer.alloc(32, 1).toString("base64url"));
  const { connections } = openKept({
    database,
    sealer: createRowSealer(keys),
    resource: RESOURCE,
    lifetimes: lifetimesOf({ tokenMinutes: 60, connectionDays: 180 }),
    now,
  });
  const people = createPeople({
    database,
    sealer: createSealer(keys, randomBytes),
    now,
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
  const connect = (connectionId: string, personId: string) => {
    connections.begin(
      connectionFor({
        id: connectionId,
        person: {
          id: personId,
          identity: identityKey(identityOf(`${personId}-at-provider`)),
        },
        app: {
          id: "https://app.example.com/client.json",
          name: "An app",
          returnAddresses: [BACK],
          secretHash: null,
        },
        returnAddress: BACK,
        resource: RESOURCE,
        at: now(),
      }),
    );
    connections.addToken(`token of ${connectionId}`, connectionId, null);
  };
  connect("theirs", id);
  connect("another's", "person-b");
  return { connections, people, id };
}

describe("the person who connected an app", () => {
  it.each(["disable", "leave", "remove"] as const)(
    "loses it with %s, at once, and no one else does",
    (how) => {
      const t = enrolled();
      expect(t.people[how](t.id)).toBe("ok");
      expect(holdersIn(t.connections)).toEqual(["person-b"]);
      expect(t.connections.findToken("token of theirs")).toBeNull();
    },
  );

  it("keeps it while they have a budget, and not without one", () => {
    const t = enrolled();
    t.people.removeBudget(t.id, "sync-a");
    t.people.setWrites(t.id, "sync-b", true);
    expect(t.connections.find("theirs")).not.toBeNull();
    t.people.removeBudget(t.id, "sync-b");
    expect(t.connections.find("theirs")).toBeNull();
  });

  it("doesn't get it back by being enabled again", () => {
    const t = enrolled();
    t.people.disable(t.id);
    t.people.enable(t.id);
    expect(t.connections.find("theirs")).toBeNull();
  });
});
