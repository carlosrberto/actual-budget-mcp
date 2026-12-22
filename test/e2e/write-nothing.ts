// Runs every tool of the registry in this process, on one open copy of a
// person's budget, and checks after each that the copy itself holds no
// new change.
//
// Read in @actual-app/api 26.12.0 (`_applyMessages`, dist/index.js): any
// change made through the library is written to the copy's
// `messages_crdt` table in the same transaction that makes it; sending
// it comes later, from a delayed sync. So a write shows here at once,
// even one a worker would have exited too early to send.

import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";
import { createLocalBudgetSource } from "../../src/actual/index.js";
import { type BudgetAccess, TOOLS } from "../../src/tools/index.js";
import type { SeededPerson } from "../global-setup.js";
import { connectionFor, entries, tempRoot } from "./helpers.js";
import { argsOf } from "./tool-args.js";

interface Changes {
  readonly messages: number;
  readonly newest: string | null;
}

/** The copy's own changes, read from its file beside the library. */
function changesIn(file: string): Changes {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const row = db
      .prepare(
        "SELECT count(*) AS messages, max(timestamp) AS newest FROM messages_crdt",
      )
      .get();
    return { messages: Number(row?.messages), newest: String(row?.newest) };
  } finally {
    db.close();
  }
}

/** The database of the one budget in a private copy's directory. */
async function databaseIn(root: string): Promise<string> {
  const [copy = ""] = await entries(root);
  for (const name of await entries(join(root, copy))) {
    const file = join(root, copy, name, "db.sqlite");
    try {
      changesIn(file);
      return file;
    } catch {
      // Not a budget's directory.
    }
  }
  throw new Error("no budget in the copy");
}

export function itWritesNothing(
  person: SeededPerson,
  today: string,
  /** Arguments that differ from tool-args.ts's, for a budget without them. */
  args: Readonly<Record<string, Record<string, unknown>>> = {},
): void {
  it("no tool leaves a change in the copy it reads", async () => {
    const root = await tempRoot();
    const source = createLocalBudgetSource(connectionFor(person), {
      tempRoot: root,
    });
    const reader = await source.open();
    try {
      const file = await databaseIn(root);
      const before = changesIn(file);
      // Else an empty table could pass for one that never changes.
      expect(before.messages).toBeGreaterThan(0);
      const budget: BudgetAccess = { read: (use) => use(reader) };
      for (const tool of TOOLS) {
        const input = tool.input.parse(args[tool.name] ?? argsOf(tool.name));
        await tool.run(input, { budget, today: () => today });
        expect(changesIn(file), tool.name).toEqual(before);
      }
    } finally {
      await reader.close();
    }
  });
}
