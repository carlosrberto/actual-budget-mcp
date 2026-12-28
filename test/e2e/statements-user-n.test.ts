// A bank statement checked against a real Actual through MCP, and what it
// has and Actual hasn't added (decision 0039): November's lines of
// test/seed/user-n.ts on Checking, and the rest on Wallet. User N's budget is
// this file's alone.

import { rm } from "node:fs/promises";
import * as api from "@actual-app/api";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ENV } from "../../src/config.js";
import type { GetStatementComparisonOutput } from "../../src/tools/get-statement-comparison.js";
import { type HoldProxy, startHoldProxy } from "../harness/hold-proxy.js";
import { today } from "../seed/apply.js";
import { USER_N_CLEARED_AFTER, USER_N_DUE } from "../seed/user-n.js";
import { context, tempRoot } from "./helpers.js";
import { envFor, leakedSecrets, loggedText, startServer } from "./mcp.js";
import {
  type Changed,
  cutShort,
  type Row,
  type Writer,
  writer,
} from "./writes.js";

type Comparison = GetStatementComparisonOutput;
type Added = {
  readonly created: boolean;
  readonly createdCount: number;
  readonly transactions: readonly (Changed & {
    readonly schedule: { readonly name: string | null } | null;
    readonly filledByRules?: readonly string[];
  })[];
};
type Library = Awaited<ReturnType<typeof api.init>>;

const { userN, serverUrl } = context();

let proxy: HoldProxy;
let n: Writer;
beforeAll(async () => {
  proxy = await startHoldProxy(serverUrl);
  n = await writer(userN, { [ENV.serverUrl]: proxy.url });
});
afterAll(async () => {
  await n?.server.close();
  await proxy?.close();
});

/** Uses the budget as Actual's app would, from this test's own process. */
async function inActual<T>(use: (library: Library) => Promise<T>): Promise<T> {
  const dataDir = await tempRoot();
  try {
    const library = await api.init({
      serverURL: serverUrl,
      sessionToken: userN.apiKey,
      dataDir,
      verbose: false,
    });
    await api.downloadBudget(userN.syncId);
    const answer = await use(library);
    await api.sync();
    await api.shutdown();
    return answer;
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
}

async function leavingNoTrace<T>(use: () => Promise<T>): Promise<T> {
  const before = await n.messages();
  const answer = await use();
  expect(await n.messages()).toBe(before);
  return answer;
}

/** November's statement, in its order: the table of test/seed/user-n.ts. */
const NOVEMBER = [
  { date: "2026-11-03", amount: "-12.50" },
  { date: "2026-11-05", amount: "-42.00" },
  { date: "2026-11-12", amount: "-90.00" },
  { date: "2026-11-15", amount: "-200.00" },
  { date: "2026-11-18", amount: "-15.00" },
  { date: "2026-11-20", amount: "-2.90" },
  { date: "2026-11-20", amount: "-2.90" },
  { date: "2026-11-22", amount: "-33.00" },
  { date: "2026-11-23", amount: "-8.40" },
  { date: "2026-11-23", amount: "64.00" },
];
const PERIOD = { start: "2026-11-01", end: "2026-11-30" };
const compare = (lines = NOVEMBER) =>
  n.call<Comparison>("get_statement_comparison", {
    account: "Checking",
    lines,
    ...PERIOD,
  });

/** Lines 7 to 9, as the person said yes to them. */
const MISSING = [
  { ...NOVEMBER[7], newPayee: "Village Bakery" },
  { ...NOVEMBER[8], newPayee: "Village Bakery", notes: "bread" },
  { ...NOVEMBER[9], payee: "Corner Market" },
];
const add = (args: Record<string, unknown>) =>
  n.call<Added>("create_statement_transactions", args);

describe("a schedule due today that posts by itself", () => {
  // First, while nothing has posted them: any plain use of the library would.
  it("is linked to the one item that pays it, and not posted again", async () => {
    const day = today();
    const answer = await add({
      account: "Wallet",
      transactions: [
        { date: day, amount: "-43.21", payee: "Landlord" },
        { date: day, amount: "-11.11" },
      ],
      requestKey: "n-due-0001",
    });
    expect(answer.transactions.map(({ schedule }) => schedule)).toEqual([
      expect.objectContaining({ name: "Rent" }),
      null,
    ]);
    await inActual((library) =>
      library.send("schedule/force-run-service" as never),
    );
    const rows = await n.rows({ account: "Wallet", start: day, end: day });
    const cents = rows.map(({ amount }) => amount.cents).sort((a, b) => a - b);
    // The one nobody paid was posted: the schedules did run.
    expect(cents).toEqual([USER_N_DUE.rent, USER_N_DUE.gym, -1111]);
  });
});

describe("November's statement", () => {
  it("is compared as the seed's table says, and nothing is written", async () => {
    const answer = await leavingNoTrace(() => compare());
    const row = (date: string, amountCents: number, more = {}) =>
      expect.objectContaining({ date, amountCents, ...more });
    expect(answer).toMatchObject({
      account: { name: "Checking" },
      ...PERIOD,
      counts: {
        lines: 10,
        matched: 5,
        missing: 3,
        doubtful: 2,
        onlyInActual: 1,
      },
      matched: [
        {
          line: 0,
          transaction: row("2026-11-03", -1250, { payee: "Corner Market" }),
        },
        {
          line: 1,
          transaction: row("2026-11-10", -4200, { payee: "Book Shop" }),
        },
        { line: 2, transaction: row("2026-11-12", -9000, { split: true }) },
        {
          line: 3,
          transaction: row("2026-11-15", -20000, {
            payee: null,
            transferTo: "Savings",
          }),
        },
        {
          line: 4,
          transaction: row("2026-11-18", -1500, { reconciled: true }),
        },
      ],
      missing: [{ line: 7 }, { line: 8 }, { line: 9 }],
      doubtful: [
        {
          lines: [{ line: 5 }, { line: 6 }],
          candidates: [row("2026-11-20", -290), row("2026-11-20", -290)],
        },
      ],
      onlyInActual: [
        row("2026-11-25", -777, { payee: "Florist", cleared: false }),
      ],
      leftOut: [
        expect.objectContaining({ what: "the account's starting balance" }),
      ],
    });
    expect(answer).not.toHaveProperty("signsLookReversed");
    // A part of the split is no line's.
    expect(JSON.stringify(answer)).not.toContain('"amountCents":-6000');
  });

  it("says when its amounts were given the wrong way round", async () => {
    const reversed = NOVEMBER.map(({ date, amount }) => ({
      date,
      amount: amount.startsWith("-") ? amount.slice(1) : `-${amount}`,
    }));
    const answer = await compare(reversed);
    expect(answer.signsLookReversed).toBe(true);
    expect(answer.counts.matched).toBe(0);
  });

  it("is compared, and not added to, by someone whose writes are off", async () => {
    const reader = await startServer(envFor(userN));
    try {
      const names = (await reader.client.listTools()).tools.map(
        ({ name }) => name,
      );
      expect(names).toContain("get_statement_comparison");
      expect(names).not.toContain("create_statement_transactions");
      const result = await reader.client.callTool({
        name: "get_statement_comparison",
        arguments: { account: "Checking", lines: NOVEMBER, ...PERIOD },
      });
      expect(result.structuredContent).toEqual(await compare());
    } finally {
      await reader.close();
    }
  });

  let added: Added;
  it("has its missing lines added at once, cleared, one new payee for two", async () => {
    const args = {
      account: "Checking",
      transactions: MISSING,
      requestKey: "n-nov-0001",
    };
    added = await add(args);
    expect(added).toMatchObject({
      created: true,
      createdCount: 3,
      transactions: [
        {
          transaction: {
            date: "2026-11-22",
            payee: "Village Bakery",
            cleared: true,
          },
        },
        {
          transaction: {
            date: "2026-11-23",
            payee: "Village Bakery",
            notes: "bread",
          },
        },
        {
          transaction: { payee: "Corner Market", category: "Food" },
          filledByRules: ["category"],
        },
      ],
    });
    // As anyone else downloads it: in the statement's order on one day.
    const rows = await n.rows({
      account: "Checking",
      start: "2026-11-22",
      end: "2026-11-23",
    });
    expect(rows).toEqual(
      [added.transactions[1], added.transactions[2], added.transactions[0]].map(
        (one) => one?.transaction,
      ),
    );
    const { payees } = await n.call<{ payees: readonly { name: string }[] }>(
      "list_payees",
      {},
    );
    expect(payees.filter(({ name }) => name === "Village Bakery")).toHaveLength(
      1,
    );
    // The same call again adds nothing, and says what the first did.
    expect(await leavingNoTrace(() => add(args))).toEqual({
      ...added,
      created: false,
      createdCount: 0,
    });
  });

  it("isn't added again with another key", async () => {
    const said = await leavingNoTrace(() =>
      n.refused("create_statement_transactions", {
        account: "Checking",
        transactions: MISSING,
        requestKey: "n-nov-again",
      }),
    );
    expect(said).toContain("possible-duplicate");
    expect(said).toContain("transactions[0] (id ");
  });

  it("then matches, and the account is reconciled with the bank", async () => {
    const answer = await compare();
    expect(answer.counts).toMatchObject({
      matched: 8,
      missing: 0,
      doubtful: 2,
    });
    // The person says which fare is which; both are cleared either way.
    const toClear = [
      ...answer.matched.map(({ transaction }) => transaction),
      ...answer.doubtful.flatMap(({ candidates }) => candidates),
    ]
      .filter(({ cleared }) => !cleared)
      .map(({ id, date, amountCents }) => ({
        transactionId: id,
        date,
        amountCents,
      }));
    expect(toClear).toHaveLength(6);
    await n.call("update_transactions_cleared", {
      cleared: true,
      transactions: toClear,
    });
    const bankBalance = (USER_N_CLEARED_AFTER / 100).toFixed(2);
    const standing = await n.call<{
      toLockCount: number;
      difference: { cents: number };
    }>("get_account_reconciliation", { account: "Checking", bankBalance });
    expect(standing.difference.cents).toBe(0);
    const reconciled = await n.call<{
      matchesBank: boolean;
      toLockCount: number;
    }>("reconcile_account", {
      account: "Checking",
      bankBalance,
      toLockCount: standing.toLockCount,
    });
    expect(reconciled).toMatchObject({ matchesBank: true, toLockCount: 0 });
  });
});

describe("a list with something wrong", () => {
  it("adds nothing, not even the new payee of another item", async () => {
    const said = await leavingNoTrace(() =>
      n.refused("create_statement_transactions", {
        account: "Wallet",
        transactions: [
          { date: "2026-12-01", amount: "-3", newPayee: "Fresh Stall" },
          { date: "2026-12-02", amount: "-4", newPayee: "Corner Market" },
          { date: "2026-12-03", amount: "-5" },
        ],
        requestKey: "n-bad-0001",
      }),
    );
    expect(said).toContain("transactions[1]: A payee, or an account");
    const { payees } = await n.call<{ payees: readonly { name: string }[] }>(
      "list_payees",
      {},
    );
    expect(payees.map(({ name }) => name)).not.toContain("Fresh Stall");
    expect(
      await n.rows({
        account: "Wallet",
        start: "2026-12-01",
        end: "2026-12-03",
      }),
    ).toEqual([]);
  });
});

describe("an answer lost", () => {
  it("is found by the same call: three transactions, not six", async () => {
    const args = {
      account: "Wallet",
      transactions: [
        { date: "2026-12-05", amount: "-6", newPayee: "Night Market" },
        { date: "2026-12-05", amount: "-7" },
        { date: "2026-12-06", amount: "8" },
      ],
      requestKey: "n-lost-1",
    };
    const said = await cutShort(
      n,
      proxy,
      "create_statement_transactions",
      args,
      () => proxy.releaseLosingAnswer(),
    );
    expect(said).toContain("write-unconfirmed");
    const answer = await leavingNoTrace(() => add(args));
    expect(answer).toMatchObject({ created: false, createdCount: 0 });
    const rows: readonly Row[] = await n.rows({
      account: "Wallet",
      start: "2026-12-05",
      end: "2026-12-06",
    });
    expect(rows).toHaveLength(3);
    expect(rows).toEqual(
      [
        answer.transactions[2],
        answer.transactions[0],
        answer.transactions[1],
      ].map((one) => one?.transaction),
    );
  });
});

it("logged ids alone: no day, amount, payee or note", () => {
  const text = n.server.stderr();
  const said = loggedText(text);
  for (const word of ["Bakery", "bread", "Stall", "2026-11", "-33", "3300"]) {
    expect(said).not.toContain(word);
  }
  expect(leakedSecrets(text, [userN.apiKey])).toEqual([]);
  expect(n.server.stdoutProblems()).toEqual([]);
});
