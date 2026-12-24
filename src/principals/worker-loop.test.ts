// The worker's loop with a fake source: it reads the person's secrets
// itself, from their files, and makes the source with them; it answers
// calls in order, by id; a failure crosses as a code, never as text.

import { describe, expect, it } from "vitest";
import type { EditableSource } from "../actual/editable.js";
import { ActualError } from "../actual/errors.js";
import type {
  ActualConnection,
  BudgetReader,
  KeyConnection,
} from "../actual/types.js";
import { fakeEditor, fakeReader } from "../testing/fake-reader.js";
import { row } from "../testing/rows.js";
import type { FromWorker, WorkerSpec } from "./protocol.js";
import { createWorkerLoop } from "./worker-loop.js";

const KEY = `actual_${"W".repeat(43)}`;

function readerLogging(events: string[]): BudgetReader {
  return fakeReader({
    accounts: async () => {
      events.push("accounts");
      return [];
    },
    accountTotals: async () => ({
      all: 1,
      onBudget: 1,
      offBudget: 0,
      closed: 0,
    }),
    format: async () => {
      throw new Error("https://secret.example.test/prefs");
    },
    transactions: async (range) => {
      events.push(`transactions ${range.start}..${range.end}`);
      return [];
    },
    close: async () => {
      events.push("close");
    },
  });
}

function setup(
  files: Record<string, string> = {},
  options: { openFails?: boolean; listFails?: boolean } = {},
) {
  const asked: { connection: KeyConnection; tempRoot: string }[] = [];
  const mayWrite: boolean[] = [];
  const sent: FromWorker[] = [];
  const events: string[] = [];
  const made: { connection: ActualConnection; tempRoot: string }[] = [];
  let disposed = 0;
  const loop = createWorkerLoop({
    send: (message, afterSent) => {
      sent.push(message);
      events.push(`sent ${message.type}`);
      afterSent?.();
    },
    finish: () => events.push("finish"),
    readFile: (path) => {
      const text = files[path];
      if (text === undefined) throw new Error(`ENOENT: ${path}`);
      return text;
    },
    makeList: (connection, tempRoot) => {
      asked.push({ connection, tempRoot });
      return {
        list: async () => {
          if (options.listFails) throw new ActualError("auth-failed");
          return [HOME];
        },
        dispose: () => {
          disposed += 1;
        },
      };
    },
    makeSource: (connection, tempRoot, writes): EditableSource => {
      made.push({ connection, tempRoot });
      mayWrite.push(writes);
      return {
        open: async () => {
          events.push("open");
          if (options.openFails) throw new ActualError("auth-failed");
          return readerLogging(events);
        },
        openToEdit: async () => {
          events.push("open to edit");
          return fakeEditor({
            setCategory: async ({ transactionId }) => {
              events.push(`set the category of ${transactionId}`);
              return { transaction: row({ id: transactionId }), changed: true };
            },
          });
        },
        dispose: () => {
          disposed += 1;
        },
      };
    },
  });
  return {
    loop,
    sent,
    events,
    made,
    asked,
    mayWrite,
    disposed: () => disposed,
  };
}

const SPEC: WorkerSpec = {
  serverUrl: "https://actual.example.test",
  syncId: "sync-user-b",
  apiKey: { file: "/s/key" },
  encryptionPassword: { file: "/s/password" },
  tempRoot: "/tmp/root",
};

const HOME = { syncId: "sync-home", name: "Home", encrypted: false };

describe("which budgets a key opens", () => {
  const LIST = {
    type: "list-budgets",
    spec: {
      serverUrl: SPEC.serverUrl,
      apiKey: { value: KEY },
      tempRoot: "/tmp/root",
    },
  };

  it("is answered once, and the worker ends", async () => {
    const { loop, sent, events, asked, made } = setup();
    await loop.handle(LIST);
    await loop.handle(LIST);
    await loop.handle({ type: "init", spec: SPEC });
    expect(sent).toEqual([{ type: "budgets", budgets: [HOME] }]);
    expect(events).toEqual(["sent budgets", "finish"]);
    expect(made).toEqual([]);
    expect(asked).toEqual([
      {
        connection: {
          serverUrl: SPEC.serverUrl,
          credential: { kind: "api-key", key: KEY },
        },
        tempRoot: "/tmp/root",
      },
    ]);
  });

  it("fails as a code, and the worker ends", async () => {
    const { loop, sent, events } = setup({}, { listFails: true });
    await loop.handle(LIST);
    expect(sent).toEqual([
      { type: "init-failed", error: { code: "auth-failed" } },
    ]);
    expect(events).toEqual(["sent init-failed", "finish"]);
  });

  it("isn't asked of a worker that has a person", async () => {
    const { loop, asked } = setup({ "/s/key": KEY, "/s/password": "p" });
    await loop.handle({ type: "init", spec: SPEC });
    await loop.handle(LIST);
    expect(asked).toEqual([]);
  });

  it("leaves nothing on disk when the process exits meanwhile", async () => {
    const { loop, disposed } = setup();
    await loop.handle(LIST);
    loop.dispose();
    expect(disposed()).toBe(1);
  });
});

describe("init", () => {
  it("reads the secrets from their files and makes the source with them", async () => {
    const { loop, sent, made } = setup({
      "/s/key": `${KEY}\n`,
      "/s/password": " two words \n",
    });
    await loop.handle({ type: "init", spec: SPEC });
    expect(sent).toEqual([{ type: "ready" }]);
    expect(made).toEqual([
      {
        connection: {
          serverUrl: SPEC.serverUrl,
          credential: { kind: "api-key", key: KEY },
          syncId: "sync-user-b",
          // One final line break dropped; the rest kept as it is.
          encryptionPassword: " two words ",
        },
        tempRoot: "/tmp/root",
      },
    ]);
  });

  it("takes values as they are, in the one-person form", async () => {
    const { loop, made } = setup();
    await loop.handle({
      type: "init",
      spec: { ...SPEC, apiKey: { value: KEY }, encryptionPassword: undefined },
    });
    expect(made[0]?.connection.credential.key).toBe(KEY);
    expect(made[0]?.connection.encryptionPassword).toBeUndefined();
  });

  it.each([
    ["missing", {}, "The api key file could not be read."],
    ["empty", { "/s/key": " \n" }, "The api key file is empty."],
  ])(
    "fails when the key file is %s, saying which file, not its path",
    async (_, files, reason) => {
      const { loop, sent, made } = setup({ ...files, "/s/password": "p" });
      await loop.handle({ type: "init", spec: SPEC });
      expect(made).toEqual([]);
      expect(sent).toEqual([
        {
          type: "init-failed",
          error: { code: "credential-unreadable", reason },
        },
      ]);
      expect(JSON.stringify(sent)).not.toContain("/s/key");
    },
  );

  it("fails as the source does when the connection is refused", async () => {
    const sent: FromWorker[] = [];
    const loop = createWorkerLoop({
      send: (message) => sent.push(message),
      finish: () => undefined,
      readFile: () => "not-a-key",
      makeList: () => {
        throw new Error("no list here");
      },
      makeSource: () => {
        throw new ActualError("invalid-connection", { reason: "Not a key." });
      },
    });
    await loop.handle({
      type: "init",
      spec: { ...SPEC, encryptionPassword: undefined },
    });
    expect(sent).toEqual([
      {
        type: "init-failed",
        error: { code: "invalid-connection", reason: "Not a key." },
      },
    ]);
    expect(JSON.stringify(sent)).not.toContain("not-a-key");
  });

  it("ignores a second init: a worker serves one person", async () => {
    const { loop, made } = setup({ "/s/key": KEY, "/s/password": "p" });
    await loop.handle({ type: "init", spec: SPEC });
    await loop.handle({ type: "init", spec: { ...SPEC, syncId: "other" } });
    expect(made).toHaveLength(1);
  });
});

describe("calls", () => {
  async function ready(options: { openFails?: boolean } = {}) {
    const fixture = setup({ "/s/key": KEY, "/s/password": "p" }, options);
    await fixture.loop.handle({ type: "init", spec: SPEC });
    fixture.sent.length = 0;
    return fixture;
  }

  it("opens and reads, answering each by id, then answers close and finishes", async () => {
    const { loop, sent, events } = await ready();
    events.length = 0;
    await loop.handle({ type: "call", id: 1, method: "open" });
    await loop.handle({ type: "call", id: 2, method: "accountTotals" });
    await loop.handle({
      type: "call",
      id: 3,
      method: "transactions",
      arg: { start: "2026-01-01", end: "2026-01-31" },
    });
    await loop.handle({ type: "call", id: 4, method: "close" });
    expect(sent).toEqual([
      { type: "result", id: 1, value: null },
      {
        type: "result",
        id: 2,
        value: { all: 1, onBudget: 1, offBudget: 0, closed: 0 },
      },
      { type: "result", id: 3, value: [] },
      { type: "result", id: 4, value: null },
    ]);
    // The reader's own close (which removes the copy with the process
    // still running) is never called: the worker finishes instead,
    // once the answer has left.
    expect(events).toEqual([
      "open",
      "sent result",
      "sent result",
      "transactions 2026-01-01..2026-01-31",
      "sent result",
      "sent result",
      "finish",
    ]);
  });

  it("answers nothing once finished", async () => {
    const { loop, sent } = await ready();
    await loop.handle({ type: "call", id: 1, method: "open" });
    await loop.handle({ type: "call", id: 2, method: "close" });
    sent.length = 0;
    await loop.handle({ type: "call", id: 3, method: "open" });
    expect(sent).toEqual([]);
  });

  it("runs calls one at a time, in the order they came", async () => {
    const { loop, events } = await ready();
    events.length = 0;
    await Promise.all([
      loop.handle({ type: "call", id: 1, method: "open" }),
      loop.handle({ type: "call", id: 2, method: "accounts" }),
      loop.handle({ type: "call", id: 3, method: "close" }),
    ]);
    expect(events.filter((e) => !e.startsWith("sent"))).toEqual([
      "open",
      "accounts",
      "finish",
    ]);
  });

  it("refuses a read with no budget open, and a second open: one per worker", async () => {
    const { loop, sent } = await ready();
    await loop.handle({ type: "call", id: 1, method: "accounts" });
    await loop.handle({ type: "call", id: 2, method: "open" });
    await loop.handle({ type: "call", id: 3, method: "open" });
    expect(sent).toEqual([
      { type: "error", id: 1, error: { code: "closed" } },
      { type: "result", id: 2, value: null },
      { type: "error", id: 3, error: { code: "already-open" } },
    ]);
  });

  it("answers a failed open, then finishes: the worker ends with it", async () => {
    const { loop, sent, events } = await ready({ openFails: true });
    events.length = 0;
    await loop.handle({ type: "call", id: 1, method: "open" });
    await loop.handle({ type: "call", id: 2, method: "open" });
    // The second open is never answered: the worker is finishing.
    expect(sent).toEqual([
      { type: "error", id: 1, error: { code: "auth-failed" } },
    ]);
    expect(events).toEqual(["open", "sent error", "finish"]);
  });

  it("sends a failure that isn't the adapter's as a bare code", async () => {
    const { loop, sent } = await ready();
    await loop.handle({ type: "call", id: 1, method: "open" });
    await loop.handle({ type: "call", id: 2, method: "format" });
    expect(sent[1]).toEqual({
      type: "error",
      id: 2,
      error: { code: "actual-error" },
    });
    expect(JSON.stringify(sent)).not.toContain("secret");
  });

  it("refuses calls before init, and drops what isn't a message", async () => {
    const { loop, sent } = setup();
    await loop.handle({ type: "call", id: 1, method: "open" });
    await loop.handle("open");
    await loop.handle({ type: "call", id: 2, method: "drop-table" });
    expect(sent).toEqual([{ type: "error", id: 1, error: { code: "closed" } }]);
  });

  it("disposes the source on dispose", async () => {
    const { loop, disposed } = await ready();
    loop.dispose();
    expect(disposed()).toBe(1);
  });
});

describe("a change", () => {
  const CHANGE = {
    type: "call",
    method: "setCategory",
    arg: { transactionId: "t", from: null, to: "c" },
  };
  const spec = {
    ...SPEC,
    apiKey: { value: KEY },
    encryptionPassword: undefined,
  };

  it("is made by a worker started for one, which opens the budget for it", async () => {
    const { loop, sent, events, mayWrite } = setup();
    await loop.handle({ type: "init", spec: { ...spec, writes: true } });
    await loop.handle({ type: "call", id: 1, method: "open" });
    await loop.handle({ ...CHANGE, id: 2 });
    expect(mayWrite).toEqual([true]);
    expect(events.filter((e) => !e.startsWith("sent"))).toEqual([
      "open to edit",
      "set the category of t",
    ]);
    expect(sent[2]).toMatchObject({
      type: "result",
      id: 2,
      value: { changed: true },
    });
  });

  it("is refused by any other, which only opens for reading", async () => {
    const { loop, sent, events, mayWrite } = setup();
    await loop.handle({ type: "init", spec });
    await loop.handle({ type: "call", id: 1, method: "open" });
    await loop.handle({ ...CHANGE, id: 2 });
    expect(mayWrite).toEqual([false]);
    expect(events.filter((e) => !e.startsWith("sent"))).toEqual(["open"]);
    expect(sent[2]).toEqual({
      type: "error",
      id: 2,
      error: { code: "writes-off" },
    });
  });
});
