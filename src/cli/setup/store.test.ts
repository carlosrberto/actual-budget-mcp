// The files `setup` writes and edits, in a real folder: private, whole, and
// with everything the edit wasn't about left as it was.

import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import type { PrincipalBudget } from "../../principals/map.js";
import { NotSavedError, setupStore } from "./store.js";

let home: string;
let folder: string;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "setup-store-"));
  folder = join(home, ".config", "actual-budget-mcp");
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

const HOME: PrincipalBudget = {
  name: null,
  serverUrl: "https://actual.example.com",
  syncId: "home-id",
  apiKey: { value: "home-key" },
  writes: false,
};
const SHOP: PrincipalBudget = { ...HOME, name: "Shop", syncId: "shop-id" };

const file = (...path: string[]) => join(folder, ...path);
const read = (...path: string[]) => readFileSync(file(...path), "utf8");
const json = () => JSON.parse(read("principals.json"));
const mode = (path: string) => statSync(path).mode & 0o777;
const put = (value: unknown) => {
  mkdirSync(file("secrets"), { recursive: true });
  writeFileSync(file("principals.json"), JSON.stringify(value));
};
const budgetsOf = (store: ReturnType<typeof setupStore>, id = "user-a") => {
  const stored = store.read();
  if (stored.kind !== "users") throw new Error(stored.kind);
  return stored.users.find((user) => user.id === id)?.budgets ?? [];
};

it("saves a first budget, its key apart and nobody else's to read", () => {
  const store = setupStore(home);
  expect(store.read()).toEqual({ kind: "none" });
  store.save("user-a", [HOME]);
  expect(json()).toEqual({
    principals: [
      {
        id: "user-a",
        serverUrl: "https://actual.example.com",
        syncId: "home-id",
        apiKeyFile: "secrets/user-a-actual-key",
      },
    ],
  });
  expect(read("secrets", "user-a-actual-key")).toBe("home-key");
  expect(mode(folder)).toBe(0o700);
  expect(mode(file("secrets"))).toBe(0o700);
  expect(mode(file("principals.json"))).toBe(0o600);
  expect(mode(file("secrets", "user-a-actual-key"))).toBe(0o600);
});

it("adds a budget, turning the entry into a list", () => {
  const store = setupStore(home);
  store.save("user-a", [HOME]);
  const [first] = budgetsOf(store);
  if (first === undefined) throw new Error("none");
  store.save("user-a", [
    { ...first, name: "Home" },
    { ...SHOP, apiKey: { value: "shop-key" }, writes: true },
  ]);
  expect(json().principals[0]).toEqual({
    id: "user-a",
    budgets: [
      {
        name: "Home",
        serverUrl: "https://actual.example.com",
        syncId: "home-id",
        apiKeyFile: "secrets/user-a-actual-key",
      },
      {
        name: "Shop",
        serverUrl: "https://actual.example.com",
        syncId: "shop-id",
        apiKeyFile: "secrets/user-a-actual-key-2",
        writes: true,
      },
    ],
  });
  expect(read("secrets", "user-a-actual-key-2")).toBe("shop-key");
});

it("removes a secret's file once nothing names it, and not before", () => {
  const store = setupStore(home);
  store.save("user-a", [
    { ...HOME, encryptionPassword: { value: " a password " } },
  ]);
  const [first] = budgetsOf(store);
  if (first?.encryptionPassword === undefined) throw new Error("none");
  expect(store.secret(first.encryptionPassword, "encryption password")).toBe(
    " a password ",
  );
  store.save("user-a", [{ ...first, apiKey: { value: "another-key" } }]);
  expect(readdirSync(file("secrets")).sort()).toEqual([
    "user-a-actual-key-2",
    "user-a-encryption-password",
  ]);
});

it("keeps other users, their files, and what else the entry says", () => {
  const other = {
    id: "user-b",
    serverUrl: "https://actual.example.com/",
    syncId: "b-id",
    apiKeyFile: "secrets/shared-key",
  };
  put({
    principals: [
      other,
      {
        id: "user-a",
        oidcIdentity: "a-subject",
        serverUrl: "https://actual.example.com",
        apiKeyFile: "secrets/shared-key",
        budgets: [
          { name: "Home", syncId: "home-id" },
          { name: "Shop", syncId: "shop-id", apiKeyFile: "/elsewhere/key" },
        ],
      },
    ],
  });
  writeFileSync(file("secrets", "shared-key"), "shared");
  const store = setupStore(home);
  const [first] = budgetsOf(store);
  if (first === undefined) throw new Error("none");
  store.save("user-a", [{ ...first, apiKey: { value: "own-key" } }]);
  expect(json().principals).toEqual([
    other,
    {
      id: "user-a",
      oidcIdentity: "a-subject",
      budgets: [
        {
          name: "Home",
          serverUrl: "https://actual.example.com",
          syncId: "home-id",
          apiKeyFile: "secrets/user-a-actual-key",
        },
      ],
    },
  ]);
  expect(read("secrets", "shared-key")).toBe("shared");
});

it("keeps a file that another user names by another path", () => {
  mkdirSync(file("secrets"), { recursive: true });
  symlinkSync(folder, join(home, "alias"));
  writeFileSync(file("secrets", "shared-key"), "shared");
  const entry = {
    serverUrl: "https://actual.example.com",
    apiKeyFile: "secrets/shared-key",
  };
  const alias = join(home, "alias", "secrets", "shared-key");
  put({
    principals: [
      { ...entry, id: "user-a", syncId: "home-id" },
      { ...entry, id: "user-b", syncId: "b-id", apiKeyFile: alias },
    ],
  });
  const store = setupStore(home);
  store.read();
  store.save("user-a", [HOME]);
  expect(read("secrets", "shared-key")).toBe("shared");
});

it("says what is wrong with a file the server wouldn't take", () => {
  put({ principals: [{ id: "user-a", apiKey: "pasted" }] });
  const stored = setupStore(home).read();
  expect(stored).toEqual({
    kind: "invalid",
    problem: expect.stringContaining("a field this server doesn't read"),
  });
  expect(JSON.stringify(stored)).not.toContain("pasted");
});

it("saves nothing over a change made meanwhile, or beside another", () => {
  const store = setupStore(home);
  store.save("user-a", [HOME]);
  const before = read("principals.json");
  writeFileSync(file("principals.json"), `${before}\n`);
  expect(() => store.save("user-a", [HOME])).toThrow("meanwhile");
  store.read();
  writeFileSync(file("principals.json.lock"), "");
  expect(() => store.save("user-a", [HOME])).toThrow(NotSavedError);
  expect(read("principals.json")).toBe(`${before}\n`);
  expect(readdirSync(file("secrets"))).toEqual(["user-a-actual-key"]);
});

it("saves nothing that the server wouldn't take", () => {
  const store = setupStore(home);
  store.save("user-a", [HOME]);
  const before = read("principals.json");
  expect(() => store.save("user-a", [HOME, SHOP])).toThrow(NotSavedError);
  expect(() => store.save("user-a", [])).toThrow(NotSavedError);
  expect(read("principals.json")).toBe(before);
  expect(readdirSync(file("secrets"))).toEqual(["user-a-actual-key"]);
});

it("changes the file a link leads to, and keeps the link", () => {
  mkdirSync(folder, { recursive: true });
  const real = join(home, "principals.json");
  writeFileSync(
    real,
    JSON.stringify({
      principals: [
        {
          id: "user-a",
          serverUrl: "https://actual.example.com",
          syncId: "home-id",
          apiKeyFile: "secrets/k",
        },
      ],
    }),
  );
  symlinkSync(real, file("principals.json"));
  const store = setupStore(home);
  store.read();
  store.save("user-a", [{ ...HOME, writes: true }]);
  expect(JSON.parse(readFileSync(real, "utf8")).principals[0].writes).toBe(
    true,
  );
  expect(json().principals[0].writes).toBe(true);
});
