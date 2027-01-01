// The command's link on a real file that a server has open.

import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createAppRows } from "../connections/app-rows.js";
import { type RandomBytes, sealingKeysFrom } from "../storage/key-file.js";
import { BesideError } from "../storage/problems.js";
import { createRowSealer } from "../storage/row-seal.js";
import { keptPasskeysTests, keyLines } from "../testing/kept-passkeys.js";
import { makeAdminLink } from "./admin-link.js";
import { createPeople } from "./people.js";
import { createSealer } from "./seal.js";

const setup = keptPasskeysTests();

const settings = (databasePath: string, keys = keyLines(1)) => ({
  config: {
    databasePath,
    rowSealer: createRowSealer(sealingKeysFrom(keys)),
    sealerWith: (random: RandomBytes) =>
      createSealer(sealingKeysFrom(keys), random),
    passkeys: {
      id: "budgets.example.com",
      origin: "https://budgets.example.com",
      name: "A server",
    },
  },
  publicUrl: "https://mcp.example.com/mcp",
  browserUrl: "https://budgets.example.com/home",
});

function started() {
  const kept = setup();
  const people = createPeople({
    database: kept.database,
    sealer: createSealer(sealingKeysFrom(keyLines(1)), randomBytes),
    now: kept.now,
  });
  const make = (id?: string, keys?: string) =>
    makeAdminLink(settings(kept.path, keys), id, {
      random: randomBytes,
      now: kept.now,
    });
  const secretOf = (link: ReturnType<typeof make>) =>
    link.kind === "made" ? (link.address.split("#")[1] ?? "") : "";
  return { ...kept, people, make, secretOf };
}

describe("the command's link", () => {
  it("is the first admin's while there is none, where the page is", () => {
    const t = started();
    const link = t.make();
    expect(link).toEqual({
      kind: "made",
      admin: null,
      address: expect.stringMatching(
        /^https:\/\/budgets\.example\.com\/home\/enroll\/join#[\w-]{43}$/,
      ),
    });
    // The server, which has the file open, finds it.
    expect(t.links.open(t.secretOf(link))?.kind).toBe("first-admin");
  });

  it("is a new passkey for the one admin there is, and for no one else", () => {
    const t = started();
    const { personId: id } = t.accounts.addLocal("Alex", true);
    const sam = t.accounts.addLocal("Sam", false).personId;
    const link = t.make();
    expect(link).toMatchObject({ admin: { id, name: "Alex" } });
    expect(t.links.open(t.secretOf(link))).toMatchObject({
      kind: "admin-recovery",
      personId: id,
    });
    expect(t.make(id).kind).toBe("made");
    expect(t.make(sam)).toEqual({
      kind: "no-such-admin",
      admins: [{ id, name: "Alex" }],
    });
  });

  it("asks which, with several, and counts none who was stopped", () => {
    const t = started();
    const alex = t.accounts.addLocal("Alex", true);
    const kim = t.accounts.addLocal("Kim", true);
    const which = t.make();
    expect(which.kind).toBe("which");
    expect(which).toHaveProperty("admins.length", 2);
    expect(t.database.all("SELECT * FROM links")).toEqual([]);
    expect(t.make(kim.personId).kind).toBe("made");
    t.people.enroll(kim, {
      label: "Kim",
      serverUrl: "https://actual.example.test",
      syncId: "sync-a",
      credential: { apiKey: "actual_invented" },
    });
    t.people.disable(kim.personId);
    expect(t.make()).toMatchObject({ admin: { id: alex.personId } });
    expect(t.make(kim.personId).kind).toBe("no-such-admin");
  });

  it("isn't made with another key file, whatever it is that is sealed", () => {
    const withBudget = started();
    withBudget.people.enroll(
      { issuer: "https://auth.example.com", claim: "sub", identity: "a" },
      {
        label: "User A",
        serverUrl: "https://actual.example.test",
        syncId: "sync-a",
        credential: { apiKey: "actual_invented" },
      },
    );
    expect(withBudget.make(undefined, keyLines(2)).kind).toBe("other-key");

    const withApp = started();
    const added = (byte: number, id: string) =>
      createAppRows({
        database: withApp.database,
        sealer: createRowSealer(sealingKeysFrom(keyLines(byte))),
        now: withApp.now,
      }).add({
        id,
        name: "An app",
        returnAddresses: ["https://app.example.com/callback"],
        secretHash: null,
        addedBy: "u-none",
      });
    added(1, "app-1");
    expect(withApp.make(undefined, keyLines(2)).kind).toBe("other-key");
    // One whose key was lost long ago says nothing of the key of now.
    added(2, "app-2");
    expect(withApp.make(undefined, keyLines(2)).kind).toBe("made");
  });

  it("is made again where there is only one of another key file", () => {
    const t = started();
    t.make(undefined, keyLines(2));
    const link = t.make();
    expect(t.links.open(t.secretOf(link))?.kind).toBe("first-admin");
    expect(t.database.all("SELECT * FROM links")).toHaveLength(1);
  });

  it("isn't made with another key file, or without a database", () => {
    const t = started();
    t.accounts.addLocal("Alex", true);
    expect(t.make(undefined, keyLines(2))).toEqual({ kind: "other-key" });
    expect(t.database.all("SELECT * FROM links")).toEqual([]);
    expect(() =>
      makeAdminLink(settings(`${t.path}-none`), undefined, {
        random: randomBytes,
        now: t.now,
      }),
    ).toThrow(BesideError);
  });
});
