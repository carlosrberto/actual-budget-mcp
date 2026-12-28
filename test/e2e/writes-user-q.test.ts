// What is done with schedules, against the real Actual (decision 0040).
// User Q's budget is this file's alone: a schedule in it is due today and
// posts by itself, which nothing here may cause.

import { rm } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as sleep } from "node:timers/promises";
import * as api from "@actual-app/api";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deliverChange } from "../../src/actual/deliver-change.js";
import { today } from "../seed/apply.js";
import { context, entries, tempRoot } from "./helpers.js";
import { type Writer, writer } from "./writes.js";

type Library = Awaited<ReturnType<typeof api.init>>;

const { userQ, serverUrl } = context();

let q: Writer;
beforeAll(async () => {
  q = await writer(userQ);
});
afterAll(async () => {
  await q?.server.close();
});

describe("Actual's schedule service, once a schedule that posts by itself is changed", () => {
  /** The changes a copy holds, sent or not: which tables each is of. */
  async function changesIn(dataDir: string): Promise<string[]> {
    for (const name of await entries(dataDir)) {
      try {
        const file = join(dataDir, name, "db.sqlite");
        const db = new DatabaseSync(file, { readOnly: true });
        const rows = db.prepare("SELECT dataset FROM messages_crdt").all();
        db.close();
        return rows.map(({ dataset }) => String(dataset));
      } catch {
        // Not the budget's directory.
      }
    }
    throw new Error("no budget in the copy");
  }

  /**
   * Sets Insurance's amount in a copy opened as src/actual/local.ts does (the
   * service asleep, no session left), then lets `send` send it. Answers what
   * was made in the copy before and after that, and what was posted.
   */
  async function sentBy(
    amount: number,
    send: (library: Library) => Promise<unknown>,
  ) {
    const dataDir = await tempRoot();
    try {
      const library = await api.init({
        serverURL: serverUrl,
        sessionToken: userQ.apiKey,
        dataDir,
        verbose: false,
      });
      let opening = true;
      library.on("sync", (event: { type?: unknown }) => {
        if (!opening || event?.type !== "start") return;
        void library.send("save-prefs", { lastScheduleRun: today() });
      });
      await api.downloadBudget(userQ.syncId);
      opening = false;
      await library.send("subscribe-set-token", { token: "" });
      const lastRun = async () =>
        ((await library.send("load-prefs")) as { lastScheduleRun?: string })
          .lastScheduleRun;
      const asleep = await lastRun();
      const opened = await changesIn(dataDir);
      const { data } = (await api.aqlQuery(
        api.q("schedules").filter({ name: "Insurance" }).select("id"),
      )) as { data: { id: string }[] };
      await library.send("schedule/update", {
        schedule: { id: data[0]?.id },
        conditions: [{ op: "is", field: "amount", value: amount }],
      } as never);
      const woken = await lastRun();
      const made = (await changesIn(dataDir)).slice(opened.length);
      await send(library);
      // The service runs beside the sync that woke it: give it its time.
      await sleep(500);
      const after = (await changesIn(dataDir)).slice(opened.length);
      await library.send("close-budget");
      return { asleep, woken, made, after };
    } finally {
      await rm(dataDir, { recursive: true, force: true });
    }
  }

  it("runs at the next sync, and posts what is due", async () => {
    const { asleep, woken, made, after } = await sentBy(
      -5100,
      async (library) => {
        await library.send("subscribe-set-token", { token: userQ.apiKey });
        await api.sync();
        await library.send("subscribe-set-token", { token: "" });
      },
    );
    expect([asleep, woken]).toEqual([today(), undefined]);
    expect(made).not.toContain("transactions");
    expect(after).toContain("transactions");
  });

  it("stays asleep when this server sends the change, which leaves alone", async () => {
    const before = await q.messages();
    const { woken, made, after } = await sentBy(-5000, (library) =>
      deliverChange(library, userQ.apiKey),
    );
    expect(woken).toBeUndefined();
    expect(after).toEqual(made);
    // The rule alone: keeping the service asleep is no change of the budget.
    expect(new Set(made)).toEqual(new Set(["rules"]));
    expect(await q.messages()).toBe(before + made.length);
  });
});
