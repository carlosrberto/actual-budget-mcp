// People put in the page's database by a test, beside the running server
// that has it: what the page would write, without the page. The server's
// lock keeps another server away, not another program's rows.

import { randomBytes } from "node:crypto";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Database, Values } from "../../src/enrollment/database.js";
import {
  newSealingKey,
  sealingKeysFrom,
} from "../../src/enrollment/key-file.js";
import { createPeople, type People } from "../../src/enrollment/people.js";
import { createSealer } from "../../src/enrollment/seal.js";
import { ENROLL_ENV } from "../../src/enrollment/variables.js";

export interface PageFiles {
  readonly databasePath: string;
  readonly keyPath: string;
  /** The sealing key, to look for where it must not be. */
  readonly sealingKey: string;
  /** The page's settings but for the client's, which are the provider's. */
  readonly env: Record<string, string>;
  /** Runs `change` on the people as the database has them now. */
  withPeople<T>(change: (people: People, database: Database) => T): T;
}

/** A folder for the database, and a sealing key in another. */
export async function pageFiles(actualUrl: string): Promise<PageFiles> {
  const root = await mkdtemp(join(tmpdir(), "e2e-page-"));
  await mkdir(join(root, "data"));
  await mkdir(join(root, "keys"));
  const databasePath = join(root, "data", "people.sqlite");
  const keyPath = join(root, "keys", "sealing");
  const sealingKey = newSealingKey(randomBytes);
  await writeFile(keyPath, `${sealingKey}\n`, { mode: 0o600 });
  return {
    databasePath,
    keyPath,
    sealingKey,
    env: {
      [ENROLL_ENV.database]: databasePath,
      [ENROLL_ENV.keyFile]: keyPath,
      [ENROLL_ENV.serverUrl]: actualUrl,
    },
    withPeople(change) {
      const db = new DatabaseSync(databasePath, { timeout: 5000 });
      const database: Database = {
        get: (sql, values = {}) => db.prepare(sql).get({ ...values }) as Values,
        all: (sql, values = {}) =>
          db.prepare(sql).all({ ...values }) as Values[],
        run: (sql, values = {}) =>
          Number(db.prepare(sql).run({ ...values }).changes),
        transaction: (work) => work(),
        close: () => db.close(),
      };
      try {
        const people = createPeople({
          database,
          sealer: createSealer(sealingKeysFrom(sealingKey), randomBytes),
          now: () => new Date(),
        });
        return change(people, database);
      } finally {
        db.close();
      }
    },
  };
}
