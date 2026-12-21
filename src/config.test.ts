import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  ConfigError,
  connectionFromEnv,
  ENV,
  forgetEnv,
  startTimeoutMsFromEnv,
  unreadVariables,
  VARIABLES,
} from "./config.js";

const KEY = `actual_${"B".repeat(43)}`;
const FULL = {
  [ENV.serverUrl]: "https://actual.example.test",
  [ENV.apiKey]: KEY,
  [ENV.syncId]: "00000000-0000-4000-8000-000000000000",
};

function refusal(env: Record<string, string | undefined>): Error {
  try {
    connectionFromEnv(env);
  } catch (thrown) {
    return thrown as Error;
  }
  throw new Error("expected a refusal");
}

describe("connectionFromEnv", () => {
  it("reads the connection", () => {
    expect(connectionFromEnv(FULL)).toEqual({
      serverUrl: "https://actual.example.test",
      credential: { kind: "api-key", key: KEY },
      syncId: "00000000-0000-4000-8000-000000000000",
    });
  });

  it("trims what was pasted with spaces around it", () => {
    expect(
      connectionFromEnv({
        [ENV.serverUrl]: " https://actual.example.test\n",
        [ENV.apiKey]: ` ${KEY} `,
        [ENV.syncId]: "\t00000000-0000-4000-8000-000000000000 ",
      }),
    ).toEqual(connectionFromEnv(FULL));
  });

  it("takes the encryption password when set", () => {
    expect(
      connectionFromEnv({ ...FULL, [ENV.encryptionPassword]: "pw" }),
    ).toMatchObject({ encryptionPassword: "pw" });
  });

  it.each([ENV.serverUrl, ENV.apiKey, ENV.syncId])(
    "refuses to start without %s, naming it, saying what it is, and no value",
    (name) => {
      for (const value of [undefined, "", " "]) {
        const error = refusal({ ...FULL, [name]: value });
        expect(error).toBeInstanceOf(ConfigError);
        expect(error.message).toMatch(new RegExp(`^${name} is not set\\. `));
        expect(error.message).toContain(
          VARIABLES.find((v) => v.name === name)?.what,
        );
        expect(error.message).not.toContain(KEY);
      }
    },
  );

  it.each([
    [ENV.serverUrl, "actual.example.test", "http:// or https://"],
    [
      ENV.serverUrl,
      `https://me:${KEY}@actual.example.test`,
      "user or password",
    ],
    [ENV.apiKey, "my-server-password", "API key"],
    [ENV.apiKey, `actual_${"B".repeat(40)}`, "API key"],
    [ENV.syncId, "My Budget", "Sync ID"],
  ])(
    "refuses a malformed %s, naming it, without its value",
    (name, value, says) => {
      const error = refusal({ ...FULL, [name]: value });
      expect(error).toBeInstanceOf(ConfigError);
      expect(error.message).toMatch(new RegExp(`^${name} is wrong\\. `));
      expect(error.message).toContain(says);
      expect(error.message).not.toContain(value);
      expect(error.message).not.toContain(KEY);
    },
  );

  it.each([
    ["empty", ""],
    ["blank", " \t "],
  ])("refuses an encryption password that is set but %s", (_, value) => {
    expect(() =>
      connectionFromEnv({ ...FULL, [ENV.encryptionPassword]: value }),
    ).toThrow(ConfigError);
  });

  it("keeps spaces inside an encryption password as they are", () => {
    expect(
      connectionFromEnv({ ...FULL, [ENV.encryptionPassword]: " two words " }),
    ).toMatchObject({ encryptionPassword: " two words " });
  });
});

describe("unreadVariables", () => {
  it("is empty when only this server's variables are set", () => {
    expect(
      unreadVariables({
        ...FULL,
        [ENV.encryptionPassword]: "pw",
        PATH: "/bin",
      }),
    ).toEqual([]);
  });

  it("names each ACTUAL_ variable not read, with what to set instead, never its value", () => {
    const warnings = unreadVariables({
      ...FULL,
      ACTUAL_PASSWORD: "invented-server-password",
      ACTUAL_BUDGET_SYNC_ID: "invented-id",
      ACTUAL_SYNCID: "typo",
    });
    expect(warnings).toEqual([
      expect.stringMatching(/^ACTUAL_BUDGET_SYNC_ID .*ACTUAL_SYNC_ID/),
      expect.stringMatching(
        /^ACTUAL_PASSWORD .*never takes the server password/,
      ),
      "ACTUAL_SYNCID is set but not read by this server.",
    ]);
    const text = warnings.join("\n");
    for (const value of ["invented-server-password", "invented-id", "typo"]) {
      expect(text).not.toContain(value);
    }
  });
});

describe("startTimeoutMsFromEnv", () => {
  it("is 12 seconds when unset", () => {
    expect(startTimeoutMsFromEnv({})).toBe(12_000);
  });

  it.each([
    ["1", 1000],
    [" 30 ", 30_000],
    ["600", 600_000],
  ])("reads %j as %i ms", (value, ms) => {
    expect(startTimeoutMsFromEnv({ [ENV.startTimeout]: value })).toBe(ms);
  });

  it.each(["", "0", "601", "1.5", "-3", "12s", "soon"])(
    "refuses %j, naming the variable",
    (value) => {
      expect(() =>
        startTimeoutMsFromEnv({ [ENV.startTimeout]: value }),
      ).toThrow(new RegExp(`^${ENV.startTimeout} is wrong\\.`));
    },
  );
});

describe("forgetEnv", () => {
  it("removes every ACTUAL_ variable, read or not, and nothing else", () => {
    const env: Record<string, string | undefined> = {
      ...FULL,
      [ENV.encryptionPassword]: "pw",
      ACTUAL_PASSWORD: "invented-server-password",
      ACTUAL_APIKEY: "a-mistyped-secret",
      PATH: "/bin",
    };
    forgetEnv(env);
    expect(env).toEqual({ PATH: "/bin" });
  });
});

describe("VARIABLES", () => {
  it("lists exactly the variables read", () => {
    expect(VARIABLES.map((v) => v.name).sort()).toEqual(
      Object.values(ENV).sort(),
    );
  });

  it("is the README's configuration table, row for row: name, required, what, and the secret mark", () => {
    const readme = readFileSync(
      new URL("../README.md", import.meta.url),
      "utf8",
    );
    const rows = readme
      .split("\n")
      .filter((line) => /^\| `ACTUAL_[A-Z_]+` \|/.test(line));
    expect(rows).toEqual(
      VARIABLES.map(
        (v) =>
          `| \`${v.name}\` | ${v.required ? "yes" : "no"} | ${v.what}${v.secret ? " A secret." : ""} |`,
      ),
    );
  });
});
