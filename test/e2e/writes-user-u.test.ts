// Merging payees, through MCP against the real Actual: what moves and what is
// said of it, what is refused, and that a repeat never does it twice. User U's
// budget is this file's alone.

import * as api from "@actual-app/api";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ENV } from "../../src/config.js";
import type { ListPayeesOutput } from "../../src/tools/list-payees.js";
import type { SearchTransactionsOutput } from "../../src/tools/search-transactions.js";
import { type HoldProxy, startHoldProxy } from "../harness/hold-proxy.js";
import { context } from "./helpers.js";
import { inActual } from "./in-actual.js";
import { leakedSecrets, loggedText, logLines } from "./mcp.js";
import { cutShort, type Writer, writer } from "./writes.js";

type Args = Record<string, unknown>;
interface Merged {
  readonly changed: boolean;
  readonly merged: readonly object[];
  readonly disagreeing: readonly { readonly text: string }[];
}

const MERGE = "merge_payees";
const { userU, serverUrl } = context();
const idOf = (name: string) => userU.payeeIds[name] as string;

let proxy: HoldProxy;
let t: Writer;
beforeAll(async () => {
  proxy = await startHoldProxy(serverUrl);
  t = await writer(userU, { [ENV.serverUrl]: proxy.url });
});
afterAll(async () => {
  await t?.server.close();
  await proxy?.close();
});

const merge = (args: Args) => t.call<Merged>(MERGE, args);
const countOf = async (payee: string | string[]) =>
  (await t.call<SearchTransactionsOutput>("search_transactions", { payee }))
    .totals.count;
const payees = async () =>
  (await t.call<ListPayeesOutput>("list_payees", {})).payees.map(
    ({ name }) => name,
  );

/** Refused, with Actual's server as it was. */
async function refused(args: Args): Promise<string> {
  const before = await t.messages();
  const said = await t.refused(MERGE, args);
  expect(await t.messages()).toBe(before);
  return said;
}

/** The same call again: it answers that it is so, and sends nothing. */
async function repeated(args: Args): Promise<Merged> {
  const before = await t.messages();
  const answer = await merge(args);
  expect(await t.messages()).toBe(before);
  return answer;
}

const BAKERIES = {
  keep: "Bakery",
  merge: ["BAKERY 01", "bakery 02"],
  transactionCount: 4,
};

describe("refusing", () => {
  it.each<[string, Args, RegExp]>([
    ["another number", { transactionCount: 3 }, /would move: 4, and.*says 3/],
    ["the kept one among them", { merge: ["Bakery"] }, /can't be one of/],
    ["an account's payee to keep", { keep: "Savings" }, /for an account/],
    ["an account's payee to merge", { merge: "Savings" }, /for an account/],
    ["a misspelled name", { merge: "BAKERY 03" }, /not-found.*BAKERY 01/],
    ["no payee to merge", { merge: [] }, /1 to 50/],
  ])("%s", async (_, args, why) => {
    expect(await refused({ ...BAKERIES, ...args })).toMatch(why);
  });
});

describe("merging", () => {
  it("moves what they have, and says what it did elsewhere", async () => {
    expect(await countOf(BAKERIES.merge)).toBe(BAKERIES.transactionCount);
    const others = await countOf("Kiosk");
    const answer = await merge(BAKERIES);
    const same = { favorite: false, learnsCategories: true, locations: 0 };
    expect(answer).toMatchObject({
      changed: true,
      kept: { id: idOf("Bakery"), name: "Bakery", transactions: 5, ...same },
      merged: [
        { id: idOf("BAKERY 01"), transactions: 2, splits: 0, ...same },
        { id: idOf("BAKERY 02"), transactions: 2, splits: 1, ...same },
      ],
      rules: 2,
      schedules: 0,
      disagreeingCount: 3,
    });
    // Food by two, Fun by one: each is against another.
    expect(answer.disagreeing.map(({ text }) => text).sort()).toEqual([
      'If payee is "Bakery": set the category to "Food".',
      'If payee is "Bakery": set the category to "Food".',
      'If payee is "Bakery": set the category to "Fun".',
    ]);
    expect(await countOf("Bakery")).toBe(5);
    expect(await countOf("Kiosk")).toBe(others);
    const left = await payees();
    expect(left).toContain("Bakery");
    expect(left.filter((name) => name.startsWith("BAKERY"))).toEqual([]);
  });

  it("does nothing when repeated, by name or by id", async () => {
    const done = { changed: false, merged: [], disagreeingCount: 0 };
    expect(await repeated(BAKERIES)).toMatchObject(done);
    const ids = ["BAKERY 01", "BAKERY 02"].map(idOf);
    expect(await repeated({ ...BAKERIES, merge: ids })).toMatchObject(done);
    // Gone, but not into this one: it has fewer than would have moved.
    expect(await refused({ ...BAKERIES, keep: "Kiosk" })).toMatch(
      /weren't merged into it/,
    );
    expect(
      await refused({ ...BAKERIES, merge: ["BAKERY 01", "Kiosk"] }),
    ).toMatch(/1 is gone already/);
  });

  it("finds what landed when the answer was lost, and moves a schedule", async () => {
    const args = {
      keep: "Landlord",
      merge: "LANDLORD 01",
      transactionCount: 1,
    };
    const said = await cutShort(t, proxy, MERGE, args, () =>
      proxy.releaseLosingAnswer(),
    );
    expect(said).toContain("write-unconfirmed");
    expect(await repeated(args)).toMatchObject({ changed: false });
    const values = await inActual(userU, async () =>
      (await api.getRules())
        .filter(({ actions }) => actions.some((a) => a.op === "link-schedule"))
        .flatMap(({ conditions }) => conditions)
        .filter(({ field }) => field === "payee")
        .map(({ value }) => value),
    );
    expect(values).toEqual([idOf("Landlord")]);
  });
});

describe("an id that is any text", () => {
  // Actual puts an id in its SQL as it is, and takes one that starts with `$`
  // for a field and with `:` for a parameter.
  const ODD = [
    "x' OR '1'='1",
    // The same, in a list of ids: a delete takes the rows it finds with one.
    "x') OR ('1'='1",
    "x'",
    "$id",
    "$nope",
    ":id",
    "x\0y",
  ];

  // A deleted rule, for one of them to be taken for.
  beforeAll(async () => {
    const { rule } = await t.call<{ rule: { id: string; text: string } }>(
      "create_rule",
      {
        conditions: [{ field: "notes", op: "is", value: "Tea" }],
        actions: [{ does: "set-category", value: "Food" }],
      },
    );
    await t.call("delete_rule", { rule: rule.id, current: rule.text });
  });

  it.each(ODD)("%j names nothing, and changes nothing", async (id) => {
    const rows = await t.rows({ limit: 100 });
    const before = await t.messages();
    const gone = (tool: string, args: Args) =>
      expect(t.refused(tool, args)).resolves.toMatch(/not-found/);
    for (const { account, date, amount, payee, category, notes } of rows) {
      const current = { account, date, payee, category, notes };
      const amountCents = amount.cents;
      await gone("delete_transaction", {
        transactionId: id,
        current: { ...current, amountCents },
      });
      await gone("update_transaction_category", {
        transactionId: id,
        category: category === "Food" ? "Fun" : "Food",
        currentCategory: category,
      });
      await gone("update_transaction", {
        transactionId: id,
        current: { ...current, amountCents },
        changes: { notes: "Changed" },
      });
      await gone("update_transactions_cleared", {
        cleared: false,
        transactions: [{ transactionId: id, date, amountCents }],
      });
    }
    // Not "deleted already" either, with one that was.
    await gone("delete_rule", { rule: id, current: "If payee is nothing" });
    expect(await t.messages()).toBe(before);
    expect(await t.rows({ limit: 100 })).toEqual(rows);
  });

  it("still names what an importer gave it to", async () => {
    // As a condition, it is true of every row.
    const quoted = "a' OR '1'='1";
    const ids = ["$7", ":7", "2026/11/12 #1"];
    await inActual(userU, async () => {
      await api.addTransactions(
        userU.accountIds.checking as string,
        [...ids, quoted].map((id) => ({
          id,
          account: userU.accountIds.checking as string,
          date: "2026-11-12",
          amount: -100,
        })),
      );
    });
    for (const id of ids) {
      const { changed, transaction } = await t.call(
        "update_transaction_category",
        { transactionId: id, category: "Food", currentCategory: null },
      );
      expect([changed, transaction.id]).toEqual([true, id]);
    }
    // Found, and refused: Actual's own change would take others with it.
    const rows = await t.rows({ limit: 100 });
    const before = await t.messages();
    const why = /can't change a transaction whose id has a quote/;
    expect(
      await t.refused("update_transaction_category", {
        transactionId: quoted,
        category: "Food",
        currentCategory: null,
      }),
    ).toMatch(why);
    expect(
      await t.refused("delete_transaction", {
        transactionId: quoted,
        current: {
          account: "Checking",
          date: "2026-11-12",
          amountCents: -100,
          payee: null,
          category: null,
          notes: null,
        },
      }),
    ).toMatch(why);
    expect(await t.messages()).toBe(before);
    expect(await t.rows({ limit: 100 })).toEqual(rows);
  });
});

it("logs the payees' ids, and no name", () => {
  const lines = logLines(t.server.stderr());
  const ids = ["Bakery", "BAKERY 01", "BAKERY 02"].map(idOf);
  expect(lines).toContainEqual(
    expect.objectContaining({ event: "write", tool: MERGE, ids }),
  );
  const text = loggedText(t.server.stderr());
  for (const name of ["Bakery", "BAKERY", "LANDLORD"]) {
    expect(text).not.toContain(name);
  }
  expect(leakedSecrets(text, [userU.apiKey])).toEqual([]);
});
