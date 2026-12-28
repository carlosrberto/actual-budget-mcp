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

const USER_A = {
  id: "user-a",
  serverUrl: "https://actual.example.test",
  syncId: "sync-user-a",
  apiKeyFile: "/secrets/user-a-key",
};
const USER_B = {
  id: "user-b",
  serverUrl: "https://actual.example.test/",
  syncId: "sync-user-b",
  apiKeyFile: "user-b-key",
  encryptionPasswordFile: "user-b-password",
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
    expect(principalsFromFile(fileOf(USER_A, USER_B), deps)).toEqual({
      principals: [
        {
          id: "user-a",
          budgets: [
            {
              name: null,
              serverUrl: "https://actual.example.test",
              syncId: "sync-user-a",
              apiKey: { file: "/secrets/user-a-key" },
              writes: false,
            },
          ],
        },
        {
          id: "user-b",
          budgets: [
            {
              name: null,
              serverUrl: "https://actual.example.test/",
              syncId: "sync-user-b",
              apiKey: { file: "/etc/actual-mcp/user-b-key" },
              encryptionPassword: { file: "/etc/actual-mcp/user-b-password" },
              writes: false,
            },
          ],
        },
      ],
    });
  });

  it("checks each secret path is a file, without reading it", () => {
    const seen: string[] = [];
    principalsFromFile(fileOf(USER_B), {
      ...deps,
      isFile: (path) => {
        seen.push(path);
        return true;
      },
    });
    expect(seen).toEqual([
      "/etc/actual-mcp/user-b-key",
      "/etc/actual-mcp/user-b-password",
    ]);
    const missing = refusal(fileOf(USER_A), { ...deps, isFile: () => false });
    expect(missing.message).toBe(
      'The principal "user-a": apiKeyFile is not a file this server can see.',
    );
    expect(missing.message).not.toContain("/secrets");
  });

  it("refuses an empty map", () => {
    expect(refusal(fileOf()).message).toBe("Its principals list is empty.");
  });

  it("reads who a person is at the identity provider, exactly", () => {
    const identity = "CgR1c2VyEgVsb2NhbA~|x@example.com, Ünal";
    const { principals } = principalsFromFile(
      fileOf({ ...USER_A, oidcIdentity: identity }),
      deps,
    );
    expect(principals[0]?.oidcIdentity).toBe(identity);
  });

  it.each(["", " ", " a", "a ", "a\nb", "x".repeat(513), 7, null, ["a"]])(
    "refuses the oidcIdentity %j",
    (oidcIdentity) => {
      expect(refusal(fileOf({ ...USER_A, oidcIdentity })).message).toMatch(
        /^The principal "user-a": oidcIdentity must be text/,
      );
    },
  );

  const writesOf = ({ budgets }: Principal) => budgets[0]?.writes;

  it("turns writes on for whoever's entry says so, and no one else", () => {
    const { principals } = principalsFromFile(
      fileOf({ ...USER_A, writes: true }, USER_B),
      deps,
    );
    expect(principals.map(writesOf)).toEqual([true, false]);
    const off = principalsFromFile(fileOf({ ...USER_A, writes: false }), deps);
    expect(off.principals.map(writesOf)).toEqual([false]);
  });

  it.each(["true", "false", 1, 0, null, "", []])(
    "refuses writes: %j, which is neither true nor false",
    (writes) => {
      expect(refusal(fileOf({ ...USER_A, writes })).message).toBe(
        'The principal "user-a": writes must be true or false, without quotes.',
      );
    },
  );

  it("refuses two principals with one id", () => {
    expect(
      refusal(fileOf(USER_A, USER_B, { ...USER_B, syncId: "x" })).message,
    ).toBe('Two principals have the id "user-b"; each id must be unique.');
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
      refusal(JSON.stringify({ principals: [USER_A], admins: [] })).message,
    ).toBe('It has a field this server doesn\'t read: "admins".');
  });

  it("refuses a secret written into the file, naming the field and never the value", () => {
    const error = refusal(fileOf({ ...USER_A, apiKey: KEY }));
    expect(error.message).toMatch(/^principals\[0\] has a field .*"apiKey"/);
    expect(error.message).toContain("Secrets are never in this file");
    expect(error.message).not.toContain(KEY);
  });

  it("doesn't print an unknown field's name when it looks like anything but a name", () => {
    const error = refusal(fileOf({ ...USER_A, [KEY]: true }));
    expect(error.message).toContain("(an unusual name)");
    expect(error.message).not.toContain(KEY);
  });

  it.each([
    ["no id", { ...USER_A, id: undefined }],
    ["an id in capitals", { ...USER_A, id: "User-A" }],
    ["an id with a space", { ...USER_A, id: "user-a b" }],
    ["an id that is a key", { ...USER_A, id: KEY }],
  ])("refuses %s without echoing it", (_, entry) => {
    const error = refusal(fileOf(entry));
    expect(error.message).toMatch(/^principals\[0\]\.id must be/);
    expect(error.message).not.toContain(KEY);
  });

  it.each([
    ["serverUrl", { ...USER_A, serverUrl: undefined }, /has no serverUrl/],
    ["syncId", { ...USER_A, syncId: " " }, /has no syncId/],
    ["apiKeyFile", { ...USER_A, apiKeyFile: undefined }, /has no apiKeyFile/],
    [
      "serverUrl",
      { ...USER_A, serverUrl: "actual.example.test" },
      /serverUrl is wrong\. It is not a URL/,
    ],
    [
      "serverUrl",
      { ...USER_A, serverUrl: `https://me:${KEY}@actual.example.test` },
      /serverUrl is wrong\. .*user or password/,
    ],
    ["syncId", { ...USER_A, syncId: "My Budget" }, /syncId is wrong/],
    ["entry", "user-a", /^principals\[0\] is not an object/],
  ])("refuses a bad %s, naming the principal", (_, entry, message) => {
    const error = refusal(fileOf(entry));
    expect(error.message).toMatch(message);
    expect(error.message).not.toContain(KEY);
  });
});

describe("an entry with several budgets", () => {
  const HOME = { name: "Our Home", syncId: "sync-home" };
  const SHOP = { name: "The Shop", syncId: "sync-shop" };
  const SHARED = {
    id: "user-a",
    serverUrl: "https://actual.example.test",
    apiKeyFile: "key",
  };
  const read = (entry: unknown) =>
    principalsFromFile(fileOf(entry), deps).principals[0]?.budgets;
  /** A refusal goes to the log: it never has a name or a Sync ID. */
  const refused = (entry: unknown) => {
    const { message } = refusal(fileOf(entry));
    expect(message).not.toMatch(/our|home|shop|sync-/i);
    return message;
  };

  it("gives each the entry's server and key, and what is its own", () => {
    const budgets = [
      { ...HOME, writes: true, encryptionPasswordFile: "home-password" },
      SHOP,
    ];
    const common = {
      serverUrl: "https://actual.example.test",
      apiKey: { file: "/etc/actual-mcp/key" },
    };
    expect(read({ ...SHARED, budgets })).toEqual([
      {
        ...common,
        ...HOME,
        writes: true,
        encryptionPassword: { file: "/etc/actual-mcp/home-password" },
      },
      { ...common, ...SHOP, writes: false },
    ]);
  });

  it("takes a key, or a server and its key, from the budget itself", () => {
    const { id, serverUrl } = SHARED;
    const other = "https://other.example.test";
    const budgets = [
      { ...HOME, apiKeyFile: "/keys/home" },
      { ...SHOP, serverUrl: other, apiKeyFile: "/keys/shop" },
    ];
    expect(read({ id, serverUrl, budgets })).toMatchObject([
      { serverUrl, apiKey: { file: "/keys/home" } },
      { serverUrl: other, apiKey: { file: "/keys/shop" } },
    ]);
  });

  it("never sends the entry's key to a budget's own server", () => {
    const budgets = [HOME, { ...SHOP, serverUrl: "https://o.example.test" }];
    expect(refused({ ...SHARED, budgets })).toBe(
      'The principal "user-a": budgets[1] has a serverUrl of its own, so it needs an apiKeyFile of its own.',
    );
  });

  it.each([
    ["no budget", [], /budgets list is empty/],
    ["no list", { HOME }, /budgets must be a list/],
    ["one that is no object", [HOME, "Shop"], /budgets\[1\] is not an object/],
    ["one without a name", [HOME, { syncId: "x" }], /budgets\[1\]\.name must/],
    [
      "a name with a line break",
      [{ ...HOME, name: "a\nb" }],
      /\[0\]\.name must/,
    ],
    [
      "one without a Sync ID",
      [{ name: "Our Home" }],
      /budgets\[0\] has no syncId/,
    ],
    [
      "two with one name",
      [HOME, { ...SHOP, name: "our HOME" }],
      /two of its budgets have the same name/,
    ],
    [
      "one budget twice",
      [HOME, { ...SHOP, syncId: "SYNC-home" }],
      /two of its budgets have the same syncId/,
    ],
    [
      "a key written in one",
      [{ ...HOME, apiKey: KEY }],
      /budgets\[0\] has a field .*"apiKey".*Secrets are never/,
    ],
    [
      "writes that aren't true or false",
      [HOME, { ...SHOP, writes: "true" }],
      /budgets\[1\]: writes must be true or false/,
    ],
  ])("refuses %s, saying where", (_, budgets, message) => {
    expect(refused({ ...SHARED, budgets })).toMatch(message);
  });

  it.each([
    { writes: true },
    { writes: false },
    { syncId: "x" },
    { encryptionPasswordFile: "p" },
  ])("refuses %j beside the list, which could be meant for all", (field) => {
    expect(refused({ ...SHARED, ...field, budgets: [HOME, SHOP] })).toMatch(
      /^The principal "user-a": with a budgets list, \w+ must be in each/,
    );
  });
});

describe("resolvePrincipal", () => {
  const userA: Principal = {
    id: "user-a",
    budgets: [
      {
        name: null,
        serverUrl: "https://actual.example.test",
        syncId: "sync-user-a",
        apiKey: { file: "/secrets/user-a" },
        writes: false,
      },
    ],
  };
  const userB: Principal = { ...userA, id: "user-b" };

  it("finds the one principal with that id", () => {
    expect(resolvePrincipal({ principals: [userA, userB] }, "user-b")).toEqual({
      ok: true,
      principal: userB,
    });
  });

  it.each(["user-c", "", "User-A", "user-a "])(
    "refuses %j, which matches no one",
    (id) => {
      expect(resolvePrincipal({ principals: [userA, userB] }, id)).toEqual({
        ok: false,
        reason: "unknown",
      });
    },
  );

  it("refuses an id two principals have, whichever came first", () => {
    const twin: Principal = { ...userA, oidcIdentity: "other" };
    expect(
      resolvePrincipal({ principals: [userA, userB, twin] }, "user-a"),
    ).toEqual({
      ok: false,
      reason: "ambiguous",
    });
  });
});
