// Recovery codes: each lets its person make a new passkey, once, and nothing
// more. A code says nothing of whose it is, so it is found by its hash.
//
// A code has 60 random bits, as people copy it by hand: too few for a fast
// hash. With one, whoever had a copy of the database could try every code in
// days. So the hash is scrypt (RFC 7914), made slow and hungry for memory on
// purpose, with one random salt for the whole database: a try here costs one
// scrypt and one look-up by an index, however many codes there are. With a salt
// for each row it would cost one scrypt for each code.
//
// What a leaked backup allows then: each guess can be compared with all the
// codes in it at once. At a million scrypts a second, which takes a room of
// graphics cards, finding one of 800 codes takes some 45 years on average, and
// a person can make new ones in a minute. A list made beforehand is of no use,
// because of the salt.

import { scrypt } from "node:crypto";
import type { Database } from "../storage/database.js";
import type { RowSealer } from "../storage/row-seal.js";
import { sealedTable } from "../storage/sealed-table.js";
import { secondsOf } from "./time.js";

/** How many someone is given. */
export const CODES = 8;

/** No 0, 1, I or O: each reads as another. 32 of them: 5 bits each. */
const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const LENGTH = 12;
const GROUP = 4;
const CODE = new RegExp(`^[${ALPHABET}]{${LENGTH}}$`);

/** 32 MiB and some 60 ms each (`N`, `r`, `p`). */
const COST = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const HASH_BYTES = 32;
const SALT_BYTES = 16;

export interface NewCodes {
  /** To be shown once; kept nowhere. */
  readonly codes: readonly string[];
  readonly hashes: readonly string[];
}

/** Every call may throw, when the database can't be read or written. */
export interface Codes {
  /** As it was typed: null for a text that no code could be. Takes a while. */
  hashOf(typed: string): Promise<string | null>;
  /** Whose it is; null for none. */
  find(hash: string): string | null;
  countOf(personId: string): number;
  /** New ones, not kept yet: that is for `replace`, in a transaction. */
  make(): Promise<NewCodes>;
  /** These in place of all that they had. */
  replace(personId: string, hashes: readonly string[]): void;
  /** Uses one up; false when it isn't there any more. */
  spend(hash: string): boolean;
  keyIds(): readonly string[];
  resealAll(): number;
}

export interface CodesDeps {
  readonly database: Database;
  readonly sealer: RowSealer;
  readonly random: (size: number) => Buffer;
  readonly now: () => Date;
}

/** As people write it: in groups, which are only for the eye. */
const written = (code: string) =>
  code.match(new RegExp(`.{${GROUP}}`, "g"))?.join("-") ?? code;

/** However it was typed: in lower case, or with other marks between. */
function codeFrom(typed: string): string | null {
  // Before anything is made of it: a form may bring some thousands.
  if (typed.length > 100) return null;
  const code = typed.toUpperCase().replace(/[\s\p{Pd}]/gu, "");
  return CODE.test(code) ? code : null;
}

export function createCodes(deps: CodesDeps): Codes {
  const { database, random, now } = deps;
  const codes = sealedTable(
    "recovery_codes",
    ["hash", "person_id", "created_at"],
    deps,
  );

  /** Made with the first code. It is no secret, and has no seal: with another
   * in its place no code works, which lets nobody in. */
  const salt = (): string => {
    // Most often it is there, and a stranger's try then writes nothing.
    const kept = database.get("SELECT salt FROM recovery_salt");
    if (kept !== undefined) return String(kept.salt);
    database.run(
      "INSERT OR IGNORE INTO recovery_salt (id, salt) VALUES (1, :salt)",
      { salt: random(SALT_BYTES).toString("base64url") },
    );
    return String(database.get("SELECT salt FROM recovery_salt")?.salt);
  };

  const slowHash = (code: string): Promise<string> =>
    new Promise((resolve, reject) => {
      scrypt(code, salt(), HASH_BYTES, COST, (error, key) =>
        error === null ? resolve(key.toString("base64url")) : reject(error),
      );
    });

  const newCode = () =>
    // 256 is a multiple of 32: each letter is as likely as another.
    [...random(LENGTH)].map((byte) => ALPHABET[byte % 32]).join("");

  return {
    async hashOf(typed) {
      const code = codeFrom(typed);
      return code === null ? null : slowHash(code);
    },

    find(hash) {
      const row = codes.one("hash = :hash", { hash });
      return row === null ? null : String(row.person_id);
    },

    countOf: (personId) =>
      codes.all("WHERE person_id = :personId", { personId }).length,

    async make() {
      const made = Array.from({ length: CODES }, newCode);
      const hashes: string[] = [];
      // One after another: together they would hold every thread that reading
      // a file needs too.
      for (const code of made) hashes.push(await slowHash(code));
      return { codes: made.map(written), hashes };
    },

    replace(personId, hashes) {
      codes.remove("person_id = :personId", { personId });
      const created_at = secondsOf(now());
      for (const hash of hashes) {
        codes.add({ hash, person_id: personId, created_at });
      }
    },

    spend: (hash) => codes.remove("hash = :hash", { hash }) > 0,
    keyIds: codes.keyIds,
    resealAll: codes.resealAll,
  };
}
