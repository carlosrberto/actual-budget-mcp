// The enrolled people and their budgets, on a real file: who is found, what
// each change does to the rows, and what someone who can write to the file,
// but has no sealing key, can't do.

import { randomBytes } from "node:crypto";
import { copyFileSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  backupDatabase,
  type Database,
  openDatabase,
} from "../storage/database.js";
import { sealingKeysFrom } from "../storage/key-file.js";
import { tempDirs } from "../testing/temp-dir.js";
import { MIGRATIONS } from "./migrations.js";
import {
  budgetOf,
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
/** A second budget for user A, named, as the page adds one. */
const SHOP = enrollment({
  syncId: "sync-shop",
  name: "Shop",
  firstName: "Home",
  credential: { apiKey: "actual_plain-key-shop" },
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
  const database = openDatabase(path, MIGRATIONS);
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
    /** The credential of someone's budget, as its worker would be given it. */
    credential: (id: string, syncId = id === ID_B ? "sync-b" : "sync-a") => {
      const person = people.byId(id);
      const budget = person === null ? undefined : budgetOf(person, syncId);
      return person === null || budget === undefined
        ? undefined
        : credentialOf(person, budget, sealer);
    },
    budget: (id: string, syncId: string) => {
      const person = people.byId(id);
      return person === null ? undefined : budgetOf(person, syncId);
    },
    /** What someone with the file, and no key, can do. */
    tamper: (set: string, id = ID_A, table = "budgets") =>
      database.run(
        `UPDATE ${table} SET ${set} WHERE ${table === "budgets" ? "person_id" : "id"} = :id`,
        { id },
      ),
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
  it("adds a row found by all of who they are, with a budget without a name, writes off", () => {
    const { people, credential } = enrolled();
    expect(people.find(A)).toMatchObject({
      ...A,
      id: ID_A,
      label: "User A",
      budgets: [
        {
          syncId: "sync-a",
          name: null,
          serverUrl: "https://actual.example.test",
          writes: false,
          revision: START,
          createdAt: "2026-12-22T10:00:00.000Z",
        },
      ],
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

  it("keeps a name given with the first budget", () => {
    const { people } = setup();
    expect(people.enroll(A, enrollment({ name: "Home" }))).toBe("ok");
    expect(people.find(A)?.budgets[0]?.name).toBe("Home");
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

  it("with a budget they have gives it the key, as one revision more of it", () => {
    const { people, credential, pass } = enrolled();
    pass(5000);
    const credentialNow = { apiKey: "actual_plain-key-new" };
    expect(people.enroll(A, enrollment({ credential: credentialNow }))).toBe(
      "ok",
    );
    expect(people.find(A)).toMatchObject({
      budgets: [
        {
          syncId: "sync-a",
          revision: START + 1,
          createdAt: "2026-12-22T10:00:00.000Z",
          changedAt: "2026-12-22T10:00:05.000Z",
        },
      ],
      revision: START + 1,
    });
    expect(credential(ID_A)).toEqual(credentialNow);
    expect(people.byId(ID_B)?.revision).toBe(START);
  });

  it.each<[string, boolean, Partial<Enrollment>, boolean]>([
    ["on for a new key", true, { credential: { apiKey: "actual_x" } }, true],
    [
      "off for another server",
      true,
      { serverUrl: "https://else.example.test" },
      false,
    ],
    ["off if they were", false, { credential: { apiKey: "actual_x" } }, false],
  ])("again leaves writes %s", (_, before, more, after) => {
    const { people, budget } = enrolled();
    people.setWrites(ID_A, "sync-a", before);
    expect(people.enroll(A, enrollment(more))).toBe("ok");
    expect(budget(ID_A, "sync-a")?.writes).toBe(after);
  });

  it("has another budget in place of their one at another server, as 0.7.0 did", () => {
    const { people } = enrolled();
    people.setWrites(ID_A, "sync-a", true);
    const moved = { serverUrl: "https://else.example.test" };
    // Picked at the server now, it takes the place, with writes off.
    expect(people.enroll(A, enrollment({ ...moved, syncId: "sync-new" }))).toBe(
      "ok",
    );
    expect(people.byId(ID_A)?.budgets).toMatchObject([
      { syncId: "sync-new", ...moved, name: null, writes: false },
    ]);
    // At the same server, another is added beside it, which needs names.
    expect(
      people.enroll(A, enrollment({ ...moved, syncId: "sync-more" })),
    ).toBe("needs-name");
  });

  it("adds beside their budgets, one at another server among them, never in its place", () => {
    const { people, database } = enrolled();
    expect(people.enroll(A, SHOP)).toBe("ok");
    database.run(
      "UPDATE budgets SET server_url = 'https://old.example.test' WHERE sync_id = 'sync-a'",
    );
    expect(people.enroll(A, enrollment({ syncId: "sync-third" }))).toBe(
      "needs-name",
    );
    expect(
      people.enroll(A, enrollment({ syncId: "sync-third", name: "Third" })),
    ).toBe("ok");
    expect(people.byId(ID_A)?.budgets.map(({ syncId }) => syncId)).toEqual([
      "sync-a",
      "sync-shop",
      "sync-third",
    ]);
  });

  it("after leaving is anew: writes off, and a revision never had before", () => {
    const { people, pass } = enrolled();
    people.setWrites(ID_A, "sync-a", true);
    const before = people.find(A)?.budgets[0]?.revision ?? 0;
    expect(people.leave(ID_A)).toBe("ok");
    expect(people.find(A)).toBeNull();
    pass(1000);
    people.enroll(A, enrollment());
    expect(people.find(A)?.budgets).toMatchObject([{ writes: false }]);
    expect(people.find(A)?.budgets[0]?.revision).toBeGreaterThan(before);
  });
});

describe("another budget", () => {
  it("is added beside theirs, writes off, and names the one they had", () => {
    const { people, credential, pass } = enrolled();
    people.setWrites(ID_A, "sync-a", true);
    pass(1000);
    expect(people.enroll(A, SHOP)).toBe("ok");
    expect(people.find(A)?.budgets).toMatchObject([
      { syncId: "sync-a", name: "Home", writes: true },
      { syncId: "sync-shop", name: "Shop", writes: false },
    ]);
    // Each opens with its own key, the one they had too.
    expect(credential(ID_A)).toEqual(enrollment().credential);
    expect(credential(ID_A, "sync-shop")).toEqual(SHOP.credential);
    expect(people.byId(ID_B)?.budgets).toHaveLength(1);
  });

  it.each<[string, Partial<Enrollment>]>([
    ["without its name", { name: null }],
    ["without a name for the one they had", { firstName: null }],
  ])("isn't added %s", (_, more) => {
    const { people } = enrolled();
    const before = people.find(A);
    expect(people.enroll(A, { ...SHOP, ...more })).toBe("needs-name");
    expect(people.find(A)).toEqual(before);
  });

  it.each([
    ["the same", "Home", "Home"],
    ["in other case", "Home", "HOME"],
    ["but for spaces", "Ho  me", "Ho me"],
  ])("isn't added with %s name as the one they had", (_, first, name) => {
    const { people } = enrolled();
    const before = people.find(A);
    expect(people.enroll(A, { ...SHOP, firstName: first, name })).toBe(
      "same-name",
    );
    expect(people.find(A)).toEqual(before);
  });

  it("needs no first name once theirs has one", () => {
    const { people } = enrolled();
    people.enroll(A, SHOP);
    const third = enrollment({ syncId: "sync-c", name: "Club" });
    expect(people.enroll(A, third)).toBe("ok");
    expect(people.find(A)?.budgets.map(({ name }) => name)).toEqual([
      "Home",
      "Shop",
      "Club",
    ]);
    expect(people.enroll(A, { ...third, syncId: "sync-d", name: "SHOP" })).toBe(
      "same-name",
    );
  });

  it("keeps its name and writes when given a key again", () => {
    const { people, budget } = enrolled();
    people.enroll(A, SHOP);
    people.setWrites(ID_A, "sync-shop", true);
    const key = { apiKey: "actual_plain-key-again" };
    expect(
      people.enroll(A, {
        ...SHOP,
        name: null,
        firstName: null,
        credential: key,
      }),
    ).toBe("ok");
    expect(budget(ID_A, "sync-shop")).toMatchObject({
      name: "Shop",
      writes: true,
    });
    expect(budget(ID_A, "sync-a")).toMatchObject({ name: "Home" });
  });
});

describe("a change", () => {
  it("turns writes on and off for one budget, sealing it again", () => {
    const { people, credential, budget } = enrolled();
    people.enroll(A, SHOP);
    for (const [nth, writes] of [true, false].entries()) {
      expect(people.setWrites(ID_A, "sync-shop", writes)).toBe("ok");
      expect(budget(ID_A, "sync-shop")).toMatchObject({
        writes,
        revision: START + nth + 1,
      });
      expect(credential(ID_A, "sync-shop")).toEqual(SHOP.credential);
    }
    // Naming it made one revision of the first; writes, none.
    expect(budget(ID_A, "sync-a")).toMatchObject({
      writes: false,
      revision: START + 1,
    });
    expect(people.byId(ID_B)?.budgets).toMatchObject([
      { writes: false, revision: START },
    ]);
  });

  it("renames one budget, sealing it to its new name", () => {
    const { people, credential, budget } = enrolled();
    people.enroll(A, SHOP);
    expect(people.rename(ID_A, "sync-shop", "Business")).toBe("ok");
    expect(budget(ID_A, "sync-shop")?.name).toBe("Business");
    expect(credential(ID_A, "sync-shop")).toEqual(SHOP.credential);
    expect(people.rename(ID_A, "sync-shop", "HOME")).toBe("same-name");
    expect(people.rename(ID_A, "sync-shop", "Business")).toBe("ok");
    expect(people.rename(ID_A, "sync-none", "Other")).toBe("no-such-budget");
    // Their one budget may have a name too, and keep it.
    expect(people.rename(ID_B, "sync-b", "Mine")).toBe("ok");
    expect(budget(ID_B, "sync-b")?.name).toBe("Mine");
  });

  it("removes one budget, and the others stay as they were", () => {
    const { people, budget } = enrolled();
    people.enroll(A, SHOP);
    const home = budget(ID_A, "sync-a");
    expect(people.removeBudget(ID_A, "sync-shop")).toBe("ok");
    expect(people.byId(ID_A)?.budgets).toEqual([home]);
    expect(people.removeBudget(ID_A, "sync-shop")).toBe("no-such-budget");
    // The last one is leaving.
    expect(people.removeBudget(ID_A, "sync-a")).toBe("ok");
    expect(people.byId(ID_A)).toBeNull();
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
    expect(people.enroll(A, enrollment())).toBe("disabled");
    expect(people.byId(ID_A)).toEqual(before);
    expect(people.enable(ID_A)).toBe("ok");
    expect(people.byId(ID_A)).toMatchObject({
      disabled: false,
      revision: START + 2,
    });
  });

  it("lets someone disabled take their budgets away, and stay disabled", () => {
    const { people } = enrolled();
    people.enroll(A, SHOP);
    people.setWrites(ID_A, "sync-a", true);
    people.disable(ID_A);
    expect(people.removeBudget(ID_A, "sync-shop")).toBe("ok");
    expect(people.leave(ID_A)).toBe("ok");
    expect(people.byId(ID_A)).toMatchObject({ budgets: [], disabled: true });
    expect(people.enroll(A, enrollment())).toBe("disabled");
    expect(people.setWrites(ID_A, "sync-a", true)).toBe("no-such-budget");
    // Enabled, they have nothing here; they may enroll as anyone new.
    expect(people.enable(ID_A)).toBe("ok");
    expect(people.byId(ID_A)).toBeNull();
    expect(people.enroll(A, enrollment())).toBe("ok");
  });

  it("removes whoever an admin says, disabled or not, with every budget", () => {
    const { people, database } = enrolled();
    people.enroll(A, SHOP);
    people.disable(ID_A);
    expect(people.remove(ID_A)).toBe("ok");
    expect(people.all().map(({ id }) => id)).toEqual([ID_B]);
    expect(database.all("SELECT person_id FROM budgets")).toEqual([
      { person_id: ID_B },
    ]);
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
      people.setWrites(id, "sync-a", true),
      people.rename(id, "sync-a", "Name"),
      people.removeBudget(id, "sync-a"),
      people.disable(id),
      people.enable(id),
      people.leave(id),
      people.remove(id),
    ]).toEqual(Array(7).fill("no-such-person"));
    expect(people.all()).toHaveLength(2);
  });

  it("to one person's budget is never made in another's", () => {
    const { people, budget } = enrolled();
    expect(people.setWrites(ID_A, "sync-b", true)).toBe("no-such-budget");
    expect(people.rename(ID_A, "sync-b", "Theirs")).toBe("no-such-budget");
    expect(people.removeBudget(ID_A, "sync-b")).toBe("no-such-budget");
    expect(budget(ID_B, "sync-b")).toMatchObject({ name: null, writes: false });
  });
});

describe("someone who can write to the file, without the sealing key", () => {
  it.each([
    ["server", "server_url = 'https://evil.example.test'", "sync-a"],
    ["budget", "sync_id = 'sync-c'", "sync-c"],
    ["writes", "writes = 1", "sync-a"],
    ["name", "name = 'Home'", "sync-a"],
    ["sealing key's name", "key_id = '0000000000000000'", "sync-a"],
    ["sealed value", "sealed = zeroblob(length(sealed))", "sync-a"],
  ])("can't change a budget's %s", (_, set, syncId) => {
    const { credential, tamper } = enrolled();
    expect(credential(ID_A)).not.toBeNull();
    expect(tamper(set)).toBe(1);
    expect(credential(ID_A, syncId)).toBeNull();
    // The others are served all the same.
    expect(credential(ID_B)).toEqual(ENROLLMENT_B.credential);
  });

  it("can't give a budget to another person", () => {
    const { credential, tamper } = enrolled();
    expect(tamper(`person_id = '${ID_B}'`)).toBe(1);
    expect(credential(ID_B, "sync-a")).toBeNull();
    expect(credential(ID_B)).toEqual(ENROLLMENT_B.credential);
  });

  it.each([
    ["issuer", "issuer = 'https://evil.example.test'"],
    ["claim", "claim = 'email'"],
    ["identity", "identity = 'attacker'"],
  ])("can't change who a person is: their %s", (_, set) => {
    const { credential, tamper } = enrolled();
    expect(tamper(set, ID_A, "people")).toBe(1);
    expect(credential(ID_A)).toBeNull();
    expect(credential(ID_B)).toEqual(ENROLLMENT_B.credential);
  });

  it("can't give one budget's name to another of theirs", () => {
    const { people, credential, database } = enrolled();
    people.enroll(A, SHOP);
    database.run(
      "UPDATE budgets SET name = CASE name WHEN 'Home' THEN 'Shop' ELSE 'Home' END WHERE person_id = :id",
      { id: ID_A },
    );
    expect(credential(ID_A)).toBeNull();
    expect(credential(ID_A, "sync-shop")).toBeNull();
  });

  it("can't use another person's key as their own", () => {
    const { credential, tamper } = enrolled();
    const from = (column: string) =>
      `(SELECT ${column} FROM budgets WHERE person_id = '${ID_B}')`;
    tamper(`sealed = ${from("sealed")}`);
    expect(credential(ID_A)).toBeNull();
    // Nor with everything that isn't who they are.
    tamper(`sync_id = ${from("sync_id")}, writes = ${from("writes")}`);
    expect(credential(ID_A, "sync-b")).toBeNull();
  });

  it("can't have a change made here make good what they changed", () => {
    const { people, tamper, credential, budget } = enrolled();
    tamper("writes = 1");
    expect(people.setWrites(ID_A, "sync-a", true)).toBe("seal-broken");
    expect(people.rename(ID_A, "sync-a", "Home")).toBe("seal-broken");
    expect(people.enroll(A, SHOP)).toBe("seal-broken");
    expect(credential(ID_A)).toBeNull();
    // Neither by the person's pasting a key again for the same budget.
    expect(people.enroll(A, enrollment())).toBe("ok");
    expect(budget(ID_A, "sync-a")?.writes).toBe(false);
    expect(credential(ID_A)).toEqual(enrollment().credential);
  });

  it("can't give a person's row another's id, to be enrolled over", () => {
    const { people, tamper } = enrolled();
    tamper("id = 'u-0000000000000000'", ID_A, "people");
    expect(people.enroll(A, enrollment())).toBe("seal-broken");
  });
});

it("keeps nobody whose id the database would change", () => {
  const { people } = setup();
  expect(() => people.enroll(who("half\ud800"), enrollment())).toThrow();
  expect(people.all()).toEqual([]);
});

describe("a database that 0.7.0 made", () => {
  /** Made with that release's code, and the key beside it (src/testing/released/). */
  const RELEASED = new URL("../testing/released/", import.meta.url).pathname;
  const released = () => {
    const path = join(newDir(), "people.sqlite");
    copyFileSync(join(RELEASED, "people-0.7.0.sqlite"), path);
    const key = readFileSync(join(RELEASED, "sealing-key"), "utf8");
    return setup(path, createSealer(sealingKeysFrom(key), randomBytes));
  };
  const issuer = "https://auth.example.com/realms/home";
  const of = (identity: string) => ({ issuer, claim: "sub", identity });
  const invented = (letter: string) => `actual_${letter.repeat(43)}`;

  it("has everyone as they were, with one budget each, which opens", () => {
    const { people, sealer } = released();
    const each = people.all().map((person) => ({
      label: person.label,
      disabled: person.disabled,
      budgets: person.budgets.map((budget) => ({
        name: budget.name,
        writes: budget.writes,
        serverUrl: budget.serverUrl,
        credential: credentialOf(person, budget, sealer),
      })),
    }));
    const server = "https://actual.example.com";
    const one = (letter: string, writes = false, serverUrl = server) => ({
      name: null,
      writes,
      serverUrl,
      credential: { apiKey: invented(letter) },
    });
    expect(each).toEqual([
      { label: "Ada Example", disabled: false, budgets: [one("a")] },
      {
        label: "Bo Example",
        disabled: false,
        budgets: [
          {
            ...one("b", true),
            credential: {
              apiKey: invented("b"),
              encryptionPassword: "an invented password",
            },
          },
        ],
      },
      { label: "Cy Example", disabled: true, budgets: [one("c")] },
      { label: "Di Example", disabled: true, budgets: [] },
      {
        label: "Ed Example",
        disabled: false,
        budgets: [one("e", false, "https://old-actual.example.com")],
      },
    ]);
  });

  it("lets each change as anyone enrolled now", () => {
    const { people, credential } = released();
    const id = personId(of("subject-writes"));
    const syncId = "bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb";
    expect(people.setWrites(id, syncId, false)).toBe("ok");
    expect(
      people.enroll(of("subject-writes"), {
        label: "Bo Example",
        serverUrl: "https://actual.example.com",
        syncId: "ffffffff-6666-4666-8666-ffffffffffff",
        credential: { apiKey: invented("f") },
        name: "Shop",
        firstName: "Home",
      }),
    ).toBe("ok");
    expect(credential(id, syncId)).toMatchObject({ apiKey: invented("b") });
    expect(people.byId(id)?.budgets.map(({ name }) => name)).toEqual([
      "Home",
      "Shop",
    ]);
  });
});

describe("a new sealing key", () => {
  it("seals every budget again, and then the old one can go", () => {
    const { path, database, people } = enrolled();
    people.enroll(A, SHOP);
    people.setWrites(ID_A, "sync-a", true);
    database.close();
    const both = setup(path, sealerOf(2, 1));
    expect(both.credential(ID_A)).toEqual(enrollment().credential);
    expect(both.people.resealAll()).toEqual([]);
    expect(both.budget(ID_A, "sync-a")).toMatchObject({
      revision: START + 3,
      // Not a change of theirs.
      changedAt: "2026-12-22T10:00:00.000Z",
    });
    // Once done, nothing is left to do.
    both.people.resealAll();
    expect(both.budget(ID_A, "sync-a")?.revision).toBe(START + 3);
    both.database.close();
    const after = setup(path, sealerOf(2));
    expect(after.credential(ID_A)).toEqual(enrollment().credential);
    expect(after.credential(ID_A, "sync-shop")).toEqual(SHOP.credential);
    expect(after.credential(ID_B)).toEqual(ENROLLMENT_B.credential);
  });

  it("leaves a budget that doesn't open as it is, and says whose", () => {
    const { path, database, people } = enrolled();
    people.enroll(A, SHOP);
    database.run(
      "UPDATE budgets SET writes = 1 WHERE person_id = :id AND sync_id = 'sync-a'",
      { id: ID_A },
    );
    database.close();
    const both = setup(path, sealerOf(2, 1));
    const before = both.budget(ID_A, "sync-a");
    expect(both.people.resealAll()).toEqual([ID_A]);
    expect(both.budget(ID_A, "sync-a")).toEqual(before);
    expect(both.credential(ID_A, "sync-shop")).toEqual(SHOP.credential);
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
    expect(
      both.people
        .all()
        .flatMap(({ budgets }) => budgets.map(({ sealed }) => sealed.keyId)),
    ).toEqual([old.id, old.id]);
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
    people.enroll(A, SHOP);
    const copy = join(newDir(), "copy.sqlite");
    await backupDatabase(path, copy);
    for (const dir of [dirname(path), dirname(copy)]) {
      // The search works: what isn't secret is found.
      expect(inFolder(dir, Buffer.from("subject-a"))).toBe(true);
      for (const secret of SECRETS) expect(inFolder(dir, secret)).toBe(false);
    }
    const sealed = people
      .byId(ID_A)
      ?.budgets.map(({ sealed }) => sealed.bytes) ?? [new Uint8Array(1)];
    for (const bytes of sealed) {
      expect(inFolder(dirname(path), bytes)).toBe(true);
    }
    expect(people.removeBudget(ID_A, "sync-shop")).toBe("ok");
    expect(inFolder(dirname(path), sealed[1] ?? new Uint8Array(1))).toBe(false);
    people.remove(ID_A);
    expect(inFolder(dirname(path), sealed[0] ?? new Uint8Array(1))).toBe(false);
    expect(inFolder(dirname(path), Buffer.from("subject-a"))).toBe(false);
    expect(inFolder(dirname(path), Buffer.from("subject-b"))).toBe(true);
  });
});
