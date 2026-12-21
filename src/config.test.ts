import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  ConfigError,
  type ConfigFiles,
  connectionFromEnv,
  ENV,
  forgetEnv,
  ONE_PERSON_ID,
  serverConfigFromEnv,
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
          `| \`${v.name}\` | ${v.required} | ${v.what}${v.secret ? " A secret." : ""} |`,
      ),
    );
  });
});

describe("serverConfigFromEnv", () => {
  const PRINCIPALS = JSON.stringify({
    principals: [
      {
        id: "ana",
        serverUrl: "https://actual.example.test",
        syncId: "sync-ana",
        apiKeyFile: "keys/ana",
      },
    ],
  });
  const read: string[] = [];
  const files: ConfigFiles = {
    readText: (path) => {
      read.push(path);
      return PRINCIPALS;
    },
    isFile: () => true,
  };
  const NO_FILES: ConfigFiles = {
    readText: () => {
      throw new Error("ENOENT");
    },
    isFile: () => false,
  };
  const FILE_ENV = {
    [ENV.principalsFile]: "/etc/mcp/principals.json",
    [ENV.principal]: "ana",
  };

  function refusalOf(
    env: Record<string, string | undefined>,
    given: ConfigFiles = files,
  ): Error {
    try {
      serverConfigFromEnv(env, given);
    } catch (thrown) {
      return thrown as Error;
    }
    throw new Error("expected a refusal");
  }

  it("makes a map of one from the one-person variables, the key held as a value", () => {
    const config = serverConfigFromEnv(
      { ...FULL, [ENV.encryptionPassword]: "pw" },
      NO_FILES,
    );
    expect(config).toEqual({
      form: "one person",
      principalId: ONE_PERSON_ID,
      map: {
        principals: [
          {
            id: ONE_PERSON_ID,
            serverUrl: "https://actual.example.test",
            syncId: "00000000-0000-4000-8000-000000000000",
            apiKey: { value: KEY },
            encryptionPassword: { value: "pw" },
          },
        ],
      },
      checkTimeoutMs: 12_000,
      readTimeoutMs: 60_000,
      idleMs: 300_000,
    });
  });

  it("reads the principals file, its secrets as paths from its folder", () => {
    const config = serverConfigFromEnv(FILE_ENV, files);
    expect(read.at(-1)).toBe("/etc/mcp/principals.json");
    expect(config.form).toBe("principals file");
    expect(config.principalId).toBe("ana");
    expect(config.map.principals[0]?.apiKey).toEqual({
      file: "/etc/mcp/keys/ana",
    });
  });

  it.each(ONE_PERSON_NAMES())(
    "refuses the principals file with %s also set, never echoing a value",
    (name) => {
      const error = refusalOf({ ...FILE_ENV, [name]: KEY });
      expect(error).toBeInstanceOf(ConfigError);
      expect(error.message).toMatch(/are both set/);
      expect(error.message).toContain(name);
      expect(error.message).not.toContain(KEY);
    },
  );

  it("refuses ACTUAL_PRINCIPAL without the file", () => {
    expect(refusalOf({ ...FULL, [ENV.principal]: "ana" }).message).toMatch(
      new RegExp(`^${ENV.principal} is set without ${ENV.principalsFile}`),
    );
  });

  it("refuses the file without ACTUAL_PRINCIPAL, or with a malformed one", () => {
    expect(refusalOf({ [ENV.principalsFile]: "/p.json" }).message).toMatch(
      new RegExp(`^${ENV.principal} is not set\\.`),
    );
    const error = refusalOf({ ...FILE_ENV, [ENV.principal]: KEY });
    expect(error.message).toMatch(new RegExp(`^${ENV.principal} is wrong\\.`));
    expect(error.message).not.toContain(KEY);
  });

  it("refuses an empty principals file variable", () => {
    expect(refusalOf({ ...FULL, [ENV.principalsFile]: " " }).message).toMatch(
      /set but empty/,
    );
  });

  it("refuses a file it can't read, or a malformed one, naming the variable", () => {
    expect(refusalOf(FILE_ENV, NO_FILES).message).toMatch(
      new RegExp(
        `^${ENV.principalsFile} is wrong\\. The file could not be read`,
      ),
    );
    const malformed: ConfigFiles = { readText: () => KEY, isFile: () => true };
    const error = refusalOf(FILE_ENV, malformed);
    expect(error.message).toBe(
      `${ENV.principalsFile} is wrong. It is not valid JSON.`,
    );
  });

  it.each([
    [ENV.readTimeout, "readTimeoutMs", "90", 90_000],
    [ENV.idle, "idleMs", "5", 5000],
  ] as const)("reads %s", (name, field, value, ms) => {
    expect(
      serverConfigFromEnv({ ...FULL, [name]: value }, NO_FILES)[field],
    ).toBe(ms);
  });

  it.each([ENV.readTimeout, ENV.idle])("refuses a malformed %s", (name) => {
    expect(refusalOf({ ...FULL, [name]: "0" }).message).toMatch(
      new RegExp(`^${name} is wrong\\.`),
    );
  });
});

function ONE_PERSON_NAMES(): string[] {
  return [ENV.serverUrl, ENV.apiKey, ENV.syncId, ENV.encryptionPassword];
}
