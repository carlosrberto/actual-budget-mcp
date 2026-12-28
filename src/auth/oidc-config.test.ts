// The oidc mode's settings: what is taken as it is, what is defaulted,
// and everything that must not start.

import { describe, expect, it } from "vitest";
import type { Principal } from "../principals/map.js";
import {
  OidcConfigError,
  type OidcSettings,
  oidcConfigFrom,
} from "./oidc-config.js";

const SETTINGS: OidcSettings = {
  issuer: "https://id.example.test/realm",
  publicUrl: "https://mcp.example.com/mcp",
  audience: undefined,
  claim: undefined,
  scopes: undefined,
};

const principal = (id: string, oidcIdentity?: string): Principal => ({
  id,
  budgets: [
    {
      name: null,
      serverUrl: "https://actual.example.test",
      syncId: `sync-${id}`,
      apiKey: { file: `/keys/${id}` },
      writes: false,
    },
  ],
  ...(oidcIdentity === undefined ? {} : { oidcIdentity }),
});

function configOf(
  change: Partial<OidcSettings> = {},
  principals = [principal("user-a", "subject-a")],
  peopleMayEnroll = false,
) {
  return oidcConfigFrom(
    { ...SETTINGS, ...change },
    {
      principals,
      peopleMayEnroll,
      mcpPath: "/mcp",
      hostAllowed: (name) => ["mcp.example.com", "localhost"].includes(name),
    },
  );
}

function refusalOf(...args: Parameters<typeof configOf>): OidcConfigError {
  try {
    configOf(...args);
  } catch (thrown) {
    if (thrown instanceof OidcConfigError) return thrown;
    throw thrown;
  }
  throw new Error("expected a refusal");
}

describe("oidcConfigFrom", () => {
  it("needs an issuer and an address, and defaults the rest", () => {
    expect(configOf()).toEqual({
      mode: "oidc",
      issuer: "https://id.example.test/realm",
      publicUrl: "https://mcp.example.com/mcp",
      audiences: ["https://mcp.example.com/mcp"],
      claim: ["sub"],
      scopes: ["openid"],
    });
  });

  it("takes what is given instead of the defaults, not besides them", () => {
    expect(
      configOf({
        issuer: "https://id.example.test/",
        audience: "client-1, client-2",
        claim: "/federated_claims/user_id",
        scopes: "openid  email",
      }),
    ).toMatchObject({
      issuer: "https://id.example.test/",
      audiences: ["client-1", "client-2"],
      claim: ["federated_claims", "user_id"],
      scopes: ["openid", "email"],
    });
  });

  it("takes plain http only for this machine", () => {
    const local = {
      issuer: "http://127.0.0.1:5556/dex",
      publicUrl: "http://localhost:8080/mcp",
    };
    expect(configOf(local)).toMatchObject(local);
  });

  it("lets someone have no identity, if another has one", () => {
    const people = [principal("user-a", "subject-a"), principal("user-b")];
    expect(() => configOf({}, people)).not.toThrow();
  });

  it.each([
    ["issuer", undefined],
    ["issuer", " "],
    ["issuer", "id.example.test"],
    ["issuer", "http://id.example.test"],
    ["issuer", "https://id.example.test?x=1"],
    ["issuer", "https://id.example.test/?"],
    ["issuer", "https://id.example.test/#"],
    ["issuer", "https://user:secret@id.example.test"],
    ["publicUrl", undefined],
    ["publicUrl", ""],
    ["publicUrl", "mcp.example.com/mcp"],
    ["publicUrl", "http://mcp.example.com/mcp"],
    ["publicUrl", "https://mcp.example.com"],
    ["publicUrl", "https://mcp.example.com/"],
    ["publicUrl", "https://mcp.example.com/mcp/"],
    ["publicUrl", "https://mcp.example.com/mcp?x=1"],
    ["publicUrl", "https://mcp.example.com/mcp?"],
    ["publicUrl", "https://mcp.example.com/mcp#x"],
    ["publicUrl", "https://mcp.example.com/mcp#"],
    ["publicUrl", "https://MCP.example.com/mcp"],
    ["publicUrl", "https://mcp.example.com:443/mcp"],
    ["publicUrl", "https://other.example.com/mcp"],
    ["audience", ""],
    ["audience", "a,"],
    ["audience", "a b"],
    ["claim", ""],
    ["claim", "/a//b"],
    ["scopes", ""],
    ["scopes", 'openid "email"'],
  ] as const)("refuses the %s %j, quoting nothing", (setting, value) => {
    const refusal = refusalOf({ [setting]: value });
    expect(refusal.setting).toBe(setting);
    if (value !== undefined && value.trim().length > 3) {
      expect(refusal.message).not.toContain(value);
    }
    expect(refusal.message).not.toContain("secret");
  });

  it("refuses one identity for two people, and nobody at all", () => {
    const twice = refusalOf({}, [
      principal("user-a", "same"),
      principal("user-b", "same"),
    ]);
    expect(twice.setting).toBe("people");
    expect(twice.message).toMatch(/"user-a" and "user-b" have the same/);
    const nobody = refusalOf({}, [principal("user-a")]);
    expect(nobody.setting).toBe("people");
    expect(nobody.message).toMatch(/no one could be served/);
  });

  it("lets the file have nobody when people may enroll, but not one twice", () => {
    expect(() => configOf({}, [principal("user-a")], true)).not.toThrow();
    expect(() => configOf({}, [], true)).not.toThrow();
    const same = [principal("user-a", "same"), principal("user-b", "same")];
    expect(refusalOf({}, same, true).setting).toBe("people");
  });
});
