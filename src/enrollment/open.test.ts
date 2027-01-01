// The enrolled people as the server starts with them, and as the directory
// finds them: who is served, who is refused and why, and what refuses to
// start or is only warned of.

import { randomBytes } from "node:crypto";
import { copyFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { OidcAuthConfig } from "../auth/oidc-config.js";
import type { LogEntry } from "../log/index.js";
import type { Found } from "../principals/directory.js";
import type { PrincipalMap } from "../principals/map.js";
import { openDatabase } from "../storage/database.js";
import { type RandomBytes, sealingKeysFrom } from "../storage/key-file.js";
import { createRowSealer } from "../storage/row-seal.js";
import { somePasskey } from "../testing/kept-passkeys.js";
import { tempDirs } from "../testing/temp-dir.js";
import { ConfigError } from "../variables.js";
import type { EnrollConfig } from "./config.js";
import { MIGRATIONS } from "./migrations.js";
import { type Enrolled, openEnrolled } from "./open.js";
import { personId, type Who } from "./people.js";
import { createSealer } from "./seal.js";
import { ENROLL_ENV } from "./variables.js";

const SERVER = "https://actual.example.test";
const AUTH: OidcAuthConfig = {
  mode: "oidc",
  issuer: "https://id.example.test",
  publicUrl: "https://mcp.example.com/mcp",
  audiences: ["mcp-client"],
  claim: ["up", "id"],
  scopes: ["openid"],
};
const who = (identity: string): Who => ({
  issuer: AUTH.issuer,
  claim: "/up/id",
  identity,
});
const A = who("subject-a");
const B = who("subject-b");
const ID_A = personId(A);
const PLAIN = "actual_plain-key-a";

const sealerWith = (...bytes: number[]) => {
  const keys = sealingKeysFrom(
    bytes
      .map((byte) => Buffer.alloc(32, byte).toString("base64url"))
      .join("\n"),
  );
  return {
    sealerWith: (random: RandomBytes) => createSealer(keys, random),
    rowSealer: createRowSealer(keys),
  };
};

const newDir = tempDirs("abm-open-");
const open: Enrolled[] = [];
afterEach(() => {
  for (const enrolled of open.splice(0)) enrolled.close();
});

function setup(
  path = join(newDir(), "people.sqlite"),
  change: Partial<EnrollConfig> = {},
  file: PrincipalMap = { principals: [] },
) {
  const logged: LogEntry[] = [];
  const enrolled = openEnrolled(
    {
      databasePath: path,
      ...sealerWith(1),
      serverUrl: SERVER,
      client: { id: "the-page" },
      scopes: ["openid"],
      rule: { claim: ["groups"], allowed: ["a"], admins: ["b"] },
      details: [],
      ...change,
    },
    AUTH,
    file,
    {
      log: { write: (entry) => logged.push(entry) },
      now: () => new Date("2026-12-22T10:00:00Z"),
      random: randomBytes,
    },
  );
  open.push(enrolled);
  return { path, logged, ...enrolled };
}

const ENROLLMENT = {
  label: "User A",
  serverUrl: SERVER,
  syncId: "sync-a",
  credential: { apiKey: PLAIN, encryptionPassword: "plain password" },
};

/** User A enrolled, and the database closed. */
function withUserA(): string {
  const { path, people, close } = setup();
  people.enroll(A, ENROLLMENT);
  close();
  return path;
}

function tamper(path: string, sql: string): void {
  const database = openDatabase(path, MIGRATIONS);
  database.run(sql);
  database.close();
}

const asking = ({ issuer, claim, identity }: Who) => ({
  issuer,
  claim,
  value: identity,
});

const personIn = (found: Found) => {
  if (found.kind !== "person") throw new Error(`it was ${found.kind}`);
  return found.person;
};
/** Someone who enrolled has one budget, without a name. */
const budgetIn = (found: Found) => {
  const [budget, ...others] = personIn(found).budgets;
  if (budget?.name !== null || others.length > 0) throw new Error("not one");
  return budget;
};

describe("an enrolled person", () => {
  it("is found by who they are and by id, with their worker's spec", () => {
    const { list, people, logged } = setup();
    people.enroll(A, ENROLLMENT);
    expect(personIn(list.find(asking(A))).id).toBe(ID_A);
    const budget = budgetIn(list.find(asking(A)));
    expect(budget.writes).toBe(false);
    expect(budgetIn(list.byId(ID_A)).stamp).toBe(budget.stamp);
    expect(budget.workerSpec()).toEqual({
      serverUrl: SERVER,
      syncId: "sync-a",
      apiKey: { value: PLAIN },
      encryptionPassword: { value: "plain password" },
    });
    expect(list.find(asking(B))).toEqual({ kind: "none" });
    expect(list.byId("user-a")).toEqual({ kind: "none" });
    expect(logged).toEqual([]);
  });

  it("is never matched by a list of values, even of theirs alone", () => {
    const { list, people } = setup();
    people.enroll(A, ENROLLMENT);
    expect(list.find({ ...asking(A), value: ["subject-a"] })).toEqual({
      kind: "none",
    });
  });

  it("is as they are at each question", () => {
    const { list, people } = setup();
    people.enroll(A, ENROLLMENT);
    const before = budgetIn(list.byId(ID_A)).stamp;
    people.setWrites(ID_A, "sync-a", true);
    const after = budgetIn(list.byId(ID_A));
    expect(after.writes).toBe(true);
    expect(after.stamp).not.toBe(before);
    // Stopped and let back in is another, though nothing sealed changed.
    people.disable(ID_A);
    people.enable(ID_A);
    expect(budgetIn(list.byId(ID_A)).stamp).not.toBe(after.stamp);
    people.disable(ID_A);
    const disabled = { kind: "refused", code: "person-disabled" };
    expect(list.find(asking(A))).toEqual(disabled);
    people.leave(ID_A);
    expect(list.byId(ID_A)).toEqual(disabled);
    people.remove(ID_A);
    expect(list.byId(ID_A)).toEqual({ kind: "none" });
  });

  it("whose row was changed gets no worker, and is named in the log", () => {
    const path = withUserA();
    tamper(path, "UPDATE budgets SET writes = 1");
    const { list, logged } = setup(path);
    const budget = budgetIn(list.byId(ID_A));
    expect(() => budget.workerSpec()).toThrow(
      expect.objectContaining({ code: "credential-unreadable" }),
    );
    expect(logged).toEqual([
      expect.objectContaining({
        event: "enroll",
        outcome: "failed",
        code: "seal-broken",
        principal: ID_A,
      }),
    ]);
    expect(JSON.stringify(logged)).not.toMatch(/subject-a|sync-a|plain/);
  });

  it("can't be told while the database can't be read", () => {
    const { list, close } = setup();
    close();
    const unavailable = { kind: "unavailable", code: "enrollment-unreadable" };
    expect(list.find(asking(A))).toEqual(unavailable);
    expect(list.byId(ID_A)).toEqual(unavailable);
  });
});

describe("the start", () => {
  const refusal = (...args: Parameters<typeof setup>): string => {
    try {
      setup(...args);
    } catch (thrown) {
      if (thrown instanceof ConfigError) return thrown.message;
      throw thrown;
    }
    throw new Error("expected a refusal");
  };

  it("is fine with nobody enrolled", () => {
    expect(setup().logged).toEqual([]);
  });

  it("says once that it updated a database 0.7.0 made, which that version now refuses", () => {
    const released = new URL("../testing/released/", import.meta.url).pathname;
    const path = join(newDir(), "people.sqlite");
    copyFileSync(join(released, "people-0.7.0.sqlite"), path);
    const keys = sealingKeysFrom(
      readFileSync(join(released, "sealing-key"), "utf8"),
    );
    const change = {
      sealerWith: (random: RandomBytes) => createSealer(keys, random),
      serverUrl: "https://actual.example.com",
    };
    const first = setup(path, change);
    const updated = first.logged.filter(
      ({ code }) => code === "database-updated",
    );
    expect(updated).toEqual([
      {
        level: "info",
        event: "start",
        code: "database-updated",
        message: expect.stringMatching(
          /from version 1 to 5 .*An older version of this server refuses it now: to go back to one, restore a backup made before\.$/,
        ),
      },
    ]);
    // No path, no name: the version numbers only.
    expect(updated[0]?.message).not.toContain(path);
    first.close();
    expect(setup(path, change).logged.map(({ code }) => code)).not.toContain(
      "database-updated",
    );
  });

  it("refuses a database another server has, naming the variable", () => {
    const { path } = setup();
    expect(refusal(path)).toMatch(
      new RegExp(`^${ENROLL_ENV.database} is wrong. Another server has`),
    );
  });

  it("refuses a key file without a key that sealed someone's, and frees the database", () => {
    const path = withUserA();
    expect(refusal(path, sealerWith(2))).toMatch(
      new RegExp(`^${ENROLL_ENV.keyFile} is wrong. .*1 of the people`),
    );
    expect(personIn(setup(path).list.byId(ID_A)).id).toBe(ID_A);
  });

  it("seals everyone's again with a new first key, so the old can go", () => {
    const path = withUserA();
    setup(path, sealerWith(2, 1)).close();
    const { list, logged } = setup(path, sealerWith(2));
    expect(budgetIn(list.byId(ID_A)).workerSpec().apiKey).toEqual({
      value: PLAIN,
    });
    expect(logged).toEqual([]);
  });

  it("warns of a row the old key doesn't open, and serves the others", () => {
    const path = withUserA();
    const first = setup(path);
    first.people.enroll(B, ENROLLMENT);
    first.close();
    tamper(
      path,
      `UPDATE budgets SET sync_id = 'x' WHERE person_id = '${ID_A}'`,
    );
    const { list, logged } = setup(path, sealerWith(2, 1));
    expect(logged).toEqual([
      expect.objectContaining({ code: "seal-broken", principal: ID_A }),
    ]);
    expect(budgetIn(list.find(asking(B))).workerSpec().syncId).toBe("sync-a");
  });

  describe("with passkeys", () => {
    const PASSKEYS = {
      passkeys: {
        id: "mcp.example.com",
        origin: "https://mcp.example.com",
        name: "This server",
      },
    };
    /** One account with a passkey, and the database closed. */
    const withAccount = () => {
      const { path, passkeys, close } = setup(undefined, PASSKEYS);
      const account = passkeys?.accounts.addLocal("Alex", true);
      if (account === undefined) throw new Error("no accounts");
      passkeys?.accounts.addPasskey(somePasskey(account.personId));
      close();
      return { path, id: account.personId };
    };

    it("has accounts, and none where people sign in at a provider", () => {
      const { path, id } = withAccount();
      const off = setup(path);
      expect(off.passkeys).toBeNull();
      expect(off.logged).toEqual([]);
      off.close();
      const { passkeys, logged } = setup(path, PASSKEYS);
      expect(passkeys?.accounts.byId(id)?.name).toBe("Alex");
      expect(logged).toEqual([]);
    });

    it("refuses while someone of a provider's would have no way in", () => {
      const path = withUserA();
      const message = refusal(path, PASSKEYS);
      expect(message).toMatch(
        new RegExp(`^${ENROLL_ENV.signIn} can't be passkeys yet: 1 of`),
      );
      // Nothing is lost by it: the provider's settings back, they are there.
      const { list, people, close } = setup(path);
      expect(personIn(list.byId(ID_A)).id).toBe(ID_A);
      people.remove(ID_A);
      close();
      expect(setup(path, PASSKEYS).logged).toEqual([]);
    });

    it("seals the accounts again whatever people sign in with", () => {
      const { path, id } = withAccount();
      // The provider's settings are back while the key changes.
      setup(path, sealerWith(2, 1)).close();
      const after = setup(path, { ...PASSKEYS, ...sealerWith(2) });
      expect(after.passkeys?.accounts.passkeysOf(id)).toHaveLength(1);
      expect(after.logged).toEqual([]);
    });

    it("starts though the first admin's link has another key, and removes it", () => {
      const { path, passkeys, close } = setup(undefined, PASSKEYS);
      passkeys?.links.make({ kind: "first-admin" });
      close();
      const after = setup(path, { ...PASSKEYS, ...sealerWith(2) });
      expect(after.logged).toEqual([
        expect.objectContaining({
          level: "warn",
          code: "first-admin-link-removed",
        }),
      ]);
      after.close();
      expect(setup(path, { ...PASSKEYS, ...sealerWith(2) }).logged).toEqual([]);
    });

    it("removes no link when it is the key file that is wrong", () => {
      const { path, passkeys, close } = setup(undefined, PASSKEYS);
      passkeys?.accounts.addLocal("Sam", false);
      const secret = passkeys?.links.make({ kind: "first-admin" }).secret ?? "";
      close();
      refusal(path, { ...PASSKEYS, ...sealerWith(2) });
      const { passkeys: still } = setup(path, PASSKEYS);
      expect(still?.links.open(secret)?.kind).toBe("first-admin");
    });

    it("refuses a key file without the accounts' key", () => {
      const { path } = withAccount();
      expect(refusal(path, { ...PASSKEYS, ...sealerWith(2) })).toMatch(
        new RegExp(`^${ENROLL_ENV.keyFile} is wrong. .*accounts of users`),
      );
    });

    it("warns of passkeys made for another address, and of changed rows", () => {
      const { path } = withAccount();
      const moved = { ...PASSKEYS.passkeys, id: "new.example.com" };
      const first = setup(path, { passkeys: moved });
      expect(first.logged).toEqual([
        expect.objectContaining({
          code: "passkeys-of-another-address",
          count: 1,
        }),
      ]);
      first.close();
      tamper(path, "UPDATE accounts SET is_admin = 0");
      const { logged } = setup(path, { ...PASSKEYS, ...sealerWith(2, 1) });
      expect(logged).toEqual([
        expect.objectContaining({ code: "account-seal-broken", count: 1 }),
      ]);
    });
  });

  it("refuses, and says how many, whose key was for another Actual server", () => {
    const path = withUserA();
    const { list, logged } = setup(path, {
      serverUrl: "https://new.example.test",
    });
    expect(list.find(asking(A))).toEqual({
      kind: "refused",
      code: "server-changed",
    });
    expect(logged).toEqual([
      expect.objectContaining({
        level: "warn",
        code: "server-changed",
        count: 1,
      }),
    ]);
  });

  it("warns of someone who is in the principals file too, with both ids", () => {
    const path = withUserA();
    const inFile = (id: string, oidcIdentity?: string) => ({
      id,
      budgets: [
        {
          name: null,
          serverUrl: SERVER,
          syncId: "sync",
          apiKey: { file: "/x" },
          writes: false,
        },
      ],
      ...(oidcIdentity === undefined ? {} : { oidcIdentity }),
    });
    const { logged } = setup(
      path,
      {},
      {
        principals: [
          inFile("user-a", "subject-a"),
          inFile("user-c", "subject-c"),
          inFile("user-d"),
        ],
      },
    );
    expect(logged).toEqual([
      expect.objectContaining({
        level: "warn",
        code: "in-file-and-database",
        principal: "user-a",
        ids: [ID_A],
      }),
    ]);
  });
});
