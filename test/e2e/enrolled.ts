// People put in the page's database by a test, beside the running server
// that has it: what the page would write, without the page. The server's
// lock keeps another server away, not another program's rows.

import { randomBytes } from "node:crypto";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { MIGRATIONS } from "../../src/enrollment/migrations.js";
import {
  createPeople,
  type Enrollment,
  type People,
  personId,
  type Who,
} from "../../src/enrollment/people.js";
import { createSealer } from "../../src/enrollment/seal.js";
import { ENROLL_ENV } from "../../src/enrollment/variables.js";
import type { Database, Values } from "../../src/storage/database.js";
import { newSealingKey, sealingKeysFrom } from "../../src/storage/key-file.js";

export interface PageFiles {
  readonly databasePath: string;
  readonly keyPath: string;
  /** The sealing key, to look for where it must not be. */
  readonly sealingKey: string;
  /** The page's settings but for the client's, which are the provider's. */
  readonly env: Record<string, string>;
  /** Runs `change` on the people as the database has them now. */
  withPeople<T>(change: (people: People, database: Database) => T): T;
  /**
   * Makes the database before the server does, as 0.7.0 left it: its one
   * migration, and a row each, one budget and its key in the row, sealed as
   * that release sealed them.
   */
  asReleased(
    rows: readonly (Who & { enrollment: Enrollment; writes: boolean })[],
  ): void;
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
    asReleased(rows) {
      const db = new DatabaseSync(databasePath);
      try {
        db.exec(MIGRATIONS[0] ?? "");
        db.exec("PRAGMA application_id = 1633840453");
        db.exec("PRAGMA user_version = 1");
        const sealer = createSealer(sealingKeysFrom(sealingKey), randomBytes);
        const at = new Date().toISOString();
        for (const { enrollment, writes, ...who } of rows) {
          const id = personId(who);
          const { serverUrl, syncId, credential, label } = enrollment;
          const to = { ...who, id, serverUrl, syncId, writes, name: null };
          const { keyId, bytes } = sealer.seal(to, credential);
          db.prepare(
            `INSERT INTO people VALUES (:id, :issuer, :claim, :identity,
              :label, :serverUrl, :syncId, :keyId, :bytes, :writes, 0, 1,
              :at, :at)`,
          ).run({
            ...who,
            id,
            label,
            serverUrl,
            syncId,
            keyId,
            bytes,
            writes: writes ? 1 : 0,
            at,
          });
        }
      } finally {
        db.close();
      }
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
