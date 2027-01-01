// The `enrollment` command with fakes: a key alone on stdout, a backup
// where asked, and every other use refused with nothing done.

import { describe, expect, it } from "vitest";
import { ENROLL_ENV } from "../enrollment/variables.js";
import {
  BackupDamagedError,
  BackupExistsError,
  BesideError,
} from "../storage/problems.js";
import { ConfigError } from "../variables.js";
import {
  type EnrollmentCommandDeps,
  runEnrollmentCommand,
  USAGE,
} from "./enrollment-command.js";

async function run(args: string[], more: Partial<EnrollmentCommandDeps> = {}) {
  let out = "";
  let err = "";
  const backups: string[][] = [];
  const code = await runEnrollmentCommand(args, {
    newKey: () => "a-new-key",
    newSigningKey: () => "a-pem\n",
    databasePath: "/data/people.sqlite",
    isBesideKey: (path) => path.startsWith("/keys/"),
    adminLink: async () => null,
    backup: async (from, to) => {
      backups.push([from, to]);
    },
    out: (text) => {
      out += text;
    },
    err: (text) => {
      err += text;
    },
    ...more,
  });
  return { code, out, err, backups };
}

describe("enrollment new-key", () => {
  it("prints a key alone on stdout, whatever the environment", async () => {
    const answer = await run(["new-key"], { databasePath: undefined });
    expect(answer).toMatchObject({ code: 0, out: "a-new-key\n", backups: [] });
    expect(answer.err).not.toContain("a-new-key");
    expect(answer.err).toContain("apart from the database's backups");
  });
});

describe("enrollment new-signing-key", () => {
  it("prints a key alone on stdout, as its file has it", async () => {
    const answer = await run(["new-signing-key"], { databasePath: undefined });
    expect(answer).toMatchObject({ code: 0, out: "a-pem\n", backups: [] });
    expect(answer.err).not.toContain("a-pem");
    expect(answer.err).toContain("apart from the database");
  });
});

describe("enrollment admin-link", () => {
  const admin = { id: "u-0123456789abcdef", name: "Alex" };
  const address = "https://mcp.example.com/enroll/join#a-secret";
  const made = (given: typeof admin | null) => ({
    adminLink: async () => ({ kind: "made", address, admin: given }) as const,
  });

  it("prints the link alone on stdout, and who it is for on stderr", async () => {
    const first = await run(["admin-link"], made(null));
    expect(first).toMatchObject({ code: 0, out: `${address}\n` });
    expect(first.err).toContain("becomes the admin");
    const again = await run(["admin-link", admin.id], made(admin));
    expect(again).toMatchObject({ code: 0, out: `${address}\n` });
    expect(again.err).toContain("Alex (u-0123456789abcdef)");
    for (const { err } of [first, again]) expect(err).not.toContain("secret");
  });

  it("gives the id it was given, and takes no more", async () => {
    const asked: (string | undefined)[] = [];
    const adminLink = async (id: string | undefined) => {
      asked.push(id);
      return null;
    };
    await run(["admin-link", "u-1"], { adminLink });
    await run(["admin-link"], { adminLink });
    for (const args of [["u-1", "u-2"], ["--help"]]) {
      const { code, err } = await run(["admin-link", ...args], { adminLink });
      expect({ code, err }).toEqual({ code: 1, err: USAGE });
    }
    expect(asked).toEqual(["u-1", undefined]);
  });

  it.each([
    [{ kind: "which", admins: [admin] }, "u-0123456789abcdef  Alex"],
    [{ kind: "no-such-admin", admins: [admin] }, "No admin has that id"],
    [{ kind: "no-such-admin", admins: [] }, "there is none yet"],
    [{ kind: "other-key" }, ENROLL_ENV.keyFile],
    [null, `${ENROLL_ENV.signIn}=passkeys`],
  ] as const)("says why there is none: %j", async (link, why) => {
    const { code, out, err } = await run(["admin-link"], {
      adminLink: async () => link,
    });
    expect({ code, out }).toEqual({ code: 1, out: "" });
    expect(err).toContain(why);
  });

  it.each([
    [new BesideError("missing"), "Start the server once"],
    [new BesideError("other-version"), "another version"],
    [new ConfigError("A_NAME is not set."), "A_NAME is not set."],
    [new Error("/a/path"), "could not be made"],
  ])("says what stopped it: %s", async (thrown, why) => {
    const { code, err } = await run(["admin-link"], {
      adminLink: () => Promise.reject(thrown),
    });
    expect(code).toBe(1);
    expect(err).toContain(why);
    expect(err).not.toContain("/a/path");
  });
});

describe("enrollment backup", () => {
  it("copies the database the environment names", async () => {
    const { code, out, backups } = await run(["backup", "copy.sqlite"]);
    expect({ code, out }).toEqual({ code: 0, out: "" });
    expect(backups).toEqual([["/data/people.sqlite", "copy.sqlite"]]);
  });

  it("isn't made in the sealing key's folder", async () => {
    const answer = await run(["backup", "/keys/copy.sqlite"]);
    expect(answer).toMatchObject({ code: 1, out: "", backups: [] });
    expect(answer.err).toContain("in the folder of the sealing key");
    expect(answer.err).not.toContain("/keys/");
  });

  it("needs the variable", async () => {
    const answer = await run(["backup", "x"], { databasePath: undefined });
    expect(answer.code).toBe(1);
    expect(answer.err).toContain(`${ENROLL_ENV.database} is not set`);
  });

  it.each([
    [new BackupExistsError(), /already; nothing was written/],
    [new BackupDamagedError(), /came out damaged, and was removed/],
    [new Error("EACCES: /secret/path"), /could not be made/],
  ])("says what to do when it fails, and no path", async (error, message) => {
    const { code, err } = await run(["backup", "x"], {
      backup: () => Promise.reject(error),
    });
    expect(code).toBe(1);
    expect(err).toMatch(message);
    expect(err).not.toContain("/secret/path");
  });
});

it.each([
  [],
  ["new-key", "x"],
  ["backup"],
  ["backup", ""],
  ["backup", "a", "b"],
  ["backup", "--help"],
  ["restore", "x"],
])("shows how it is used for %j %j %j", async (...args) => {
  const answer = await run(args.filter((arg) => arg !== undefined));
  expect(answer).toMatchObject({ code: 1, out: "", err: USAGE, backups: [] });
});
