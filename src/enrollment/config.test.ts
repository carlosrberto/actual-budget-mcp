// The page's settings through the server's own configuration: each one
// missing, empty or malformed refuses to start, as does the page with a
// mode or a transport that can't have it.

import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { OAUTH_ENV } from "../auth/oauth-mode.js";
import { OIDC_ENV } from "../auth/oidc-mode.js";
import { TOKENS_ENV } from "../auth/tokens-mode.js";
import { ConfigError, ENV, serverConfigFromEnv } from "../config.js";
import { newSigningKey } from "../connections/signing-key.js";
import { sealingKeysFrom } from "../storage/key-file.js";
import { ENROLL_ENV } from "./variables.js";

const KEY_LINE = Buffer.alloc(32, 7).toString("base64url");
const FILES: Record<string, string> = {
  "/keys/sealing": `${KEY_LINE}\n`,
  "/keys/signing": newSigningKey(),
  "/data/signing": newSigningKey(),
  "/keys/bad": "a-short-key\n",
  "/keys/client-secret": "client secret\n",
  "/keys/empty": "\n",
  "/keys/two-lines": "one\ntwo\n",
  "/keys/details.json": '[{"label":"Client ID","value":"an-id"}]',
  "/keys/bad-details.json": '[{"label":"Client ID"}]',
  "/keys/secret-details.json":
    '[{"label":"Client secret","valueFile":"details-secret","secret":true}]',
  "/keys/details-secret": "the details' secret\n",
  "/keys/empty-details.json":
    '[{"label":"Client secret","valueFile":"/keys/empty","secret":true}]',
  "/keys/key-details.json": '[{"label":"Key","valueFile":"sealing"}]',
  "/keys/linked-key-details.json": '[{"label":"Key","valueFile":"/data/link"}]',
  "/keys/database-details.json":
    '[{"label":"People","valueFile":"/linked/people.sqlite"}]',
  "/keys/page-secret-details.json":
    '[{"label":"Secret","valueFile":"client-secret"}]',
  "/keys/missing-details.json":
    '[{"label":"Client secret","valueFile":"/keys/none","secret":true}]',
  "/data/people.sqlite": "SQLite format 3",
  "/data/sealing": `${KEY_LINE}\n`,
  "/data/deep/sealing": `${KEY_LINE}\n`,
  "/elsewhere/link": `${KEY_LINE}\n`,
  "/data/link": `${KEY_LINE}\n`,
  "/database/sealing": `${KEY_LINE}\n`,
  "/etc/principals.json": JSON.stringify({
    principals: [
      {
        id: "user-a",
        serverUrl: "https://actual.example.test",
        syncId: "sync-a",
        apiKeyFile: "/keys/a",
      },
    ],
  }),
};
/** Links, and where they lead. */
const LINKS: Record<string, string> = {
  "/elsewhere/link": "/data/sealing",
  "/data/link": "/keys/sealing",
  "/linked": "/data",
};
const FOLDERS = ["/data", "/data/deep", "/keys", "/elsewhere", "/database"];

const PAGE: Record<string, string | undefined> = {
  [ENV.httpPort]: "8080",
  [ENV.httpAllowedHosts]: "mcp.example.com",
  [ENV.authMode]: "oidc",
  [OIDC_ENV.oidcIssuer]: "https://id.example.test",
  [OIDC_ENV.publicUrl]: "https://mcp.example.com/mcp",
  [OIDC_ENV.oidcAudience]: "mcp-client",
  [ENROLL_ENV.database]: "/data/people.sqlite",
  [ENROLL_ENV.keyFile]: "/keys/sealing",
  [ENROLL_ENV.serverUrl]: "https://actual.example.test",
  [ENROLL_ENV.clientId]: "the-page",
  [ENROLL_ENV.allowed]: "budgets, family",
  [ENROLL_ENV.admins]: "admins",
};

function configOf(change: Record<string, string | undefined> = {}) {
  return serverConfigFromEnv(
    { ...PAGE, ...change },
    {
      readText: (path) => {
        const text = FILES[path];
        if (text === undefined) throw new Error(`ENOENT ${path}`);
        return text;
      },
      isFile: () => true,
      realPath: (path) => {
        const real = LINKS[path] ?? path;
        if (!FOLDERS.includes(real) && FILES[real] === undefined) {
          throw new Error(`ENOENT ${path}`);
        }
        return real;
      },
    },
  );
}

const enrollmentOf = (change: Record<string, string | undefined> = {}) => {
  const config = configOf(change);
  return config.transport === "http" ? config.enrollment : null;
};

function refusalOf(change: Record<string, string | undefined>): string {
  try {
    configOf(change);
  } catch (thrown) {
    if (thrown instanceof ConfigError) return thrown.message;
    throw thrown;
  }
  throw new Error("expected a refusal");
}

describe("the page's settings", () => {
  it("are read, with what can be left out by default", () => {
    expect(enrollmentOf()).toEqual({
      databasePath: "/data/people.sqlite",
      sealerWith: expect.any(Function),
      rowSealer: expect.objectContaining({ seal: expect.any(Function) }),
      serverUrl: "https://actual.example.test",
      provider: {
        client: { id: "the-page" },
        scopes: ["openid", "profile", "email"],
        rule: {
          claim: ["groups"],
          allowed: ["budgets", "family"],
          admins: ["admins"],
        },
      },
      passkeys: null,
      details: [],
    });
  });

  it("give a sealer with the key file's keys, and not the keys", () => {
    const config = enrollmentOf();
    const [key] = sealingKeysFrom(Buffer.alloc(32, 7).toString("base64url"));
    expect(config?.sealerWith(randomBytes).currentKeyId).toBe(key.id);
  });

  it("are read as given", () => {
    expect(
      enrollmentOf({
        [ENROLL_ENV.database]: "/linked/people.sqlite",
        [ENROLL_ENV.clientSecretFile]: "/keys/client-secret",
        [ENROLL_ENV.scopes]: "groups openid",
        [ENROLL_ENV.claim]: "/realm_access/roles",
        [ENROLL_ENV.detailsFile]: "/keys/details.json",
      }),
    ).toMatchObject({
      databasePath: "/data/people.sqlite",
      provider: {
        client: { id: "the-page", secret: "client secret" },
        scopes: ["groups", "openid"],
        rule: { claim: ["realm_access", "roles"] },
      },
      details: [
        {
          client: null,
          details: [
            { label: "Client ID", value: "an-id", secret: false, note: false },
          ],
        },
      ],
    });
  });

  it("read a detail's value from the file it names, by the list's folder", () => {
    expect(
      enrollmentOf({ [ENROLL_ENV.detailsFile]: "/keys/secret-details.json" })
        ?.details,
    ).toEqual([
      {
        client: null,
        details: [
          {
            label: "Client secret",
            value: "the details' secret",
            secret: true,
            note: false,
          },
        ],
      },
    ]);
  });

  it("refuse a detail's value from the page's own client secret", () => {
    const message = refusalOf({
      [ENROLL_ENV.clientSecretFile]: "/keys/client-secret",
      [ENROLL_ENV.detailsFile]: "/keys/page-secret-details.json",
    });
    expect(message).toMatch(/entry 1 has a "valueFile" that is one of/);
    expect(message).not.toContain("client secret");
  });

  it.each([
    [ENROLL_ENV.database, "", /is not set/],
    [ENROLL_ENV.database, "/nowhere/people.sqlite", /folder isn't there/],
    [ENROLL_ENV.keyFile, undefined, /is not set/],
    [ENROLL_ENV.keyFile, " ", /is not set/],
    [ENROLL_ENV.keyFile, "/keys/none", /could not be read/],
    [ENROLL_ENV.keyFile, "/keys/bad", /Line 1 isn't a sealing key/],
    [ENROLL_ENV.keyFile, "/keys/empty", /has no sealing key/],
    [ENROLL_ENV.keyFile, "/data/sealing", /in the database's folder/],
    [ENROLL_ENV.keyFile, "/data/deep/sealing", /in the database's folder/],
    [ENROLL_ENV.keyFile, "/linked/../data/sealing", /in the database's folder/],
    [ENROLL_ENV.keyFile, "/elsewhere/link", /in the database's folder/],
    [ENROLL_ENV.keyFile, "/data/link", /in the database's folder/],
    [ENROLL_ENV.serverUrl, undefined, /is not set/],
    [ENROLL_ENV.serverUrl, "actual.example.test", /is wrong/],
    [ENROLL_ENV.clientId, undefined, /is not set/],
    [ENROLL_ENV.clientId, "mcp-client", /one of the audiences/],
    [ENROLL_ENV.clientSecretFile, "", /is not set/],
    [ENROLL_ENV.clientSecretFile, "/keys/none", /could not be read/],
    [ENROLL_ENV.clientSecretFile, "/keys/empty", /alone on one line/],
    [ENROLL_ENV.clientSecretFile, "/keys/two-lines", /alone on one line/],
    [ENROLL_ENV.scopes, "", /openid among them/],
    [ENROLL_ENV.scopes, "profile email", /openid among them/],
    [ENROLL_ENV.scopes, 'openid "x"', /openid among them/],
    [ENROLL_ENV.claim, "", /is wrong/],
    [ENROLL_ENV.claim, "/a//b", /is wrong/],
    [ENROLL_ENV.allowed, undefined, /is not set/],
    [ENROLL_ENV.allowed, "", /is not set/],
    [ENROLL_ENV.allowed, "a,,b", /separated by commas/],
    [ENROLL_ENV.allowed, "a,", /separated by commas/],
    [ENROLL_ENV.allowed, "*", /no "\*"/],
    [ENROLL_ENV.admins, undefined, /is not set/],
    [ENROLL_ENV.admins, " , ", /separated by commas/],
    [ENROLL_ENV.admins, "admins,*", /no "\*"/],
    [ENROLL_ENV.detailsFile, "/keys/none", /could not be read/],
    [ENROLL_ENV.detailsFile, "/keys/bad-details.json", /entry 1 must/],
    [ENROLL_ENV.detailsFile, "/keys/missing-details.json", /could not be read/],
    [ENROLL_ENV.detailsFile, "/keys/empty-details.json", /must hold the value/],
    [ENROLL_ENV.detailsFile, "/keys/key-details.json", /own secrets/],
    [ENROLL_ENV.detailsFile, "/keys/linked-key-details.json", /own secrets/],
    [ENROLL_ENV.detailsFile, "/keys/database-details.json", /own secrets/],
  ])("refuse %s as %j, by its name", (name, value, why) => {
    const message = refusalOf({ [name]: value });
    expect(message).toMatch(new RegExp(`^${name} `));
    expect(message).toMatch(why);
    expect(message).not.toContain(KEY_LINE);
  });

  it("let the database be in a folder whose name only begins the same", () => {
    const change = { [ENROLL_ENV.keyFile]: "/database/sealing" };
    expect(enrollmentOf(change)).not.toBeNull();
  });
});

describe("the page and the principals file", () => {
  it.each([undefined, "", " "])("needs none, left as %j", (value) => {
    const config = configOf({ [ENV.principalsFile]: value });
    expect(config.map.principals).toEqual([]);
  });

  it("may have one, though nobody in it can sign in", () => {
    const config = configOf({ [ENV.principalsFile]: "/etc/principals.json" });
    expect(config.map.principals.map(({ id }) => id)).toEqual(["user-a"]);
  });

  it("refuses one that isn't there", () => {
    expect(refusalOf({ [ENV.principalsFile]: "/etc/none.json" })).toMatch(
      new RegExp(`^${ENV.principalsFile} is wrong`),
    );
  });

  it("refuses the one person's variables without it", () => {
    expect(refusalOf({ [ENV.apiKey]: "x" })).toMatch(
      new RegExp(`^${ENV.apiKey} can't be used with ${ENROLL_ENV.database}`),
    );
  });
});

describe("where there is no page", () => {
  it("is off, and needs nothing, without its database", () => {
    const off = Object.fromEntries(
      Object.values(ENROLL_ENV).map((name) => [name, undefined]),
    );
    // As before it: a principals file, with someone who can sign in.
    expect(refusalOf(off)).toMatch(`${ENV.principalsFile} is not set`);
    expect(
      refusalOf({ ...off, [ENV.principalsFile]: "/etc/principals.json" }),
    ).toMatch(/has no oidcIdentity/);
    expect(refusalOf({ ...off, [ENV.principalsFile]: "" })).toMatch(
      /is set but empty/,
    );
  });

  const others = Object.values(ENROLL_ENV).filter(
    (name) => name !== ENROLL_ENV.database,
  );
  it.each(others)("refuses %s without the database", (name) => {
    const identified = JSON.parse(FILES["/etc/principals.json"] ?? "");
    identified.principals[0].oidcIdentity = "subject-a";
    FILES["/etc/identified.json"] = JSON.stringify(identified);
    const only = Object.fromEntries(
      Object.values(ENROLL_ENV).map((other) => [
        other,
        other === name ? "x" : undefined,
      ]),
    );
    expect(
      refusalOf({ ...only, [ENV.principalsFile]: "/etc/identified.json" }),
    ).toMatch(`${name} can't be used without ${ENROLL_ENV.database}`);
  });

  describe("with the oauth mode", () => {
    const OAUTH = {
      [ENV.authMode]: "oauth",
      [OIDC_ENV.oidcAudience]: undefined,
      [OAUTH_ENV.signingKeyFile]: "/keys/signing",
    };
    const authOf = (change: Record<string, string | undefined> = {}) => {
      const config = configOf({ ...OAUTH, ...change });
      if (config.transport !== "http" || config.auth.mode !== "oauth") {
        throw new Error("expected the oauth mode");
      }
      return config.auth;
    };

    it("takes the provider's settings, and its own by default", () => {
      expect(authOf()).toMatchObject({
        issuer: "https://id.example.test",
        publicUrl: "https://mcp.example.com/mcp",
        // So that no token of the provider's is one here.
        audiences: [],
        claim: ["sub"],
        signingKeyPath: "/keys/signing",
        allowedApps: null,
        lifetimes: { accessTokenS: 3600, connectionS: 180 * 24 * 3600 },
      });
    });

    it("takes its own as given", () => {
      const auth = authOf({
        [OAUTH_ENV.apps]:
          "https://a.example.com/c.json, https://b.example.com/c",
        [OAUTH_ENV.maxDays]: "30",
        [OAUTH_ENV.tokenMinutes]: "1",
        [OAUTH_ENV.browserUrl]: "https://mcp.example.com/budgets",
      });
      expect(auth.browserUrl).toBe("https://mcp.example.com/budgets");
      expect(auth).toMatchObject({
        allowedApps: [
          "https://a.example.com/c.json",
          "https://b.example.com/c",
        ],
        lifetimes: { accessTokenS: 60, connectionS: 30 * 24 * 3600 },
      });
    });

    it.each([
      [OAUTH_ENV.signingKeyFile, undefined, "is not set"],
      [OAUTH_ENV.signingKeyFile, "/keys/none", "could not be read"],
      [OAUTH_ENV.signingKeyFile, "/keys/sealing", "has no signing key"],
      [OAUTH_ENV.signingKeyFile, "/data/signing", "in the database's folder"],
      [OAUTH_ENV.apps, "", "must be addresses"],
      [OAUTH_ENV.apps, "https://a.example.com", "must be addresses"],
      [OAUTH_ENV.apps, "http://a.example.com/c.json", "must be addresses"],
      [OAUTH_ENV.maxDays, "0", "from 1 to 365"],
      [OAUTH_ENV.maxDays, "366", "from 1 to 365"],
      [OAUTH_ENV.maxDays, "", "from 1 to 365"],
      [OAUTH_ENV.tokenMinutes, "61", "from 1 to 60"],
      [OAUTH_ENV.tokenMinutes, "1.5", "from 1 to 60"],
      [OAUTH_ENV.browserUrl, "", "no / at its end"],
      [OAUTH_ENV.browserUrl, "https://mcp.example.com/", "no / at its end"],
      [OAUTH_ENV.browserUrl, "http://mcp.example.com", "https://"],
      [OAUTH_ENV.browserUrl, "https://mcp.example.com?a", "no query"],
      [OAUTH_ENV.browserUrl, "https://MCP.example.com", "lowercase"],
      [OAUTH_ENV.browserUrl, "https://x.example.com", "every request"],
      [OIDC_ENV.oidcAudience, "mcp-client", "only with oidc"],
      [OIDC_ENV.oidcScopes, "openid", "only with oidc"],
      [ENROLL_ENV.detailsFile, "/keys/details.json", "only with oidc"],
      [OIDC_ENV.oidcIssuer, undefined, "is not set"],
      [ENROLL_ENV.database, undefined, "the oauth mode needs it"],
    ])("refuses to start with %s as %j", (name, value, why) => {
      const message = refusalOf({ ...OAUTH, [name]: value });
      expect(message).toMatch(new RegExp(`^${name} `));
      expect(message).toContain(why);
    });
  });

  describe("with passkeys", () => {
    const PASSKEYS = {
      [ENV.authMode]: "oauth",
      [ENROLL_ENV.signIn]: "passkeys",
      [OAUTH_ENV.signingKeyFile]: "/keys/signing",
      [OIDC_ENV.oidcIssuer]: undefined,
      [OIDC_ENV.oidcAudience]: undefined,
      [ENROLL_ENV.clientId]: undefined,
      [ENROLL_ENV.allowed]: undefined,
      [ENROLL_ENV.admins]: undefined,
    };

    it("needs nothing of a provider, and is for the page's own host", () => {
      expect(enrollmentOf(PASSKEYS)).toEqual({
        databasePath: "/data/people.sqlite",
        sealerWith: expect.any(Function),
        rowSealer: expect.objectContaining({ seal: expect.any(Function) }),
        serverUrl: "https://actual.example.test",
        passkeys: {
          id: "mcp.example.com",
          origin: "https://mcp.example.com",
          name: "Actual Budget MCP",
        },
        provider: null,
        details: [],
      });
      const { auth } = configOf(PASSKEYS) as { auth?: object };
      expect(auth).toMatchObject({ publicUrl: "https://mcp.example.com/mcp" });
      expect(auth).not.toHaveProperty("issuer");
    });

    it("is for the browser's address, where that is another", () => {
      const config = enrollmentOf({
        ...PASSKEYS,
        [ENV.httpAllowedHosts]: "mcp.example.com,budgets.example.com",
        [OAUTH_ENV.browserUrl]: "https://budgets.example.com/home",
      });
      expect(config?.passkeys).toMatchObject({
        id: "budgets.example.com",
        origin: "https://budgets.example.com",
      });
    });

    // The image names a file, which a container can only empty.
    it("takes an empty principals file for none", () => {
      const config = enrollmentOf({ ...PASSKEYS, [ENV.principalsFile]: "" });
      expect(config?.passkeys).not.toBeNull();
    });

    it("is off with provider, as with nothing said", () => {
      const config = enrollmentOf({ [ENROLL_ENV.signIn]: "provider" });
      expect(config?.passkeys).toBeNull();
      expect(config?.provider).toMatchObject({ client: { id: "the-page" } });
    });

    it.each([
      [OIDC_ENV.oidcIssuer, "https://id.example.test"],
      [OIDC_ENV.oidcClaim, "sub"],
      [ENROLL_ENV.clientId, "the-page"],
      [ENROLL_ENV.clientSecretFile, "/keys/client-secret"],
      [ENROLL_ENV.scopes, "openid"],
      [ENROLL_ENV.claim, "groups"],
      [ENROLL_ENV.allowed, "family"],
      [ENROLL_ENV.admins, "admins"],
      [ENV.principalsFile, "/etc/principals.json"],
    ])("refuses to start with %s set", (name, value) => {
      expect(refusalOf({ ...PASSKEYS, [name]: value })).toMatch(
        `${name} can't be used with ${ENROLL_ENV.signIn}=passkeys`,
      );
    });

    it.each([
      [ENROLL_ENV.signIn, "passkey", "must be provider, passkeys or both"],
      [ENROLL_ENV.signIn, "", "must be provider, passkeys or both"],
      [OIDC_ENV.publicUrl, undefined, "is not set"],
      [OIDC_ENV.publicUrl, "https://mcp.example.com/", "must end in /mcp"],
      [OAUTH_ENV.signingKeyFile, undefined, "is not set"],
      [ENROLL_ENV.keyFile, undefined, "is not set"],
    ])("refuses to start with %s as %j", (name, value, why) => {
      const message = refusalOf({ ...PASSKEYS, [name]: value });
      expect(message).toMatch(new RegExp(`^${name} `));
      expect(message).toContain(why);
    });

    it.each(["https://192.0.2.7/mcp", "http://127.0.0.1/mcp"])(
      "refuses an address that is no name: %s",
      (address) => {
        const message = refusalOf({
          ...PASSKEYS,
          [ENV.httpAllowedHosts]: "192.0.2.7",
          [OIDC_ENV.publicUrl]: address,
        });
        expect(message).toMatch(new RegExp(`^${ENROLL_ENV.signIn} is wrong`));
        expect(message).toContain("needs a name");
      },
    );

    it("refuses the oidc mode, where apps sign in at the provider", () => {
      const message = refusalOf({ [ENROLL_ENV.signIn]: "passkeys" });
      expect(message).toContain("with the oidc mode");
    });
  });

  describe("with both", () => {
    const BOTH = {
      [ENV.authMode]: "oauth",
      [ENROLL_ENV.signIn]: "both",
      [OAUTH_ENV.signingKeyFile]: "/keys/signing",
      [OIDC_ENV.oidcAudience]: undefined,
    };

    it("has the settings of each", () => {
      expect(enrollmentOf(BOTH)).toMatchObject({
        passkeys: { id: "mcp.example.com", origin: "https://mcp.example.com" },
        provider: {
          client: { id: "the-page" },
          rule: { allowed: ["budgets", "family"], admins: ["admins"] },
        },
      });
      const { auth } = configOf(BOTH) as { auth?: object };
      expect(auth).toMatchObject({ issuer: "https://id.example.test" });
    });

    it("takes a principals file", () => {
      const file = { [ENV.principalsFile]: "/etc/principals.json" };
      expect(configOf({ ...BOTH, ...file })).toMatchObject({
        map: { principals: [{ id: "user-a" }] },
      });
    });

    it.each([
      OIDC_ENV.oidcIssuer,
      ENROLL_ENV.clientId,
      ENROLL_ENV.allowed,
      ENROLL_ENV.admins,
    ])("needs the provider's %s", (name) => {
      const message = refusalOf({ ...BOTH, [name]: undefined });
      expect(message).toMatch(new RegExp(`^${name} is not set`));
    });

    it("needs a name for the page, as with passkeys alone", () => {
      const message = refusalOf({
        ...BOTH,
        [ENV.httpAllowedHosts]: "192.0.2.7",
        [OIDC_ENV.publicUrl]: "https://192.0.2.7/mcp",
      });
      expect(message).toMatch(new RegExp(`^${ENROLL_ENV.signIn} is wrong`));
    });

    // People of the principals file are of this issuer, so none of them can
    // ever be one of this server's own accounts, whose issuer is `passkey`.
    it("refuses an issuer that isn't a URL", () => {
      const message = refusalOf({ ...BOTH, [OIDC_ENV.oidcIssuer]: "passkey" });
      expect(message).toMatch(new RegExp(`^${OIDC_ENV.oidcIssuer} is wrong`));
    });

    it("refuses the oidc mode", () => {
      const message = refusalOf({ [ENROLL_ENV.signIn]: "both" });
      expect(message).toContain("can't be both with the oidc mode");
    });
  });

  it("refuses the tokens mode, naming the one the page needs", () => {
    for (const mode of [undefined, "tokens"]) {
      const message = refusalOf({
        [ENV.authMode]: mode,
        [OIDC_ENV.oidcIssuer]: undefined,
        [OIDC_ENV.publicUrl]: undefined,
        [OIDC_ENV.oidcAudience]: undefined,
        [TOKENS_ENV.tokensFile]: "/data/tokens.json",
      });
      expect(message).toMatch(
        `${ENROLL_ENV.database} can't be used with the tokens mode`,
      );
      expect(message).toContain(`${ENV.authMode} must be oidc or oauth`);
    }
  });

  it.each(Object.values(ENROLL_ENV))("refuses %s over stdio", (name) => {
    const stdio = {
      [ENV.serverUrl]: "https://actual.example.test",
      [ENV.apiKey]: `actual_${"A".repeat(43)}`,
      [ENV.syncId]: "sync-a",
      [name]: "x",
    };
    const only = Object.fromEntries(
      Object.keys(PAGE).map((key) => [key, undefined]),
    );
    expect(refusalOf({ ...only, ...stdio })).toBe(
      `${name} can't be used without ${ENV.httpPort}: only HTTP reads it.`,
    );
  });
});
