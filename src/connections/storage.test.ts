// What the library can't be made to do over HTTP: two requests that both find
// a code unused, before either uses it up. authorization-server.test.ts has
// the rest.

import { describe, expect, it } from "vitest";
import type { Connection } from "./connections.js";
import { CodeUsedTwiceError, createStorage } from "./storage.js";
import { lifetimesOf } from "./terms.js";

const CONNECTION: Connection = {
  id: "a-connection",
  personId: "person-a",
  identity: "x",
  appId: "app-1",
  appName: "An app",
  returnHost: "app.example.com",
  resource: "https://mcp.example.com/mcp",
  beganAt: 0,
};

const never = (): never => {
  throw new Error("not asked for here");
};

function setup() {
  const ended: string[] = [];
  const storage = createStorage({
    connections: {
      find: () => null,
      findToken: never,
      begin: never,
      addToken: never,
      replaceToken: never,
      end: (id) => {
        ended.push(id);
        return false;
      },
    },
    apps: {
      toConnect: never,
      connected: never,
      letIn: never,
      keep: never,
      isTrusted: never,
    },
    held: {
      hold: never,
      write({ change, after }) {
        change();
        after?.();
      },
      onDrop: () => undefined,
      current: () => null,
    },
    lifetimes: lifetimesOf({ tokenMinutes: 60, connectionDays: 180 }),
    now: () => new Date(0),
    told: () => undefined,
  });
  storage.allow(CONNECTION);
  return { storage, ended, codes: storage.storeOf("AuthorizationCode") };
}

describe("a code that two requests found unused", () => {
  it("is used up by the first, and the second ends the connection", async () => {
    const t = setup();
    await t.codes.upsert("a-code", { grantId: CONNECTION.id }, 60);
    for (let request = 0; request < 2; request += 1) {
      expect((await t.codes.find("a-code"))?.consumed).toBeUndefined();
    }
    await t.codes.consume("a-code");
    expect(t.storage.connectionOf(CONNECTION.id)).toEqual(CONNECTION);
    await expect(t.codes.consume("a-code")).rejects.toThrow(CodeUsedTwiceError);
    expect(t.ended).toEqual([CONNECTION.id]);
    expect(t.storage.connectionOf(CONNECTION.id)).toBeNull();
  });
});

describe("what someone allowed, and no app has come for", () => {
  it("is over when they may do no more, and no one else's is", () => {
    const { storage } = setup();
    storage.allow({ ...CONNECTION, id: "another's", personId: "person-b" });
    storage.forget("person-a");
    expect(storage.connectionOf(CONNECTION.id)).toBeNull();
    expect(storage.connectionOf("another's")).not.toBeNull();
  });
});
