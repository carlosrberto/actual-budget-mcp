import { describe, expect, it } from "vitest";
import { createGate, createQuota } from "../enrollment/limits.js";
import { type AppFinderDeps, createAppFinder } from "./app-finder.js";
import type { AddedApp, DocumentCopy } from "./app-rows.js";
import { AppNotAllowedError, AppUnreadableError } from "./apps.js";

const ID = "https://app.example.com/client.json";
const CLAUDE = "https://claude.ai/oauth/mcp-oauth-client-metadata";
const documentAt = (id: string, name = "An app") =>
  JSON.stringify({
    client_id: id,
    client_name: name,
    redirect_uris: ["https://app.example.com/callback"],
  });
const HOUR = 3600;
const ADDED: AddedApp = {
  id: "app-1",
  name: "Another",
  returnAddresses: ["https://other.example.com/back"],
  secretHash: null,
  addedBy: "person-a",
  addedAt: 0,
};

/** Of strangers, `count` that all have a document. */
const strangersIn = (documents: Map<string, string>, count: number) =>
  Array.from({ length: count }, (_, n) => {
    const id = `https://app-${n}.example.com/client.json`;
    documents.set(id, documentAt(id));
    return id;
  });

function setup(more: Partial<AppFinderDeps> = {}) {
  let time = Date.parse("2027-01-01T10:00:00Z");
  const now = () => new Date(time);
  const copies = new Map<string, DocumentCopy>();
  const added = new Map<string, AddedApp>();
  const documents = new Map([ID, CLAUDE].map((id) => [id, documentAt(id)]));
  const read: string[] = [];
  const finder = createAppFinder({
    rows: {
      added: (id) => added.get(id) ?? null,
      copyOf: (id) => copies.get(id) ?? null,
      keepCopy: (copy) => copies.set(copy.app.id, copy),
    },
    read: async (id) => {
      read.push(id);
      const text = documents.get(id);
      if (text === undefined) throw new AppUnreadableError("away");
      return text;
    },
    gate: createGate(2),
    quota: createQuota(5, 60_000, now),
    allowed: null,
    now,
    ...more,
  });
  return {
    finder,
    copies,
    added,
    documents,
    read,
    pass: (seconds: number) => {
      time += seconds * 1000;
    },
  };
}

describe("finding an app by its document", () => {
  it("reads it once an hour, for whoever connects", async () => {
    const t = setup();
    expect((await t.finder.toConnect(ID))?.name).toBe("An app");
    t.documents.set(ID, documentAt(ID, "Renamed"));
    expect((await t.finder.toConnect(ID))?.name).toBe("An app");
    t.pass(HOUR);
    expect((await t.finder.toConnect(ID))?.name).toBe("Renamed");
    expect(t.read).toHaveLength(2);
  });

  it("keeps nothing in the database until its app comes, let in", async () => {
    const t = setup();
    await t.finder.toConnect(ID);
    expect(t.finder.letIn(ID)?.name).toBe("An app");
    expect(t.copies.size).toBe(0);
    t.finder.keep(ID);
    expect(t.copies.get(ID)?.app.name).toBe("An app");
    // From then on it is kept up to date there.
    t.pass(HOUR);
    t.documents.set(ID, documentAt(ID, "Renamed"));
    await t.finder.toConnect(ID);
    expect(t.copies.get(ID)?.app.name).toBe("Renamed");
    // One let in with the copy before this one doesn't bring it back.
    t.finder.keep(ID);
    expect(t.copies.get(ID)?.app.name).toBe("Renamed");
  });

  it("begins nothing without a copy: it says so instead", () => {
    const t = setup();
    expect(() => t.finder.letIn(ID)).toThrow(AppUnreadableError);
    expect(() => t.finder.keep(ID)).toThrow(AppUnreadableError);
  });

  it("does with its copy for a week when it can't be read, or is no good", async () => {
    const t = setup();
    await t.finder.toConnect(ID);
    t.documents.set(ID, "<html>");
    t.pass(2 * HOUR);
    expect((await t.finder.toConnect(ID))?.name).toBe("An app");
    t.documents.delete(ID);
    t.pass(6 * 24 * HOUR);
    expect((await t.finder.toConnect(ID))?.name).toBe("An app");
    t.pass(24 * HOUR);
    await expect(t.finder.toConnect(ID)).rejects.toThrow(AppUnreadableError);
  });

  it("renews with its copy, however old", async () => {
    const t = setup();
    await t.finder.toConnect(ID);
    t.finder.letIn(ID);
    t.finder.keep(ID);
    t.pass(300 * 24 * HOUR);
    expect(t.finder.connected(ID)?.name).toBe("An app");
    expect(t.read).toHaveLength(1);
  });

  it("reads nothing for an app that only says it was let in", () => {
    const t = setup();
    expect(() => t.finder.connected(ID)).toThrow(AppUnreadableError);
    expect(t.read).toEqual([]);
  });

  it("has a list, if there is one, say who may connect, not who stays", async () => {
    const t = setup({ allowed: ["https://other.example.com/client.json"] });
    await expect(t.finder.toConnect(ID)).rejects.toThrow(AppNotAllowedError);
    expect(t.read).toEqual([]);
    const app = { ...ADDED, id: ID };
    t.copies.set(ID, { app, readAt: 0 });
    expect(t.finder.connected(ID)?.name).toBe("Another");
  });

  it("finds one an admin added by its ID, list or no list", async () => {
    const t = setup({ allowed: [] });
    expect(await t.finder.toConnect("app-1")).toBeNull();
    expect(t.finder.connected("app-1")).toBeNull();
    t.added.set("app-1", ADDED);
    expect((await t.finder.toConnect("app-1"))?.name).toBe("Another");
    expect(t.finder.letIn("app-1")?.name).toBe("Another");
    expect(t.finder.connected("app-1")?.name).toBe("Another");
    t.finder.keep("app-1");
    expect(t.read).toEqual([]);
    expect(t.copies.size).toBe(0);
  });

  it("trusts who an admin, the list or the known makers stand for", () => {
    const t = setup({ allowed: [ID] });
    t.added.set("app-1", ADDED);
    for (const [id, trusted] of [
      ["app-1", true],
      ["app-2", false],
      [ID, true],
      [CLAUDE, true],
      ["https://app-1.example.com/client.json", false],
      ["https://claude.ai.example.com/client.json", false],
    ] as const) {
      expect([id, t.finder.isTrusted(id)]).toEqual([id, trusted]);
    }
  });
});

describe("how much is read", () => {
  it("is so much for strangers, at once and in a minute", async () => {
    const t = setup();
    const ids = strangersIn(t.documents, 6);
    const atOnce = await Promise.allSettled(
      ids.slice(0, 3).map((id) => t.finder.toConnect(id)),
    );
    expect(atOnce.map(({ status }) => status)).toEqual([
      "fulfilled",
      "fulfilled",
      "rejected",
    ]);
    await t.finder.toConnect(ids[3] ?? "");
    await t.finder.toConnect(ids[4] ?? "");
    await expect(t.finder.toConnect(ids[5] ?? "")).rejects.toThrow(
      AppUnreadableError,
    );
    t.pass(60);
    await t.finder.toConnect(ids[5] ?? "");
  });

  it.each([
    ["a known maker's", CLAUDE, {}],
    ["one on the list", ID, { allowed: [ID] }],
    ["one someone connected", ID, {}],
  ])("is never used up by strangers for %s", async (what, id, more) => {
    const t = setup({
      quota: { take: () => false },
      gate: { run: () => null },
      ...more,
    });
    if (what.includes("connected")) {
      const app = { ...ADDED, id };
      t.copies.set(id, { app, readAt: 0 });
    }
    expect((await t.finder.toConnect(id))?.name).toBe("An app");
    // Only that very address: another of its host's is a stranger's.
    await expect(
      t.finder.toConnect(`${new URL(id).origin}/made-up.json`),
    ).rejects.toThrow();
  });

  it("is once for everyone who asks at the same time", async () => {
    const t = setup();
    await Promise.all([1, 2, 3].map(() => t.finder.toConnect(CLAUDE)));
    expect(t.read).toEqual([CLAUDE]);
  });

  it("is once a minute for one that fails", async () => {
    const t = setup();
    t.documents.delete(CLAUDE);
    for (let count = 0; count < 3; count += 1) {
      await expect(t.finder.toConnect(CLAUDE)).rejects.toThrow("away");
    }
    expect(t.read).toHaveLength(1);
    t.documents.set(CLAUDE, documentAt(CLAUDE));
    t.pass(60);
    expect((await t.finder.toConnect(CLAUDE))?.name).toBe("An app");
  });

  it("leaves the copy of an app people use, however many strangers come", async () => {
    const t = setup({
      quota: { take: () => true },
      gate: { run: (work) => work() },
    });
    await t.finder.toConnect(CLAUDE);
    for (const id of strangersIn(t.documents, 300))
      await t.finder.toConnect(id);
    expect(t.finder.letIn(CLAUDE)?.name).toBe("An app");
  });
});
