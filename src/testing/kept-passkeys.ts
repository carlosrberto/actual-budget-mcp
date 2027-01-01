// What is kept of passkeys, on a real database in a folder of the test's own,
// with a clock that a test moves.

import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { afterEach } from "vitest";
import { MIGRATIONS } from "../enrollment/migrations.js";
import { personId } from "../enrollment/people.js";
import { openKeptPasskeys } from "../passkeys/kept.js";
import { type Database, openDatabase } from "../storage/database.js";
import { sealingKeysFrom } from "../storage/key-file.js";
import { createRowSealer } from "../storage/row-seal.js";
import { tempDirs } from "./temp-dir.js";

/** The id this server has for who someone is. */
export const idOf = personId;

/** A key file's text: a line of the same byte each. */
export const keyLines = (...bytes: number[]) =>
  bytes.map((byte) => Buffer.alloc(32, byte).toString("base64url")).join("\n");

export function keptPasskeysTests() {
  const newDir = tempDirs("abm-passkeys-");
  const ends: (() => void)[] = [];
  afterEach(() => {
    for (const end of ends.splice(0)) end();
  });
  return () => {
    let at = new Date("2027-01-01T12:00:00Z").getTime();
    const now = () => new Date(at);
    const path = join(newDir(), "people.sqlite");
    const database = openDatabase(path, MIGRATIONS);
    ends.push(() => database.close());
    /** The same rows, with other sealing keys or at another address. */
    const open = (
      change: { keys?: string; rpId?: string; database?: Database } = {},
    ) =>
      openKeptPasskeys({
        database: change.database ?? database,
        sealer: createRowSealer(sealingKeysFrom(change.keys ?? keyLines(1))),
        rpId: change.rpId ?? "mcp.example.com",
        personIdOf: personId,
        random: randomBytes,
        now,
      });
    return {
      ...open(),
      path,
      open,
      now,
      wait(ms: number) {
        at += ms;
      },
    };
  };
}

/** A passkey of someone's, with nothing of a real one but its shape. */
export const somePasskey = (personId: string, id = "passkey-1") => ({
  id,
  personId,
  publicKey: new Uint8Array([1, 2, 3]),
  name: "Safari on Mac",
  keptIn: "Apple Passwords",
  transports: ["internal", "hybrid"],
  backedUp: true,
  counter: 0,
});
