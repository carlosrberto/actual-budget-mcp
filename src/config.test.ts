import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { OAUTH_ENV } from "./auth/oauth-mode.js";
import { OIDC_ENV } from "./auth/oidc-mode.js";
import { TOKENS_ENV } from "./auth/tokens-mode.js";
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
  variableOf,
} from "./config.js";
import { ENROLL_ENV } from "./enrollment/variables.js";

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
      [ENV, TOKENS_ENV, OIDC_ENV, OAUTH_ENV, ENROLL_ENV]
        .flatMap((names) => Object.values(names))
        .sort(),
    );
  });

  it("has an auth mode's own as the mode describes them, a secret included", () => {
    const own = { name: "ACTUAL_X", what: "A password." };
    const needed = { ...own, required: true };
    expect(variableOf(["x"], { ...needed, secret: true })).toEqual({
      ...own,
      required: "HTTP, `x`",
      secret: true,
    });
    expect(variableOf(["x", "y"], needed).required).toBe("HTTP, `x` or `y`");
    expect(variableOf(["x"], { ...own, required: false })).toEqual({
      ...own,
      required: "no",
      secret: false,
    });
  });

  it("is the table in docs/settings.md, row for row: name, required, what, and the secret mark", () => {
    const page = readFileSync(
      new URL("../docs/settings.md", import.meta.url),
      "utf8",
    );
    const rows = page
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

describe("ACTUAL_WRITES", () => {
  const files: ConfigFiles = {
    readText: () => {
      throw new Error("no file in this test");
    },
    isFile: () => false,
    realPath: (path) => path,
  };
  const writesWith = (value: string | undefined) =>
    serverConfigFromEnv({ ...FULL, [ENV.writes]: value }, files).map
      .principals[0]?.budgets[0]?.writes;

  it("is off unless it says true", () => {
    expect(writesWith(undefined)).toBe(false);
    expect(writesWith("false")).toBe(false);
    expect(writesWith("true")).toBe(true);
    expect(writesWith(" true\n")).toBe(true);
  });

  it.each(["", " ", "1", "yes", "TRUE", "on", "0"])(
    "refuses %j, which is neither",
    (value) => {
      expect(() => writesWith(value)).toThrow(
        /^ACTUAL_WRITES is wrong\. It must be true or false/,
      );
    },
  );
});

describe("serverConfigFromEnv", () => {
  const PRINCIPALS = JSON.stringify({
    principals: [
      {
        id: "user-a",
        serverUrl: "https://actual.example.test",
        syncId: "sync-user-a",
        apiKeyFile: "keys/user-a",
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
    realPath: (path) => path,
  };
  const NO_FILES: ConfigFiles = {
    readText: () => {
      throw new Error("ENOENT");
    },
    isFile: () => false,
    realPath: (path) => path,
  };
  const FILE_ENV = {
    [ENV.principalsFile]: "/etc/mcp/principals.json",
    [ENV.principal]: "user-a",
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
      transport: "stdio",
      form: "one user",
      principalId: ONE_PERSON_ID,
      map: {
        principals: [
          {
            id: ONE_PERSON_ID,
            budgets: [
              {
                name: null,
                serverUrl: "https://actual.example.test",
                syncId: "00000000-0000-4000-8000-000000000000",
                apiKey: { value: KEY },
                encryptionPassword: { value: "pw" },
                writes: false,
              },
            ],
          },
        ],
      },
      checkTimeoutMs: 12_000,
      readTimeoutMs: 60_000,
    });
  });

  it("reads the principals file, its secrets as paths from its folder", () => {
    const config = serverConfigFromEnv(FILE_ENV, files);
    expect(read.at(-1)).toBe("/etc/mcp/principals.json");
    expect(config.form).toBe("principals file");
    expect(config).toMatchObject({ transport: "stdio", principalId: "user-a" });
    expect(config.map.principals[0]?.budgets[0]?.apiKey).toEqual({
      file: "/etc/mcp/keys/user-a",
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
    expect(refusalOf({ ...FULL, [ENV.principal]: "user-a" }).message).toMatch(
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
    const malformed: ConfigFiles = {
      readText: () => KEY,
      isFile: () => true,
      realPath: (path) => path,
    };
    const error = refusalOf(FILE_ENV, malformed);
    expect(error.message).toBe(
      `${ENV.principalsFile} is wrong. It is not valid JSON.`,
    );
  });

  it("reads ACTUAL_READ_TIMEOUT_SECONDS", () => {
    expect(
      serverConfigFromEnv({ ...FULL, [ENV.readTimeout]: "90" }, NO_FILES)
        .readTimeoutMs,
    ).toBe(90_000);
  });

  it("refuses a malformed ACTUAL_READ_TIMEOUT_SECONDS", () => {
    expect(refusalOf({ ...FULL, [ENV.readTimeout]: "0" }).message).toMatch(
      new RegExp(`^${ENV.readTimeout} is wrong\\.`),
    );
  });
});

describe("serverConfigFromEnv over HTTP", () => {
  const PRINCIPALS = JSON.stringify({
    principals: ["user-a", "user-b"].map((id) => ({
      id,
      serverUrl: "https://actual.example.test",
      syncId: `sync-${id}`,
      apiKeyFile: `keys/${id}`,
    })),
  });
  const token = (principal: string, digit: string) => ({
    principal,
    name: "laptop",
    sha256: digit.repeat(64),
    createdAt: "2026-12-21T10:00:00Z",
  });
  const filesWith = (tokens: string): ConfigFiles => ({
    readText: (path) => (path === "/etc/mcp/tokens.json" ? tokens : PRINCIPALS),
    isFile: () => true,
    realPath: (path) => path,
  });
  const TOKENS = JSON.stringify({ tokens: [token("user-a", "a")] });
  const HTTP_ENV = {
    [ENV.principalsFile]: "/etc/mcp/principals.json",
    [ENV.httpPort]: "8080",
    [TOKENS_ENV.tokensFile]: "/etc/mcp/tokens.json",
  };

  function refusalOf(
    env: Record<string, string | undefined>,
    tokens = TOKENS,
  ): string {
    try {
      serverConfigFromEnv(env, filesWith(tokens));
    } catch (thrown) {
      expect(thrown).toBeInstanceOf(ConfigError);
      return (thrown as Error).message;
    }
    throw new Error("expected a refusal");
  }

  it("serves everyone in the principals file, on this machine only by default", () => {
    const config = serverConfigFromEnv(HTTP_ENV, filesWith(TOKENS));
    expect(config).toMatchObject({
      transport: "http",
      form: "principals file",
      port: 8080,
      address: "127.0.0.1",
      allowedHosts: [],
      allowedOrigins: [],
      auth: { mode: "tokens", tokensFile: "/etc/mcp/tokens.json" },
      readTimeoutMs: 60_000,
    });
    expect(config.map.principals.map((p) => p.id)).toEqual([
      "user-a",
      "user-b",
    ]);
  });

  it("reads the address and the allowed names", () => {
    expect(
      serverConfigFromEnv(
        {
          ...HTTP_ENV,
          [ENV.httpAddress]: "0.0.0.0",
          [ENV.httpAllowedHosts]: "MCP.example.com, 192.0.2.7",
          [ENV.httpAllowedOrigins]:
            "https://client.example, http://192.0.2.8:3000",
        },
        filesWith(TOKENS),
      ),
    ).toMatchObject({
      address: "0.0.0.0",
      allowedHosts: ["mcp.example.com", "192.0.2.7"],
      allowedOrigins: ["https://client.example", "http://192.0.2.8:3000"],
    });
  });

  it.each([
    "",
    "*",
    "null",
    "client.example",
    "https://client.example/",
    "https://client.example/mcp",
    "https://client.example:443",
    "https://Client.example",
    "https://*.example",
    "ftp://client.example",
    "https://client.example,",
  ])("refuses the allowed origins %j", (origins) => {
    expect(
      refusalOf({ ...HTTP_ENV, [ENV.httpAllowedOrigins]: origins }),
    ).toMatch(new RegExp(`^${ENV.httpAllowedOrigins} is wrong\\.`));
  });

  it.each(["", "0", "65536", "http", "80.5", "-1"])(
    "refuses the port %j",
    (port) => {
      expect(refusalOf({ ...HTTP_ENV, [ENV.httpPort]: port })).toMatch(
        new RegExp(`^${ENV.httpPort} is wrong\\.`),
      );
    },
  );

  it.each(["", "localhost", "example.com", "1.2.3"])(
    "refuses the address %j",
    (address) => {
      expect(refusalOf({ ...HTTP_ENV, [ENV.httpAddress]: address })).toMatch(
        new RegExp(`^${ENV.httpAddress} is wrong\\.`),
      );
    },
  );

  it.each([
    "",
    "*",
    "*.example.com",
    "https://mcp.example.com",
    "mcp.example.com:8080",
    "mcp.example.com/mcp",
    "mcp.example.com,",
  ])("refuses the allowed names %j", (hosts) => {
    expect(refusalOf({ ...HTTP_ENV, [ENV.httpAllowedHosts]: hosts })).toMatch(
      new RegExp(`^${ENV.httpAllowedHosts} is wrong\\.`),
    );
  });

  it.each([TOKENS_ENV.tokensFile, ENV.principalsFile])("needs %s", (name) => {
    expect(refusalOf({ ...HTTP_ENV, [name]: undefined })).toMatch(
      new RegExp(`^${name} is not set\\.`),
    );
  });

  it.each([ENV.principal, ENV.startTimeout])(
    "refuses %s, which only stdio reads",
    (name) => {
      expect(refusalOf({ ...HTTP_ENV, [name]: "user-a" })).toBe(
        `${name} can't be used with ${ENV.httpPort}: only stdio reads it.`,
      );
    },
  );

  it.each(ONE_PERSON_NAMES())("refuses %s beside the file", (name) => {
    expect(refusalOf({ ...HTTP_ENV, [name]: "x" })).toMatch(/are both set/);
  });

  it("takes the auth mode by name, and refuses one it doesn't have", () => {
    expect(
      serverConfigFromEnv(
        { ...HTTP_ENV, [ENV.authMode]: "tokens" },
        filesWith(TOKENS),
      ),
    ).toMatchObject({ auth: { mode: "tokens" } });
    for (const mode of ["", "none", "toString"]) {
      expect(refusalOf({ ...HTTP_ENV, [ENV.authMode]: mode })).toBe(
        `${ENV.authMode} is wrong. It must be one of: tokens, oidc, oauth.`,
      );
    }
  });

  it.each([
    ENV.authMode,
    TOKENS_ENV.tokensFile,
    OIDC_ENV.oidcIssuer,
    OIDC_ENV.oidcPublicUrl,
    OIDC_ENV.oidcAudience,
    OIDC_ENV.oidcClaim,
    OIDC_ENV.oidcScopes,
    ...Object.values(OAUTH_ENV),
    ENV.httpAddress,
    ENV.httpAllowedHosts,
    ENV.httpAllowedOrigins,
  ])("refuses %s over stdio, which doesn't read it", (name) => {
    expect(refusalOf({ ...FULL, [name]: "x" })).toBe(
      `${name} can't be used without ${ENV.httpPort}: only HTTP reads it.`,
    );
  });

  describe("with the oidc mode", () => {
    const people = (identity?: string) =>
      JSON.stringify({
        principals: [
          {
            ...JSON.parse(PRINCIPALS).principals[0],
            ...(identity === undefined ? {} : { oidcIdentity: identity }),
          },
        ],
      });
    const SIGNED_IN = {
      [ENV.principalsFile]: "/etc/mcp/principals.json",
      [ENV.httpPort]: "8080",
      [ENV.httpAllowedHosts]: "mcp.example.com",
      [ENV.authMode]: "oidc",
      [OIDC_ENV.oidcIssuer]: "https://id.example.test",
      [OIDC_ENV.oidcPublicUrl]: "https://mcp.example.com/mcp",
    };
    const configOf = (
      env: Record<string, string | undefined>,
      principals = people("subject-a"),
    ) =>
      serverConfigFromEnv(env, {
        readText: (path) => {
          if (path !== "/etc/mcp/principals.json") throw new Error("ENOENT");
          return principals;
        },
        isFile: () => true,
        realPath: (path) => path,
      });

    it("reads its settings, and no tokens file though the image names one", () => {
      const env = {
        ...SIGNED_IN,
        [TOKENS_ENV.tokensFile]: "/data/tokens.json",
      };
      expect(configOf(env)).toMatchObject({
        transport: "http",
        auth: {
          mode: "oidc",
          issuer: "https://id.example.test",
          publicUrl: "https://mcp.example.com/mcp",
          claim: ["sub"],
        },
      });
    });

    it("may be tried on this machine, by any of its own names", () => {
      for (const name of ["localhost", "127.0.0.1", "[::1]"]) {
        const env = {
          ...SIGNED_IN,
          [OIDC_ENV.oidcPublicUrl]: `http://${name}:8080/mcp`,
        };
        expect(configOf(env)).toMatchObject({ transport: "http" });
      }
    });

    it.each([
      [OIDC_ENV.oidcIssuer, undefined, /is not set\. The OAuth provider/],
      [OIDC_ENV.oidcIssuer, "http://id.example.test", /is wrong/],
      [OIDC_ENV.oidcPublicUrl, undefined, /is not set/],
      [OIDC_ENV.oidcPublicUrl, "https://other.example.com/mcp", /names a host/],
      [OIDC_ENV.oidcPublicUrl, "https://mcp.example.com/", /must end in \/mcp/],
      [OIDC_ENV.oidcAudience, "", /is wrong/],
      [OIDC_ENV.oidcClaim, "", /is wrong/],
      [OIDC_ENV.oidcScopes, "", /is wrong/],
    ])("refuses %s as %j, by its name", (name, value, why) => {
      const wrong = () => configOf({ ...SIGNED_IN, [name]: value });
      expect(wrong).toThrow(ConfigError);
      expect(wrong).toThrow(new RegExp(`^${name} `));
      expect(wrong).toThrow(why);
    });

    it("refuses a principals file where no one can sign in", () => {
      expect(() => configOf(SIGNED_IN, people())).toThrow(
        new RegExp(`^${ENV.principalsFile} has no oidcIdentity`),
      );
    });

    it("refuses its settings in the tokens mode: the mode was forgotten", () => {
      const env = {
        ...HTTP_ENV,
        [OIDC_ENV.oidcIssuer]: "https://id.example.test",
      };
      expect(refusalOf(env)).toBe(
        `${OIDC_ENV.oidcIssuer} can't be used with the tokens mode, only with oidc or oauth. Either set ${ENV.authMode} to oidc or oauth, or unset ${OIDC_ENV.oidcIssuer}.`,
      );
    });
  });

  it("refuses to serve no one: a tokens file with no tokens", () => {
    expect(refusalOf(HTTP_ENV, '{"tokens":[]}')).toMatch(/has no tokens/);
  });

  it("refuses a token for someone the principals file doesn't have", () => {
    const tokens = JSON.stringify({
      tokens: [token("user-a", "a"), token("user-c", "c")],
    });
    expect(refusalOf(HTTP_ENV, tokens)).toMatch(
      /tokens\[1\] is for "user-c", who isn't in/,
    );
  });

  it("refuses a malformed tokens file, or one token for two people", () => {
    expect(refusalOf(HTTP_ENV, "abm_secret")).toBe(
      `${TOKENS_ENV.tokensFile} is wrong. It is not valid JSON.`,
    );
    const tokens = JSON.stringify({
      tokens: [token("user-a", "a"), token("user-b", "a")],
    });
    expect(refusalOf(HTTP_ENV, tokens)).toMatch(/are the same token/);
  });
});

function ONE_PERSON_NAMES(): string[] {
  return [ENV.serverUrl, ENV.apiKey, ENV.syncId, ENV.encryptionPassword];
}
