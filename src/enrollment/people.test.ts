// The enrolled people, on a real file: who is found, what each change does
// to the row, and what someone who can write to the file, but has no
// sealing key, can't do.

import { randomBytes } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { tempDirs } from "../testing/temp-dir.js";
import { backupDatabase, type Database, openDatabase } from "./database.js";
import { sealingKeysFrom } from "./key-file.js";
import {
  createPeople,
  credentialOf,
  type Enrollment,
  personId,
  type Who,
} from "./people.js";
import { createSealer, type Sealer } from "./seal.js";

const line = (byte: number) => Buffer.alloc(32, byte).toString("base64url");
const sealerOf = (...bytes: number[]) =>
  createSealer(sealingKeysFrom(bytes.map(line).join("\n")), randomBytes);

const ISSUER = "https://id.example.test";
const who = (identity: string): Who => ({
  issuer: ISSUER,
  claim: "sub",
  identity,
});
const A = who("subject-a");
const B = who("subject-b");
const ID_A = personId(A);
const ID_B = personId(B);

const enrollment = (more: Partial<Enrollment> = {}): Enrollment => ({
  label: "User A",
  serverUrl: "https://actual.example.test",
  syncId: "sync-a",
  credential: {
    apiKey: "actual_plain-key-a",
    encryptionPassword: "plain password a",
  },
  ...more,
});
const ENROLLMENT_B = enrollment({
  label: "User B",
  syncId: "sync-b",
  credential: { apiKey: "actual_plain-key-b" },
});

const newDir = tempDirs("abm-people-");
const open: Database[] = [];
afterEach(() => {
  for (const database of open.splice(0)) database.close();
});

const START = Date.parse("2026-12-22T10:00:00Z");

function setup(
  path = join(newDir(), "people.sqlite"),
  sealer: Sealer = sealerOf(1),
) {
  const database = openDatabase(path);
  open.push(database);
  let time = START;
  const people = createPeople({ database, sealer, now: () => new Date(time) });
  return {
    path,
    database,
    sealer,
    people,
    pass: (ms: number) => {
      time += ms;
    },
    /** The credential of someone, as their worker would be given it. */
    credential: (id: string) => {
      const person = people.byId(id);
      return person === null ? undefined : credentialOf(person, sealer);
    },
    /** What someone with the file, and no key, can do. */
    tamper: (set: string, id = ID_A) =>
      database.run(`UPDATE people SET ${set} WHERE id = :id`, { id }),
  };
}

/** With user A and user B enrolled. */
function enrolled(...args: Parameters<typeof setup>) {
  const fixture = setup(...args);
  expect(fixture.people.enroll(A, enrollment())).toBe("ok");
  expect(fixture.people.enroll(B, ENROLLMENT_B)).toBe("ok");
  return fixture;
}

describe("a person's id", () => {
  it("is theirs each time, says nothing of them, and is nobody else's", () => {
    expect(ID_A).toMatch(/^u-[0-9a-f]{16}$/);
    expect(personId({ ...A })).toBe(ID_A);
    const others = [
      B,
      { ...A, issuer: `${ISSUER}/` },
      { ...A, claim: "email" },
      // The same letters, split elsewhere.
      { ...A, claim: "subs", identity: "ubject-a" },
    ].map(personId);
    expect(new Set([ID_A, ...others]).size).toBe(5);
  });
});

describe("enrolling", () => {
  it("adds a row found by all of who they are, with writes off", () => {
    const { people, credential } = enrolled();
    expect(people.find(A)).toMatchObject({
      ...A,
      id: ID_A,
      label: "User A",
      serverUrl: "https://actual.example.test",
      stored: { syncId: "sync-a" },
      writes: false,
      disabled: false,
      revision: START,
      createdAt: "2026-12-22T10:00:00.000Z",
      changedAt: "2026-12-22T10:00:00.000Z",
    });
    expect(people.byId(ID_A)).toEqual(people.find(A));
    expect(
      people
        .all()
        .map(({ id }) => id)
        .sort(),
    ).toEqual([ID_A, ID_B].sort());
    expect(credential(ID_A)).toEqual(enrollment().credential);
    expect(credential(ID_B)).toEqual(ENROLLMENT_B.credential);
  });

  it.each([
    { ...A, issuer: "https://other.example.test" },
    { ...A, claim: "email" },
    { ...A, identity: "Subject-a" },
    { ...A, identity: "subject-a " },
    { ...A, identity: "" },
    { ...A, identity: "%" },
  ])("is of nobody else: %j", (other) => {
    const { people } = enrolled();
    expect(people.find(other)).toBeNull();
  });

  it("again replaces the key and the budget, and is one revision more", () => {
    const { people, credential, pass } = enrolled();
    pass(5000);
    const credentialNow = { apiKey: "actual_plain-key-new" };
    const next = enrollment({ syncId: "sync-c", credential: credentialNow });
    expect(people.enroll(A, next)).toBe("ok");
    expect(people.find(A)).toMatchObject({
      stored: { syncId: "sync-c" },
      revision: START + 1,
      createdAt: "2026-12-22T10:00:00.000Z",
      changedAt: "2026-12-22T10:00:05.000Z",
    });
    expect(credential(ID_A)).toEqual(credentialNow);
    expect(people.byId(ID_B)?.revision).toBe(START);
  });

  it.each<[string, boolean, Partial<Enrollment>, boolean]>([
    ["on for a new key", true, { credential: { apiKey: "actual_x" } }, true],
    ["off for another budget", true, { syncId: "sync-c" }, false],
    [
      "off for another server",
      true,
      { serverUrl: "https://else.example.test" },
      false,
    ],
    ["off if they were", false, { credential: { apiKey: "actual_x" } }, false],
  ])("again leaves writes %s", (_, before, more, after) => {
    const { people } = enrolled();
    people.setWrites(ID_A, before);
    expect(people.enroll(A, enrollment(more))).toBe("ok");
    expect(people.find(A)?.writes).toBe(after);
  });

  it("after leaving is anew: writes off, and a revision never had before", () => {
    const { people, pass } = enrolled();
    people.setWrites(ID_A, true);
    const before = people.find(A)?.revision ?? 0;
    expect(people.leave(ID_A)).toBe("ok");
    expect(people.find(A)).toBeNull();
    pass(1000);
    people.enroll(A, enrollment());
    expect(people.find(A)).toMatchObject({ id: ID_A, writes: false });
    expect(people.find(A)?.revision).toBeGreaterThan(before);
  });
});

describe("a change", () => {
  it("turns writes on and off, sealing the credential again", () => {
    const { people, credential } = enrolled();
    for (const [nth, writes] of [true, false].entries()) {
      expect(people.setWrites(ID_A, writes)).toBe("ok");
      expect(people.byId(ID_A)).toMatchObject({
        writes,
        revision: START + nth + 1,
      });
      expect(credential(ID_A)).toEqual(enrollment().credential);
    }
    expect(people.byId(ID_B)).toMatchObject({ writes: false, revision: START });
  });

  it("disables and enables, as revisions", () => {
    const { people } = enrolled();
    expect(people.disable(ID_A)).toBe("ok");
    expect(people.byId(ID_A)).toMatchObject({
      disabled: true,
      revision: START + 1,
    });
    // They can't undo it by enrolling again.
    const before = people.byId(ID_A);
    expect(people.enroll(A, enrollment({ syncId: "sync-c" }))).toBe("disabled");
    expect(people.byId(ID_A)).toEqual(before);
    expect(people.enable(ID_A)).toBe("ok");
    expect(people.byId(ID_A)).toMatchObject({
      disabled: false,
      revision: START + 2,
    });
  });

  it("lets someone disabled take their key away, and stay disabled", () => {
    const { people } = enrolled();
    people.setWrites(ID_A, true);
    people.disable(ID_A);
    expect(people.leave(ID_A)).toBe("ok");
    expect(people.byId(ID_A)).toMatchObject({
      stored: null,
      writes: false,
      disabled: true,
    });
    expect(people.enroll(A, enrollment())).toBe("disabled");
    expect(people.setWrites(ID_A, true)).toBe("disabled");
    // Enabled, they have nothing here; they may enroll as anyone new.
    expect(people.enable(ID_A)).toBe("ok");
    expect(people.byId(ID_A)).toBeNull();
    expect(people.enroll(A, enrollment())).toBe("ok");
  });

  it("removes whoever an admin says, disabled or not", () => {
    const { people } = enrolled();
    people.disable(ID_A);
    expect(people.remove(ID_A)).toBe("ok");
    expect(people.all().map(({ id }) => id)).toEqual([ID_B]);
  });

  it("of the name shown isn't one that stops a worker", () => {
    const { people } = enrolled();
    people.relabel(ID_A, "Another name");
    expect(people.byId(ID_A)).toMatchObject({
      label: "Another name",
      revision: START,
    });
    expect(people.byId(ID_B)?.label).toBe("User B");
  });

  it("of nobody is said to be so", () => {
    const { people } = enrolled();
    const id = "u-0000000000000000";
    expect([
      people.setWrites(id, true),
      people.disable(id),
      people.enable(id),
      people.leave(id),
      people.remove(id),
    ]).toEqual(Array(5).fill("no-such-person"));
    expect(people.all()).toHaveLength(2);
  });
});

describe("someone who can write to the file, without the sealing key", () => {
  it.each([
    ["id", "id = 'u-0000000000000000'", "u-0000000000000000"],
    ["issuer", "issuer = 'https://evil.example.test'"],
    ["claim", "claim = 'email'"],
    ["identity", "identity = 'attacker'"],
    ["server", "server_url = 'https://evil.example.test'"],
    ["budget", "sync_id = 'sync-b'"],
    ["writes", "writes = 1"],
    ["sealing key's name", "key_id = '0000000000000000'"],
    ["sealed value", "sealed = zeroblob(length(sealed))"],
  ])("can't change the %s", (_, set, id = ID_A) => {
    const { credential, tamper } = enrolled();
    expect(credential(ID_A)).not.toBeNull();
    expect(tamper(set)).toBe(1);
    expect(credential(id)).toBeNull();
    // The others are served all the same.
    expect(credential(ID_B)).toEqual(ENROLLMENT_B.credential);
  });

  it("can't use another person's key as their own", () => {
    const { credential, tamper } = enrolled();
    const from = (column: string) =>
      `(SELECT ${column} FROM people WHERE id = '${ID_B}')`;
    tamper(`sealed = ${from("sealed")}`);
    expect(credential(ID_A)).toBeNull();
    // Nor with everything that isn't who they are.
    tamper(`sync_id = ${from("sync_id")}, writes = ${from("writes")}`);
    expect(credential(ID_A)).toBeNull();
  });

  it("can't have a change made here make good what they changed", () => {
    const { people, tamper, credential } = enrolled();
    tamper("writes = 1");
    expect(people.setWrites(ID_A, true)).toBe("seal-broken");
    expect(credential(ID_A)).toBeNull();
    // Neither by the person's pasting a key again for the same budget.
    expect(people.enroll(A, enrollment())).toBe("ok");
    expect(people.find(A)?.writes).toBe(false);
    expect(credential(ID_A)).toEqual(enrollment().credential);
  });

  it("can't give a person's row another's id, to be enrolled over", () => {
    const { people, tamper } = enrolled();
    tamper("id = 'u-0000000000000000'");
    expect(people.enroll(A, enrollment())).toBe("seal-broken");
  });
});

it("keeps nobody whose id the database would change", () => {
  const { people } = setup();
  expect(() => people.enroll(who("half\ud800"), enrollment())).toThrow();
  expect(people.all()).toEqual([]);
});

describe("a new sealing key", () => {
  it("seals everyone's again, and then the old one can go", () => {
    const { path, database, people } = enrolled();
    people.setWrites(ID_A, true);
    database.close();
    const both = setup(path, sealerOf(2, 1));
    expect(both.credential(ID_A)).toEqual(enrollment().credential);
    expect(both.people.resealAll()).toEqual([]);
    expect(both.people.byId(ID_A)).toMatchObject({
      revision: START + 2,
      // Not a change of theirs.
      changedAt: "2026-12-22T10:00:00.000Z",
    });
    // Once done, nothing is left to do.
    both.people.resealAll();
    expect(both.people.byId(ID_A)?.revision).toBe(START + 2);
    both.database.close();
    const after = setup(path, sealerOf(2));
    expect(after.credential(ID_A)).toEqual(enrollment().credential);
    expect(after.credential(ID_B)).toEqual(ENROLLMENT_B.credential);
  });

  it("leaves a row that doesn't open as it is, and says whose", () => {
    const { path, database, tamper } = enrolled();
    tamper("writes = 1");
    database.close();
    const both = setup(path, sealerOf(2, 1));
    const before = both.people.byId(ID_A);
    expect(both.people.resealAll()).toEqual([ID_A]);
    expect(both.people.byId(ID_A)).toEqual(before);
    expect(both.credential(ID_B)).toEqual(ENROLLMENT_B.credential);
  });

  it("is all or nothing", () => {
    const { path, database } = enrolled();
    database.close();
    const sealer = sealerOf(2, 1);
    let left = 1;
    const failing: Sealer = {
      ...sealer,
      seal: (...args) => {
        if (left === 0) throw new Error("out of memory");
        left -= 1;
        return sealer.seal(...args);
      },
    };
    const both = setup(path, failing);
    expect(() => both.people.resealAll()).toThrow("out of memory");
    const [old] = sealingKeysFrom(line(1));
    expect(both.people.all().map(({ stored }) => stored?.sealed.keyId)).toEqual(
      [old.id, old.id],
    );
  });
});

describe("what is on the disk", () => {
  /** Whether any file of a folder has these bytes. */
  const inFolder = (dir: string, bytes: Uint8Array) =>
    readdirSync(dir).some((name) =>
      readFileSync(join(dir, name)).includes(bytes),
    );
  const SECRETS = ["actual_plain-key", "plain password", line(1)].map((text) =>
    Buffer.from(text),
  );

  it("has no key as it is, nor does a backup; nor a trace of who left", async () => {
    const { path, people } = enrolled();
    const copy = join(newDir(), "copy.sqlite");
    await backupDatabase(path, copy);
    for (const dir of [dirname(path), dirname(copy)]) {
      // The search works: what isn't secret is found.
      expect(inFolder(dir, Buffer.from("subject-a"))).toBe(true);
      for (const secret of SECRETS) expect(inFolder(dir, secret)).toBe(false);
    }
    const sealed = people.byId(ID_A)?.stored?.sealed.bytes;
    if (sealed === undefined) throw new Error("nothing sealed");
    expect(inFolder(dirname(path), sealed)).toBe(true);
    people.remove(ID_A);
    expect(inFolder(dirname(path), sealed)).toBe(false);
    expect(inFolder(dirname(path), Buffer.from("subject-a"))).toBe(false);
    expect(inFolder(dirname(path), Buffer.from("subject-b"))).toBe(true);
  });
});
