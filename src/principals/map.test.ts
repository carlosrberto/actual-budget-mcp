// The principal map: the file's shape, refused whole when any part is
// wrong, never echoing a value; and the resolver, which refuses an id
// that matches no one or more than one, whatever built the map.

import { describe, expect, it } from "vitest";
import {
  type Principal,
  PrincipalMapError,
  principalsFromFile,
  resolvePrincipal,
} from "./map.js";

const KEY = `actual_${"K".repeat(43)}`;

const ANA = {
  id: "ana",
  serverUrl: "https://actual.example.test",
  syncId: "sync-ana",
  apiKeyFile: "/secrets/ana-key",
};
const BEN = {
  id: "ben",
  serverUrl: "https://actual.example.test/",
  syncId: "sync-ben",
  apiKeyFile: "ben-key",
  encryptionPasswordFile: "ben-password",
};

const deps = { baseDir: "/etc/actual-mcp", isFile: () => true };

function fileOf(...principals: unknown[]): string {
  return JSON.stringify({ principals });
}

function refusal(text: string, given = deps): PrincipalMapError {
  try {
    principalsFromFile(text, given);
  } catch (thrown) {
    if (thrown instanceof PrincipalMapError) return thrown;
    throw thrown;
  }
  throw new Error("expected a refusal");
}

describe("principalsFromFile", () => {
  it("reads each principal, its secrets as file refs, relative paths from the file's folder", () => {
    expect(principalsFromFile(fileOf(ANA, BEN), deps)).toEqual({
      principals: [
        {
          id: "ana",
          serverUrl: "https://actual.example.test",
          syncId: "sync-ana",
          apiKey: { file: "/secrets/ana-key" },
        },
        {
          id: "ben",
          serverUrl: "https://actual.example.test/",
          syncId: "sync-ben",
          apiKey: { file: "/etc/actual-mcp/ben-key" },
          encryptionPassword: { file: "/etc/actual-mcp/ben-password" },
        },
      ],
    });
  });

  it("checks each secret path is a file, without reading it", () => {
    const seen: string[] = [];
    principalsFromFile(fileOf(BEN), {
      ...deps,
      isFile: (path) => {
        seen.push(path);
        return true;
      },
    });
    expect(seen).toEqual([
      "/etc/actual-mcp/ben-key",
      "/etc/actual-mcp/ben-password",
    ]);
    const missing = refusal(fileOf(ANA), { ...deps, isFile: () => false });
    expect(missing.message).toBe(
      'The principal "ana": apiKeyFile is not a file this server can see.',
    );
    expect(missing.message).not.toContain("/secrets");
  });

  it("refuses an empty map", () => {
    expect(refusal(fileOf()).message).toBe("Its principals list is empty.");
  });

  it("refuses two principals with one id", () => {
    expect(refusal(fileOf(ANA, BEN, { ...BEN, syncId: "x" })).message).toBe(
      'Two principals have the id "ben"; each id must be unique.',
    );
  });

  it("refuses text that isn't JSON without quoting it", () => {
    const text = `{"principals": [${KEY}]}`;
    const error = refusal(text);
    expect(error.message).toBe("It is not valid JSON.");
    expect(error.message).not.toContain(KEY);
  });

  it.each([
    ["a list", "[]"],
    ["no principals", "{}"],
    ["principals not a list", '{"principals": {}}'],
  ])("refuses %s at the top", (_, text) => {
    expect(refusal(text).message).toMatch(/"principals" list/);
  });

  it("refuses a field it doesn't read, at the top", () => {
    expect(
      refusal(JSON.stringify({ principals: [ANA], admins: [] })).message,
    ).toBe('It has a field this server doesn\'t read: "admins".');
  });

  it("refuses a secret written into the file, naming the field and never the value", () => {
    const error = refusal(fileOf({ ...ANA, apiKey: KEY }));
    expect(error.message).toMatch(/^principals\[0\] has a field .*"apiKey"/);
    expect(error.message).toContain("Secrets are never in this file");
    expect(error.message).not.toContain(KEY);
  });

  it("doesn't print an unknown field's name when it looks like anything but a name", () => {
    const error = refusal(fileOf({ ...ANA, [KEY]: true }));
    expect(error.message).toContain("(an unusual name)");
    expect(error.message).not.toContain(KEY);
  });

  it.each([
    ["no id", { ...ANA, id: undefined }],
    ["an id in capitals", { ...ANA, id: "Ana" }],
    ["an id with a space", { ...ANA, id: "ana b" }],
    ["an id that is a key", { ...ANA, id: KEY }],
  ])("refuses %s without echoing it", (_, entry) => {
    const error = refusal(fileOf(entry));
    expect(error.message).toMatch(/^principals\[0\]\.id must be/);
    expect(error.message).not.toContain(KEY);
  });

  it.each([
    ["serverUrl", { ...ANA, serverUrl: undefined }, /has no serverUrl/],
    ["syncId", { ...ANA, syncId: " " }, /has no syncId/],
    ["apiKeyFile", { ...ANA, apiKeyFile: undefined }, /has no apiKeyFile/],
    [
      "serverUrl",
      { ...ANA, serverUrl: "actual.example.test" },
      /serverUrl is wrong\. It is not a URL/,
    ],
    [
      "serverUrl",
      { ...ANA, serverUrl: `https://me:${KEY}@actual.example.test` },
      /serverUrl is wrong\. .*user or password/,
    ],
    ["syncId", { ...ANA, syncId: "My Budget" }, /syncId is wrong/],
    ["entry", "ana", /^principals\[0\] is not an object/],
  ])("refuses a bad %s, naming the principal", (_, entry, message) => {
    const error = refusal(fileOf(entry));
    expect(error.message).toMatch(message);
    expect(error.message).not.toContain(KEY);
  });
});

describe("resolvePrincipal", () => {
  const ana: Principal = {
    id: "ana",
    serverUrl: "https://actual.example.test",
    syncId: "sync-ana",
    apiKey: { file: "/secrets/ana" },
  };
  const ben: Principal = { ...ana, id: "ben", syncId: "sync-ben" };

  it("finds the one principal with that id", () => {
    expect(resolvePrincipal({ principals: [ana, ben] }, "ben")).toEqual({
      ok: true,
      principal: ben,
    });
  });

  it.each(["cleo", "", "Ana", "ana "])(
    "refuses %j, which matches no one",
    (id) => {
      expect(resolvePrincipal({ principals: [ana, ben] }, id)).toEqual({
        ok: false,
        reason: "unknown",
      });
    },
  );

  it("refuses an id two principals have, whichever came first", () => {
    const twin: Principal = { ...ana, syncId: "sync-other" };
    expect(resolvePrincipal({ principals: [ana, ben, twin] }, "ana")).toEqual({
      ok: false,
      reason: "ambiguous",
    });
  });
});
