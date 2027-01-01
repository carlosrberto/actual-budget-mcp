// What is kept of accounts, passkeys, codes and links, on a real file: each
// used once and in time, and no row that was changed in the file lets anyone
// in.

import { describe, expect, it } from "vitest";
import type { Value } from "../storage/database.js";
import {
  keptPasskeysTests,
  keyLines,
  somePasskey,
} from "../testing/kept-passkeys.js";
import { LOCAL_ISSUER, MAX_PASSKEYS } from "./accounts.js";
import { CODES } from "./codes.js";

const setup = keptPasskeysTests();
const HOUR_MS = 60 * 60_000;

describe("accounts and passkeys", () => {
  it("keeps each, and finds an account by its id or its handle", () => {
    const { accounts } = setup();
    const alex = accounts.addLocal("Alex", true);
    const sam = accounts.addLocal("Sam", false);
    expect(alex.issuer).toBe(LOCAL_ISSUER);
    expect(alex.personId).toMatch(/^u-[0-9a-f]{16}$/);
    expect(alex.personId).not.toBe(sam.personId);
    expect(accounts.byId(alex.personId)).toEqual(alex);
    expect(accounts.byHandle(sam.handle)).toEqual(sam);
    expect(accounts.byHandle("nobody's")).toBeNull();
    expect(accounts.all()).toEqual([alex, sam]);
  });

  it("keeps a passkey whole, and what changes of it", () => {
    const { accounts, wait } = setup();
    const { personId } = accounts.addLocal("Alex", true);
    const given = somePasskey(personId);
    expect(accounts.addPasskey(given)).toBe(true);
    expect(accounts.passkey(given.id)).toMatchObject({
      ...given,
      rpId: "mcp.example.com",
      usedAt: null,
    });
    wait(1000);
    accounts.countUse(given.id, { counter: 7, backedUp: false });
    expect(accounts.renamePasskey(personId, given.id, "My laptop")).toBe(true);
    const after = accounts.passkey(given.id);
    expect(after).toMatchObject({
      counter: 7,
      backedUp: false,
      name: "My laptop",
    });
    expect(after?.usedAt).toBe((after?.createdAt ?? 0) + 1);
  });

  it("gives a passkey to one person, once, and so many at most", () => {
    const { accounts } = setup();
    const alex = accounts.addLocal("Alex", true).personId;
    const sam = accounts.addLocal("Sam", false).personId;
    expect(accounts.addPasskey(somePasskey(alex, "p-0"))).toBe(true);
    expect(accounts.addPasskey(somePasskey(alex, "p-0"))).toBe(false);
    expect(accounts.addPasskey(somePasskey(sam, "p-0"))).toBe(false);
    for (let nth = 1; nth < MAX_PASSKEYS; nth += 1) {
      expect(accounts.addPasskey(somePasskey(alex, `p-${nth}`))).toBe(true);
    }
    expect(accounts.addPasskey(somePasskey(alex, "one-more"))).toBe(false);
  });

  it("changes nothing of another person's", () => {
    const { accounts } = setup();
    const alex = accounts.addLocal("Alex", true).personId;
    const sam = accounts.addLocal("Sam", false).personId;
    accounts.addPasskey(somePasskey(alex));
    expect(accounts.renamePasskey(sam, "passkey-1", "Mine")).toBe(false);
    expect(accounts.removePasskey(sam, "passkey-1")).toBe(false);
    accounts.removePasskeys(sam);
    expect(accounts.passkeysOf(alex)).toHaveLength(1);
    expect(accounts.removePasskey(alex, "passkey-1")).toBe(true);
    expect(accounts.passkeysOf(alex)).toEqual([]);
  });

  it("has none of those made for another address, and counts them", () => {
    const { accounts, open } = setup();
    const alex = accounts.addLocal("Alex", true).personId;
    accounts.addPasskey(somePasskey(alex));
    const moved = open({ rpId: "budgets.example.com" }).accounts;
    expect(moved.passkey("passkey-1")).toBeNull();
    expect(moved.passkeysOf(alex)).toEqual([]);
    expect(moved.countElsewhere()).toBe(1);
    expect(accounts.countElsewhere()).toBe(0);
    moved.removePasskeys(alex);
    expect(accounts.passkeysOf(alex)).toEqual([]);
  });

  it("takes with an account all that would let its person in", async () => {
    const { accounts, codes, links, database } = setup();
    const alex = accounts.addLocal("Alex", true).personId;
    const sam = accounts.addLocal("Sam", false).personId;
    for (const id of [alex, sam]) {
      accounts.addPasskey(somePasskey(id, `of-${id}`));
      codes.replace(id, [`hash-${id}`]);
      links.make({ kind: "reset", personId: id, madeBy: alex });
    }
    expect(accounts.remove(sam)).toBe(true);
    expect(accounts.remove(sam)).toBe(false);
    for (const table of ["accounts", "passkeys", "recovery_codes", "links"]) {
      expect(database.all(`SELECT person_id FROM ${table}`)).toEqual([
        { person_id: alex },
      ]);
    }
  });
});

describe("recovery codes", () => {
  it("are each found however they are typed, and used once", async () => {
    const { accounts, codes } = setup();
    const { personId } = accounts.addLocal("Alex", true);
    const made = await codes.make();
    expect(new Set(made.codes).size).toBe(CODES);
    codes.replace(personId, made.hashes);
    expect(codes.countOf(personId)).toBe(CODES);
    const [code = ""] = made.codes;
    expect(code).toMatch(/^[2-9A-HJ-NP-Z]{4}(-[2-9A-HJ-NP-Z]{4}){2}$/);
    for (const typed of [
      code,
      code.toLowerCase(),
      ` ${code.replaceAll("-", " ")} `,
      code.replaceAll("-", ""),
      code.replaceAll("-", "–"),
    ]) {
      expect(await codes.hashOf(typed)).toBe(made.hashes[0]);
    }
    const hash = made.hashes[0] ?? "";
    expect(codes.find(hash)).toBe(personId);
    expect(codes.spend(hash)).toBe(true);
    expect(codes.spend(hash)).toBe(false);
    expect(codes.find(hash)).toBeNull();
    expect(codes.countOf(personId)).toBe(CODES - 1);
  });

  it("go when new ones are made, and another person's stay", async () => {
    const { accounts, codes } = setup();
    const alex = accounts.addLocal("Alex", true).personId;
    const sam = accounts.addLocal("Sam", false).personId;
    codes.replace(alex, ["old"]);
    codes.replace(sam, ["sam's"]);
    codes.replace(alex, ["new"]);
    expect(codes.find("old")).toBeNull();
    expect(codes.find("new")).toBe(alex);
    expect(codes.find("sam's")).toBe(sam);
  });

  it("aren't looked for when a text could be none", async () => {
    const { codes, database } = setup();
    for (const typed of [
      "",
      "7KQ2-M9XD-4TR",
      "7KQ2-M9XD-4TR0",
      "7KQ2-M9XD-4TRAA",
      "A".repeat(5000),
    ]) {
      expect(await codes.hashOf(typed)).toBeNull();
    }
    expect(database.all("SELECT * FROM recovery_salt")).toEqual([]);
  });

  it("aren't in the database, nor what would say them", async () => {
    const { accounts, codes, database } = setup();
    const { personId } = accounts.addLocal("Alex", true);
    const made = await codes.make();
    codes.replace(personId, made.hashes);
    const kept = JSON.stringify(database.all("SELECT * FROM recovery_codes"));
    for (const code of made.codes) expect(kept).not.toContain(code);
    // One salt, which the next start uses too.
    expect(database.all("SELECT * FROM recovery_salt")).toHaveLength(1);
    expect(await codes.hashOf(made.codes[0] ?? "")).toBe(made.hashes[0]);
  });
});

describe("links", () => {
  it.each([
    ["first-admin", 1],
    ["admin-recovery", 1],
    ["invitation", 24],
    ["reset", 24],
  ] as const)("of the kind %s works once, for %i hours", (kind, hours) => {
    const { accounts, links, wait } = setup();
    const { personId } = accounts.addLocal("Alex", true);
    const make = () =>
      links.make({ kind, personId, name: "Robin", madeBy: personId } as never);
    const { secret, link } = make();
    expect(secret).toMatch(/^[\w-]{43}$/);
    wait(hours * HOUR_MS - 1000);
    expect(links.open(secret)).toEqual(link);
    expect(links.find(link.hash)).toEqual(link);
    expect(links.spend(link.hash)).toBe(true);
    expect(links.spend(link.hash)).toBe(false);
    expect(links.open(secret)).toBeNull();
    const late = make();
    wait(hours * HOUR_MS);
    expect(links.open(late.secret)).toBeNull();
    expect(links.find(late.link.hash)).toBeNull();
  });

  it("opens by its secret alone, which is kept nowhere", () => {
    const { links, database } = setup();
    const { secret, link } = links.make({ kind: "first-admin" });
    expect(links.open(link.hash)).toBeNull();
    expect(links.open(link.id)).toBeNull();
    expect(links.open("")).toBeNull();
    expect(JSON.stringify(database.all("SELECT * FROM links"))).not.toContain(
      secret,
    );
  });

  it("replaces the one before for the same person, or the first admin", () => {
    const { accounts, links } = setup();
    const alex = accounts.addLocal("Alex", true).personId;
    const sam = accounts.addLocal("Sam", false).personId;
    const first = links.make({ kind: "first-admin" });
    const forSam = links.make({ kind: "reset", personId: sam, madeBy: alex });
    const forAlex = links.make({ kind: "admin-recovery", personId: alex });
    links.make({ kind: "first-admin" });
    links.make({ kind: "reset", personId: sam, madeBy: alex });
    expect(links.open(first.secret)).toBeNull();
    expect(links.open(forSam.secret)).toBeNull();
    expect(links.open(forAlex.secret)).not.toBeNull();
  });

  it("lists the invitations that wait, and cancels one by its id", () => {
    const { accounts, links, wait } = setup();
    const madeBy = accounts.addLocal("Alex", true).personId;
    const old = links.make({ kind: "invitation", name: "Kim", madeBy });
    wait(20 * HOUR_MS);
    const robin = links.make({ kind: "invitation", name: "Robin", madeBy });
    const reset = links.make({ kind: "reset", personId: madeBy, madeBy });
    expect(links.invitations().map(({ name }) => name)).toEqual([
      "Kim",
      "Robin",
    ]);
    wait(5 * HOUR_MS);
    expect(links.invitations()).toEqual([robin.link]);
    expect(links.cancelInvitation(reset.link.id)).toBe(false);
    expect(links.cancelInvitation(robin.link.id)).toBe(true);
    expect(links.open(robin.secret)).toBeNull();
    expect(links.open(old.secret)).toBeNull();
  });

  it("go with the admin who made them", () => {
    const { accounts, links } = setup();
    const alex = accounts.addLocal("Alex", true).personId;
    const sam = accounts.addLocal("Sam", true).personId;
    const byAlex = links.make({
      kind: "invitation",
      name: "Kim",
      madeBy: alex,
    });
    const bySam = links.make({ kind: "reset", personId: alex, madeBy: sam });
    links.cancelMadeBy(alex);
    expect(links.open(byAlex.secret)).toBeNull();
    expect(links.open(bySam.secret)).not.toBeNull();
    links.cancelFor(alex);
    expect(links.open(bySam.secret)).toBeNull();
  });
});

describe("a row changed in the file", () => {
  /** A whole set, and what each row gives when it is whole. */
  const filled = () => {
    const kept = setup();
    const { accounts, codes, links } = kept;
    const { personId, handle } = accounts.addLocal("Alex", false);
    accounts.addPasskey(somePasskey(personId));
    codes.replace(personId, ["a-hash"]);
    const { link } = links.make({
      kind: "reset",
      personId,
      madeBy: "u-admin",
    });
    return {
      ...kept,
      reads: {
        accounts: () => accounts.byId(personId) ?? accounts.byHandle(handle),
        passkeys: () =>
          accounts.passkey("passkey-1") ?? accounts.passkeysOf(personId)[0],
        recovery_codes: () => codes.find("a-hash"),
        links: () => links.find(link.hash),
      },
    };
  };

  const OTHER: Readonly<Record<string, Value>> = {
    is_admin: 1,
    backed_up: 0,
    counter: 1,
    created_at: 5,
    used_at: 5,
    ends_at: 9_999_999_999,
  };

  it.each([
    ["accounts", "issuer"],
    ["accounts", "claim"],
    ["accounts", "identity"],
    ["accounts", "name"],
    ["accounts", "is_admin"],
    ["accounts", "created_at"],
    ["passkeys", "public_key"],
    ["passkeys", "name"],
    ["passkeys", "kept_in"],
    ["passkeys", "transports"],
    ["passkeys", "backed_up"],
    ["passkeys", "counter"],
    ["passkeys", "created_at"],
    ["passkeys", "used_at"],
    ["recovery_codes", "created_at"],
    ["links", "id"],
    ["links", "kind"],
    ["links", "name"],
    ["links", "made_by"],
    ["links", "created_at"],
    ["links", "ends_at"],
  ] as const)("of %s, in its %s, isn't there", (table, column) => {
    const { database, reads } = filled();
    expect(reads[table]()).toBeTruthy();
    database.run(`UPDATE ${table} SET ${column} = :value`, {
      value: OTHER[column] ?? "changed",
    });
    expect(reads[table]() ?? null).toBeNull();
  });

  it("isn't another person's by a changed id", () => {
    const { accounts, codes, links, database, reads } = filled();
    const other = accounts.addLocal("Sam", true).personId;
    for (const table of ["passkeys", "recovery_codes", "links"] as const) {
      database.run(`UPDATE ${table} SET person_id = :other`, { other });
      expect(reads[table]() ?? null).toBeNull();
    }
    expect(accounts.passkeysOf(other)).toEqual([]);
    expect(codes.countOf(other)).toBe(0);
    expect(links.invitations()).toEqual([]);
  });

  it("isn't there for a column of every table that no test names", () => {
    const { database } = filled();
    const columns = (table: string) =>
      database
        .all(`SELECT name FROM pragma_table_info('${table}')`)
        .map(({ name }) => name);
    // A new column needs its line above, and its place in the seal.
    expect(columns("accounts")).toHaveLength(10);
    expect(columns("passkeys")).toHaveLength(13);
    expect(columns("recovery_codes")).toHaveLength(5);
    expect(columns("links")).toHaveLength(10);
  });

  it("is sealed again with a new key, unless it isn't whole", () => {
    const { open, reads, database } = filled();
    database.run("UPDATE recovery_codes SET created_at = 1");
    const both = open({ keys: keyLines(2, 1) });
    expect(both.keyIds()).toHaveLength(1);
    expect(both.resealAll()).toBe(1);
    expect(both.keyIds()).toHaveLength(2);
    const after = open({ keys: keyLines(2) });
    expect(after.accounts.all()).toHaveLength(1);
    expect(after.accounts.passkey("passkey-1")).not.toBeNull();
    // The old key alone no longer knows them.
    expect(reads.accounts()).toBeNull();
    expect(after.resealAll()).toBe(1);
  });
});
