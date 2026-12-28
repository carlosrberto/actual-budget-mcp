// What someone who can write to the database, but has no sealing key, gets
// from a person who is being served: their source is already made, and its
// workers open the row as it was. On a real file, through the directory and
// the pool, as a request goes.

import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createDirectory, type PersonBudget } from "../principals/directory.js";
import { createPrincipalPool } from "../principals/pool.js";
import type { WorkerSource } from "../principals/worker-source.js";
import { tempDirs } from "../testing/temp-dir.js";
import { type Database, openDatabase } from "./database.js";
import { sealingKeysFrom } from "./key-file.js";
import { enrolledList } from "./list.js";
import { createPeople, type EnrolledPerson, personId } from "./people.js";
import { createSealer } from "./seal.js";

const SERVER = "https://actual.example.test";
const who = (identity: string) => ({
  issuer: "https://id.example.test",
  claim: "sub",
  identity,
});
const A = who("subject-a");
const ID_A = personId(A);

const newDir = tempDirs("abm-list-");
const open: Database[] = [];
afterEach(() => {
  for (const database of open.splice(0)) database.close();
});

/** Users A and B enrolled, and a request of A's served already. */
function serving() {
  const database = openDatabase(join(newDir(), "people.sqlite"));
  open.push(database);
  const sealer = createSealer(
    sealingKeysFrom(Buffer.alloc(32, 1).toString("base64url")),
    randomBytes,
  );
  const people = createPeople({ database, sealer, now: () => new Date() });
  for (const name of ["a", "b"]) {
    people.enroll(who(`subject-${name}`), {
      label: "",
      serverUrl: SERVER,
      syncId: `sync-${name}`,
      credential: { apiKey: `key-of-${name}` },
    });
  }
  const list = enrolledList({
    people,
    sealer,
    serverUrl: SERVER,
    log: { write: () => undefined },
  });
  const directory = createDirectory([list]);
  const made = new Map<WorkerSource, PersonBudget>();
  let stopped = 0;
  const pool = createPrincipalPool(directory, () => (budget) => {
    const source: WorkerSource = {
      open: () => Promise.reject(new Error("not opened here")),
      openToEdit: () => Promise.reject(new Error("not opened here")),
      dispose: () => undefined,
      stop: async () => {
        stopped += 1;
      },
    };
    made.set(source, budget);
    return source;
  });
  /** What a request by this person ends in: the key it is served with. */
  const ask = (identity: string): string => {
    const { issuer, claim } = A;
    const found = directory.find({ issuer, claim, value: identity });
    if (found.kind !== "person") {
      return "code" in found ? found.code : found.kind;
    }
    const answer = pool.sourcesFor(found.person.id);
    if (!answer.ok) return answer.reason;
    try {
      const spec = made
        .get(answer.budgets[0]?.source as WorkerSource)
        ?.workerSpec();
      return spec !== undefined && "value" in spec.apiKey
        ? spec.apiKey.value
        : "no key";
    } catch {
      return "not opened";
    }
  };
  expect(ask("subject-a")).toBe("key-of-a");
  return { database, people, ask, list, stopped: () => stopped };
}

const ROW_OF_B = (column: string) =>
  `(SELECT ${column} FROM people WHERE identity = 'subject-b')`;

describe("a row changed while its person is served", () => {
  it.each([
    ["id", "id = 'u-0000000000000000'", "seal-broken"],
    ["issuer", "issuer = 'https://evil.example.test'", "none"],
    ["claim", "claim = 'email'", "none"],
    ["identity", "identity = 'subject-other'", "none"],
    ["server", "server_url = 'https://evil.example.test'", "server-changed"],
    ["budget", "sync_id = 'sync-b'", "not opened"],
    ["writes", "writes = 1", "not opened"],
    ["sealing key's name", "key_id = '0000000000000000'", "not opened"],
    ["sealed value", `sealed = ${ROW_OF_B("sealed")}`, "not opened"],
  ])("isn't served as it was, once its %s is another", (_, set, ends) => {
    const { database, ask, stopped } = serving();
    expect(database.run(`UPDATE people SET ${set} WHERE id = '${ID_A}'`)).toBe(
      1,
    );
    expect(ask("subject-a")).toBe(ends);
    // Whoever it was given to gets nothing of it, nor is it kept for them.
    expect(ask("subject-other")).not.toBe("key-of-a");
    expect(ask("subject-b")).toBe("key-of-b");
    if (ends === "not opened") expect(stopped()).toBe(1);
  });

  it("isn't anyone's by an id that isn't made from who they are", () => {
    const { database, ask, list } = serving();
    database.run(
      `UPDATE people SET identity = 'subject-other' WHERE id = '${ID_A}'`,
    );
    const refused = { kind: "refused", code: "seal-broken" };
    expect(ask("subject-other")).toBe("seal-broken");
    expect(list.byId(ID_A)).toEqual(refused);
  });

  it("isn't given by a row that was another's between the two lookups", () => {
    // `find` sees the row given to someone else, `byId` sees it as it was.
    const { people } = serving();
    const row = people.find(A) as EnrolledPerson;
    const flipping = enrolledList({
      people: {
        find: () => ({ ...row, identity: "subject-other" }),
        byId: () => row,
      },
      sealer: { open: () => ({ apiKey: "key-of-a" }) },
      serverUrl: SERVER,
      log: { write: () => undefined },
    });
    const { issuer, claim } = A;
    expect(
      flipping.find({ issuer, claim, value: "subject-other" }),
    ).toMatchObject({ kind: "refused" });
  });

  it("goes on as it was when only the name shown is another", () => {
    const { people, ask, stopped } = serving();
    people.relabel(ID_A, "Another name");
    expect(ask("subject-a")).toBe("key-of-a");
    expect(stopped()).toBe(0);
  });
});

it("finds nobody by text that can't be who someone is", () => {
  const { database, ask } = serving();
  // As the database keeps every half of a surrogate pair.
  database.run(`UPDATE people SET identity = 'x\ufffd' WHERE id = '${ID_A}'`);
  expect(ask("x\ud801")).toBe("none");
});
