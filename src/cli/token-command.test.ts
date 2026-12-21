import { describe, expect, it } from "vitest";
import { hashToken, isToken, parseTokensFile } from "../auth/tokens-file.js";
import { ConfigError } from "../config.js";
import { FileLockedError, type LockedFile } from "./locked-file.js";
import { runTokenCommand, USAGE } from "./token-command.js";

function setup(initial: string | null = null) {
  let text = initial;
  let out = "";
  let err = "";
  const tokensFile: LockedFile = {
    read: () => text,
    update: (change) => {
      text = change(text);
    },
  };
  const deps = {
    tokensFile,
    principalIds: () => ["ana", "ben"],
    now: () => new Date("2026-12-21T10:00:00Z"),
    out: (more: string) => {
      out += more;
    },
    err: (more: string) => {
      err += more;
    },
  };
  return {
    deps,
    text: () => text,
    /** Runs a command; what it printed, this time only. */
    run(...args: string[]) {
      out = "";
      err = "";
      const code = runTokenCommand(args, deps);
      return { code, out, err };
    },
  };
}

describe("token create", () => {
  it("prints the token once, alone on stdout, and keeps only its hash", () => {
    const { run, text } = setup();
    const { code, out, err } = run("create", "ana", "--name", "Ana's laptop");
    const token = out.trimEnd();
    expect(code).toBe(0);
    expect(isToken(token)).toBe(true);
    expect(err).not.toContain(token);
    expect(text()).not.toContain(token);
    expect(parseTokensFile(text() ?? "")).toEqual([
      {
        principal: "ana",
        name: "Ana's laptop",
        sha256: hashToken(token).toString("hex"),
        createdAt: "2026-12-21T10:00:00.000Z",
      },
    ]);
  });

  it("adds to the tokens there are: one person may have several", () => {
    const { run, text } = setup();
    run("create", "ana");
    run("create", "ana");
    run("create", "ben");
    expect(
      parseTokensFile(text() ?? "").map((entry) => entry.principal),
    ).toEqual(["ana", "ana", "ben"]);
  });

  it("refuses a person the principals file doesn't have", () => {
    const { run, text } = setup();
    expect(run("create", "cleo")).toMatchObject({ code: 1, out: "" });
    expect(text()).toBeNull();
  });

  it("refuses a name that isn't one printable line", () => {
    const { run, text } = setup();
    expect(run("create", "ana", "--name", "a\nb").code).toBe(1);
    expect(text()).toBeNull();
  });
});

describe("token list", () => {
  it("prints each token's id, person, time and name, never a hash", () => {
    const { run, text } = setup();
    run("create", "ana", "--name", "laptop");
    const [entry] = parseTokensFile(text() ?? "");
    const { code, out } = run("list");
    expect(code).toBe(0);
    expect(out).toBe(
      `${entry?.sha256.slice(0, 12)}\tana\t2026-12-21T10:00:00.000Z\tlaptop\n`,
    );
  });

  it("says when there are none", () => {
    expect(setup().run("list")).toEqual({
      code: 0,
      out: "",
      err: "There are no tokens.\n",
    });
  });
});

describe("token revoke", () => {
  it("removes the one token, and warns when it was the last", () => {
    const { run, text } = setup();
    run("create", "ana");
    run("create", "ben");
    const [anas, bens] = run("list")
      .out.split("\n")
      .map((line) => line.split("\t")[0] ?? "");
    const first = run("revoke", anas ?? "");
    expect(first.code).toBe(0);
    expect(first.err).not.toMatch(/No tokens are left/);
    expect(
      parseTokensFile(text() ?? "").map((entry) => entry.principal),
    ).toEqual(["ben"]);
    expect(run("revoke", bens ?? "").err).toMatch(/No tokens are left/);
    expect(parseTokensFile(text() ?? "")).toEqual([]);
  });

  it("fails on an id no token has, changing nothing", () => {
    const { run, text } = setup();
    run("create", "ana");
    const before = text();
    expect(run("revoke", "0".repeat(12)).code).toBe(1);
    // The start of an id is not that id.
    expect(run("revoke", "").code).toBe(1);
    expect(text()).toBe(before);
  });

  it("refuses an id two tokens share, rather than revoke both", () => {
    const entry = (end: string) => ({
      principal: "ana",
      name: "x",
      sha256: `${"a".repeat(63)}${end}`,
      createdAt: "2026-12-21T10:00:00Z",
    });
    const { run, text } = setup(
      JSON.stringify({ tokens: [entry("1"), entry("2")] }),
    );
    const before = text();
    expect(run("revoke", "a".repeat(12)).code).toBe(1);
    expect(text()).toBe(before);
  });
});

describe("the token command", () => {
  it.each([
    [[]],
    [["create"]],
    [["create", "ana", "ben"]],
    [["list", "ana"]],
    [["list", "--name", "x"]],
    [["revoke"]],
    [["revoke", "a", "b"]],
    [["destroy", "ana"]],
    [["create", "ana", "--force"]],
  ])("explains itself on %j", (args) => {
    const { run, text } = setup();
    expect(run(...args)).toEqual({ code: 1, out: "", err: USAGE });
    expect(text()).toBeNull();
  });

  it("won't touch a malformed file, and says what is wrong", () => {
    const { run, text } = setup("{}");
    const { code, err } = run("create", "ana");
    expect(code).toBe(1);
    expect(err).toMatch(/^ACTUAL_TOKENS_FILE is wrong\. It must be/);
    expect(text()).toBe("{}");
  });

  it("passes on what is wrong with the principals file or the lock", () => {
    const { deps } = setup();
    const errors: string[] = [];
    const err = (text: string) => errors.push(text);
    const failing = (error: Error) => () => {
      throw error;
    };
    runTokenCommand(["create", "ana"], {
      ...deps,
      err,
      principalIds: failing(new ConfigError("The file is wrong.")),
    });
    runTokenCommand(["create", "ana"], {
      ...deps,
      err,
      tokensFile: { read: () => null, update: failing(new FileLockedError()) },
    });
    runTokenCommand(["list"], {
      ...deps,
      err,
      tokensFile: {
        read: failing(Object.assign(new Error("/a/path"), { code: "EACCES" })),
        update: () => undefined,
      },
    });
    expect(errors[0]).toBe("The file is wrong.\n");
    expect(errors[1]).toMatch(/being changed by another command/);
    expect(errors[2]).toMatch(/\(EACCES\)/);
    expect(errors[2]).not.toContain("/a/path");
  });
});
