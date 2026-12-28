// The database on real files: made for its owner only, updated when older
// and refused when newer or something else's, one server at a time however
// the other ended, and copied whole while it is being written.

import { spawn } from "node:child_process";
import { once } from "node:events";
import {
  copyFileSync,
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
  symlinkSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { tempDirs } from "../testing/temp-dir.js";
import {
  backupDatabase,
  compact,
  openDatabase,
  SCHEMA_VERSION,
  type Updated,
} from "./database.js";
import {
  BackupDamagedError,
  BackupExistsError,
  DatabaseError,
} from "./problems.js";

const newDir = tempDirs("abm-database-");
/** A database that the released 0.7.0 made (src/testing/released/). */
const RELEASED = new URL(
  "../testing/released/people-0.7.0.sqlite",
  import.meta.url,
).pathname;
const newPath = () => join(newDir(), "people.sqlite");
const modeOf = (path: string) => (statSync(path).mode & 0o777).toString(8);

function problemOf(path: string): string {
  try {
    openDatabase(path).close();
  } catch (thrown) {
    if (thrown instanceof DatabaseError) return thrown.problem;
    throw thrown;
  }
  return "none";
}

/** Changes a file as another program would. */
function tamper(path: string, sql: string): void {
  const db = new DatabaseSync(path);
  db.exec(sql);
  db.close();
}

const others: { kill(): Promise<void> }[] = [];
// Those a failed test left would keep the run from ending.
afterEach(async () => {
  for (const other of others.splice(0)) await other.kill();
});

/** Another Node process running `script`, once it has said "ready". */
async function another(script: string, ...args: string[]) {
  const child = spawn(
    process.execPath,
    ["--no-warnings", "--input-type=module", "-e", script, ...args],
    { stdio: ["ignore", "pipe", "inherit"] },
  );
  await once(child.stdout, "data");
  const exited = once(child, "exit");
  const other = {
    async kill() {
      child.kill("SIGKILL");
      await exited;
    },
  };
  others.push(other);
  return other;
}

/** A row of no one's, by hand: `people.ts` has its own tests. */
const ROW = `INSERT INTO people VALUES ('u-1', 'i', 'c', 'x', '', 0, 1,
  't', 't')`;

describe("opening the database", () => {
  it("makes it, and its lock, for its owner only", () => {
    const path = newPath();
    openDatabase(path).close();
    expect(modeOf(path)).toBe("600");
    expect(modeOf(`${path}.lock`)).toBe("600");
  });

  it("keeps what was written, in one file at rest", () => {
    const path = newPath();
    const first = openDatabase(path);
    expect(first.run(ROW)).toBe(1);
    first.close();
    expect(readdirSync(join(path, "..")).sort()).toEqual([
      "people.sqlite",
      "people.sqlite.lock",
    ]);
    const second = openDatabase(path);
    expect(second.get("SELECT id FROM people")).toEqual({ id: "u-1" });
    expect(second.all("SELECT id FROM people")).toHaveLength(1);
    second.close();
  });

  it("undoes the whole of a transaction that fails", () => {
    const db = openDatabase(newPath());
    expect(() =>
      db.transaction(() => {
        db.run(ROW);
        throw new Error("half way");
      }),
    ).toThrow("half way");
    expect(db.all("SELECT * FROM people")).toEqual([]);
    expect(db.transaction(() => db.run(ROW))).toBe(1);
    db.close();
  });

  it("updates one that 0.7.0 made, and keeps every row's sealed bytes", () => {
    const path = newPath();
    copyFileSync(RELEASED, path);
    const before = new DatabaseSync(RELEASED, { readOnly: true });
    const rows = before
      .prepare("SELECT id, sync_id, key_id, sealed, writes FROM people")
      .all();
    before.close();
    const updates: Updated[] = [];
    const db = openDatabase(path, (update) => updates.push(update));
    expect(updates).toEqual([{ from: 1, to: SCHEMA_VERSION, compacted: true }]);
    expect(db.get("PRAGMA user_version")).toEqual({
      user_version: SCHEMA_VERSION,
    });
    expect(
      db.all(
        "SELECT person_id AS id, sync_id, key_id, sealed, writes FROM budgets ORDER BY rowid",
      ),
    ).toEqual(rows.filter(({ sync_id }) => sync_id !== null));
    expect(db.all("SELECT name FROM budgets WHERE name IS NOT NULL")).toEqual(
      [],
    );
    expect(db.all("SELECT id FROM people")).toHaveLength(rows.length);
    db.close();
    // Made again, without the old table's pages.
    const bytes = readFileSync(path, "latin1");
    expect(bytes).not.toContain("CHECK ((sync_id IS NULL)");
    // Updated once: the next start has nothing to say.
    openDatabase(path, (update) => updates.push(update)).close();
    expect(updates).toHaveLength(1);
  });

  it("says nothing of a database it makes", () => {
    const updates: Updated[] = [];
    openDatabase(newPath(), (update) => updates.push(update)).close();
    expect(updates).toEqual([]);
  });

  it("goes on when the file can't be made smaller, which only costs room", () => {
    const db = new DatabaseSync(":memory:");
    // VACUUM can't run inside a transaction: as it fails on a full disk.
    db.exec("BEGIN");
    expect(compact(db)).toBe(false);
    db.exec("ROLLBACK");
    expect(compact(db)).toBe(true);
    db.close();
  });

  it("refuses a newer schema, and leaves it as it is", () => {
    const path = newPath();
    openDatabase(path).close();
    tamper(path, `PRAGMA user_version = ${SCHEMA_VERSION + 1}`);
    const before = readFileSync(path);
    expect(problemOf(path)).toBe("newer");
    expect(readFileSync(path).equals(before)).toBe(true);
  });

  it.each([
    ["not a database", (path: string) => writeFileSync(path, "x".repeat(4096))],
    [
      "another program's",
      (path: string) => tamper(path, "CREATE TABLE theirs (a)"),
    ],
    [
      "another program's, at the same version",
      (path: string) =>
        tamper(path, `CREATE TABLE people (a); PRAGMA user_version = 1`),
    ],
  ])("refuses a file that is %s, and leaves it as it is", (_, make) => {
    const path = newPath();
    make(path);
    const before = readFileSync(path);
    expect(problemOf(path)).toBe("not-ours");
    expect(readFileSync(path).equals(before)).toBe(true);
  });

  it("refuses a folder that isn't there, or a path that is one", () => {
    expect(problemOf(join(newDir(), "none", "people.sqlite"))).toBe("unusable");
    expect(problemOf(newDir())).toBe("unusable");
  });
});

describe("one server at a time", () => {
  it("refuses a second, by another name too, until the first closes", () => {
    const path = newPath();
    const first = openDatabase(path);
    const link = join(newDir(), "link.sqlite");
    symlinkSync(path, link);
    expect(problemOf(path)).toBe("in-use");
    expect(problemOf(link)).toBe("in-use");
    // Refusing one takes nothing from the first.
    expect(problemOf(path)).toBe("in-use");
    first.close();
    expect(problemOf(path)).toBe("none");
  });

  it("frees the database of a server that was killed", async () => {
    const path = newPath();
    openDatabase(path).close();
    const other = await another(
      `import { DatabaseSync } from "node:sqlite";
       const db = new DatabaseSync(process.argv[1]);
       db.exec("BEGIN EXCLUSIVE");
       console.log("ready");
       setInterval(() => db, 1000);`,
      `${path}.lock`,
    );
    expect(problemOf(path)).toBe("in-use");
    await other.kill();
    expect(problemOf(path)).toBe("none");
  });
});

describe("a backup", () => {
  it("is the database, for its owner only, while a server has it", async () => {
    const path = newPath();
    const db = openDatabase(path);
    db.run(ROW);
    const copy = join(newDir(), "copy.sqlite");
    await backupDatabase(path, copy);
    db.close();
    expect(modeOf(copy)).toBe("600");
    const opened = openDatabase(copy);
    expect(opened.all("SELECT id FROM people")).toHaveLength(1);
    opened.close();
  });

  it("is of one moment, however much is being written", async () => {
    const path = newPath();
    const db = openDatabase(path);
    db.run(ROW);
    db.close();
    // Two rows that are always changed together, over many pages.
    tamper(
      path,
      `CREATE TABLE both (n INTEGER, filling TEXT);
       INSERT INTO both VALUES (0, ''), (0, hex(zeroblob(400000)))`,
    );
    const writer = await another(
      `import { DatabaseSync } from "node:sqlite";
       const db = new DatabaseSync(process.argv[1], { timeout: 5000 });
       console.log("ready");
       setInterval(() => {
         db.exec("UPDATE both SET n = n + 1, filling = filling || 'x'");
       }, 1);`,
      path,
    );
    const seen = new Set<unknown>();
    try {
      for (let nth = 0; nth < 15; nth += 1) {
        const copy = join(newDir(), "copy.sqlite");
        await backupDatabase(path, copy);
        const db = new DatabaseSync(copy, { readOnly: true });
        expect(db.prepare("PRAGMA integrity_check").get()).toEqual({
          integrity_check: "ok",
        });
        const rows = db.prepare("SELECT n FROM both").all();
        expect(rows[0]).toEqual(rows[1]);
        seen.add(rows[0]?.n);
        db.close();
      }
    } finally {
      await writer.kill();
    }
    // It was indeed being written.
    expect(seen.size).toBeGreaterThan(1);
  });

  it("waits for a write that is under way", async () => {
    const path = newPath();
    openDatabase(path).close();
    await another(
      `import { DatabaseSync } from "node:sqlite";
       const db = new DatabaseSync(process.argv[1]);
       db.exec("BEGIN EXCLUSIVE");
       db.exec(process.argv[2]);
       console.log("ready");
       setTimeout(() => db.exec("COMMIT"), 300);`,
      path,
      ROW,
    );
    const copy = join(newDir(), "copy.sqlite");
    await backupDatabase(path, copy);
    const db = new DatabaseSync(copy, { readOnly: true });
    expect(db.prepare("SELECT id FROM people").all()).toHaveLength(1);
    db.close();
  });

  it("keeps no writer waiting while the copy is being saved", async () => {
    const path = newPath();
    const db = openDatabase(path);
    let changed = 0;
    await backupDatabase(path, join(newDir(), "copy.sqlite"), () => {
      changed = db.run(ROW);
    });
    db.close();
    expect(changed).toBe(1);
  });

  it.each([1, 2, 3])(
    "with zeros for its page %i is no backup",
    async (page) => {
      const path = newPath();
      const db = openDatabase(path);
      db.run(ROW);
      db.close();
      const copy = join(newDir(), "copy.sqlite");
      const damaged = backupDatabase(path, copy, (file, bytes) => {
        const size = 4096;
        writeSync(
          file,
          Buffer.from(bytes).fill(0, (page - 1) * size, page * size),
        );
      });
      await expect(damaged).rejects.toThrow(BackupDamagedError);
      expect(existsSync(copy)).toBe(false);
    },
  );

  it("that can't be saved whole leaves no file", async () => {
    const path = newPath();
    openDatabase(path).close();
    const copy = join(newDir(), "copy.sqlite");
    const failing = backupDatabase(path, copy, (file, bytes) => {
      writeSync(file, bytes.subarray(0, 100));
      throw new Error("disk full");
    });
    await expect(failing).rejects.toThrow("disk full");
    expect(existsSync(copy)).toBe(false);
  });

  it("never replaces a file, nor makes one it can't fill", async () => {
    const path = newPath();
    openDatabase(path).close();
    const taken = join(newDir(), "taken");
    writeFileSync(taken, "mine");
    await expect(backupDatabase(path, taken)).rejects.toThrow(
      BackupExistsError,
    );
    expect(readFileSync(taken, "utf8")).toBe("mine");
    await expect(backupDatabase(path, path)).rejects.toThrow(BackupExistsError);

    const copy = join(newDir(), "copy.sqlite");
    const missing = newPath();
    await expect(backupDatabase(missing, copy)).rejects.toThrow();
    expect(existsSync(missing)).toBe(false);
    const theirs = newPath();
    tamper(theirs, "CREATE TABLE theirs (a)");
    await expect(backupDatabase(theirs, copy)).rejects.toThrow(DatabaseError);
    expect(existsSync(copy)).toBe(false);
    // A copy made by hand of a database at rest is one as well.
    copyFileSync(path, copy);
    expect(problemOf(copy)).toBe("none");
  });
});
