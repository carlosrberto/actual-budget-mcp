import { describe, expect, it } from "vitest";
import { createGate, createQuota } from "../enrollment/limits.js";
import { type AppFinderDeps, createAppFinder } from "./app-finder.js";
import type { AddedApp, DocumentCopy } from "./app-rows.js";
import { AppNotAllowedError, AppUnreadableError } from "./apps.js";

const ID = "https://app.example.com/client.json";
const documentAt = (id: string, name = "An app") =>
  JSON.stringify({
    client_id: id,
    client_name: name,
    redirect_uris: ["https://app.example.com/callback"],
  });
const HOUR = 3600;

function setup(more: Partial<AppFinderDeps> = {}) {
  let time = Date.parse("2027-01-01T10:00:00Z");
  const now = () => new Date(time);
  const copies = new Map<string, DocumentCopy>();
  const added = new Map<string, AddedApp>();
  const documents = new Map([[ID, documentAt(ID)]]);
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
    expect((await t.finder.find(ID, "connect"))?.name).toBe("An app");
    t.documents.set(ID, documentAt(ID, "Renamed"));
    expect((await t.finder.find(ID, "connect"))?.name).toBe("An app");
    t.pass(HOUR);
    expect((await t.finder.find(ID, "connect"))?.name).toBe("Renamed");
    expect(t.read).toHaveLength(2);
  });

  it("keeps nothing in the database until someone lets it in", async () => {
    const t = setup();
    await t.finder.find(ID, "connect");
    expect(t.copies.size).toBe(0);
    t.finder.keep(ID);
    expect(t.copies.get(ID)?.app.name).toBe("An app");
    // From then on it is kept up to date there.
    t.pass(HOUR);
    t.documents.set(ID, documentAt(ID, "Renamed"));
    await t.finder.find(ID, "connect");
    expect(t.copies.get(ID)?.app.name).toBe("Renamed");
  });

  it("does with its copy for a week when it can't be read, or is no good", async () => {
    const t = setup();
    await t.finder.find(ID, "connect");
    t.documents.set(ID, "<html>");
    t.pass(2 * HOUR);
    expect((await t.finder.find(ID, "connect"))?.name).toBe("An app");
    t.documents.delete(ID);
    t.pass(6 * 24 * HOUR);
    expect((await t.finder.find(ID, "connect"))?.name).toBe("An app");
    t.pass(24 * HOUR);
    await expect(t.finder.find(ID, "connect")).rejects.toThrow(
      AppUnreadableError,
    );
  });

  it("renews with its copy, however old, and reads nothing", async () => {
    const t = setup();
    await t.finder.find(ID, "connect");
    t.finder.keep(ID);
    t.pass(300 * 24 * HOUR);
    expect((await t.finder.find(ID, "renew"))?.name).toBe("An app");
    expect(t.read).toHaveLength(1);
  });

  it("reads only so many, at once and in a minute", async () => {
    const t = setup();
    const ids = Array.from(
      { length: 6 },
      (_, n) => `https://app-${n}.example.com/client.json`,
    );
    for (const id of ids) t.documents.set(id, documentAt(id));
    const atOnce = await Promise.allSettled(
      ids.slice(0, 3).map((id) => t.finder.find(id, "connect")),
    );
    expect(atOnce.map(({ status }) => status)).toEqual([
      "fulfilled",
      "fulfilled",
      "rejected",
    ]);
    await t.finder.find(ids[3] ?? "", "connect");
    await t.finder.find(ids[4] ?? "", "connect");
    await expect(t.finder.find(ids[5] ?? "", "connect")).rejects.toThrow(
      AppUnreadableError,
    );
    t.pass(60);
    await t.finder.find(ids[5] ?? "", "connect");
  });

  it("has a list, if there is one, say who may connect, not who stays", async () => {
    const t = setup({ allowed: ["https://other.example.com/client.json"] });
    await expect(t.finder.find(ID, "connect")).rejects.toThrow(
      AppNotAllowedError,
    );
    expect(t.read).toEqual([]);
    expect((await t.finder.find(ID, "renew"))?.name).toBe("An app");
  });

  it("finds one an admin added by its ID, list or no list", async () => {
    const t = setup({ allowed: [] });
    expect(await t.finder.find("app-1", "connect")).toBeNull();
    t.added.set("app-1", {
      id: "app-1",
      name: "Another",
      returnAddresses: ["https://other.example.com/back"],
      secretHash: null,
      addedBy: "person-a",
      addedAt: 0,
    });
    expect((await t.finder.find("app-1", "connect"))?.name).toBe("Another");
    expect(t.read).toEqual([]);
  });
});
