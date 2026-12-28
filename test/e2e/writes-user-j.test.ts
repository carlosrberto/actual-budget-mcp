// What the person's rules may do to a transaction added here, through MCP
// against the real Actual: fill in an empty category and empty notes, and
// nothing else, with a seeded rule for each other thing a rule can do.
// User J's budget is this file's alone.

import { rm } from "node:fs/promises";
import * as api from "@actual-app/api";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ENV } from "../../src/config.js";
import { type HoldProxy, startHoldProxy } from "../harness/hold-proxy.js";
import { today } from "../seed/apply.js";
import { USER_J_DUE } from "../seed/user-j.js";
import { context, tempRoot } from "./helpers.js";
import { leakedSecrets, loggedText, logLines } from "./mcp.js";
import {
  type Changed,
  cutShort,
  type Row,
  type Writer,
  writer,
} from "./writes.js";

type Args = Record<string, unknown>;
type Library = Awaited<ReturnType<typeof api.init>>;
type Created = Changed & {
  readonly schedule: { readonly name: string } | null;
  readonly parts?: readonly Row[];
  readonly filledByRules?: readonly string[];
  readonly leftOutOfRules?: readonly string[];
  readonly rulesNotUsed?: string;
};

const { userJ, serverUrl } = context();

let proxy: HoldProxy;
let j: Writer;
beforeAll(async () => {
  proxy = await startHoldProxy(serverUrl);
  j = await writer(userJ, { [ENV.serverUrl]: proxy.url });
});
afterAll(async () => {
  await j?.server.close();
  await proxy?.close();
});

/** Uses the budget as Actual's app would, from this test's own process. */
async function inActual<T>(use: (library: Library) => Promise<T>): Promise<T> {
  const dataDir = await tempRoot();
  try {
    const library = await api.init({
      serverURL: serverUrl,
      sessionToken: userJ.apiKey,
      dataDir,
      verbose: false,
    });
    await api.downloadBudget(userJ.syncId);
    const answer = await use(library);
    await api.sync();
    await api.shutdown();
    return answer;
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
}

async function leavingNoTrace<T>(use: () => Promise<T>): Promise<T> {
  const before = await j.messages();
  const answer = await use();
  expect(await j.messages()).toBe(before);
  return answer;
}

const NEW = { account: "Checking", amount: "12.34", direction: "out" };
const add = (args: Args) =>
  j.call<Created>("create_transaction", { ...NEW, ...args });
const on = (day: string) => j.rows({ start: day, end: day });

/** What the answer says of the rules, and nothing else. */
const ofRules = ({ filledByRules, leftOutOfRules, rulesNotUsed }: Created) => ({
  filledByRules,
  leftOutOfRules,
  rulesNotUsed,
});

/** The transaction as asked, whatever a rule wanted. */
const asked = (payee: string, date: string) => ({
  account: "Checking",
  date,
  amount: { cents: -1234, formatted: "-$12.34" },
  payee,
  category: null,
  notes: null,
  cleared: false,
});

describe("a schedule due today that posts by itself", () => {
  // First, while nothing has posted them: any plain use of the library would.
  it("is linked to its payment, which a rule fills in too", async () => {
    const args = {
      date: today(),
      amount: "43.21",
      payee: "Landlord",
      requestKey: "j-rent-1",
    };
    const answer = await add(args);
    expect(answer).toMatchObject({
      schedule: { name: "Rent" },
      transaction: { category: "Food" },
      filledByRules: ["category"],
    });
    expect(await leavingNoTrace(() => add(args))).toEqual({
      ...answer,
      created: false,
    });
  });

  it("isn't added again when Actual runs its schedules", async () => {
    await inActual((library) =>
      library.send("schedule/force-run-service" as never),
    );
    const cents = (await on(today())).map(({ amount }) => amount.cents).sort();
    // The one nobody paid was posted: the schedules did run.
    expect(cents).toEqual([USER_J_DUE.gym, USER_J_DUE.rent]);
  });
});

describe("a transaction added without a category or notes", () => {
  it("gets them from the person's rules, once", async () => {
    const day = "2026-12-01";
    const args = { date: day, payee: "Corner Market", requestKey: "j-fill-1" };
    const answer = await add(args);
    expect(answer.transaction).toMatchObject({
      ...asked("Corner Market", day),
      category: "Food",
      notes: "#groceries",
    });
    expect(ofRules(answer)).toEqual({
      filledByRules: ["category", "notes"],
    });
    expect(await on(day)).toEqual([answer.transaction]);
    expect(await leavingNoTrace(() => add(args))).toEqual({
      ...answer,
      created: false,
    });
  });

  it("is filled once when the first answer was lost, and the repeat says so", async () => {
    const day = "2026-12-02";
    const args = {
      ...NEW,
      date: day,
      payee: "Corner Market",
      requestKey: "j-lost-1",
    };
    const said = await cutShort(j, proxy, "create_transaction", args, () =>
      proxy.releaseLosingAnswer(),
    );
    expect(said).toContain("write-unconfirmed");
    const answer = await leavingNoTrace(() => add(args));
    expect(answer).toMatchObject({
      created: false,
      transaction: { category: "Food", notes: "#groceries" },
      filledByRules: ["category", "notes"],
    });
    expect(await on(day)).toEqual([answer.transaction]);
  });

  it("keeps the ones it was given, and hears what the rules wanted", async () => {
    const day = "2026-12-03";
    const args = {
      date: day,
      payee: "Corner Market",
      category: "Fun",
      notes: "a cake",
      requestKey: "j-given-1",
    };
    const answer = await add(args);
    expect(await on(day)).toEqual([answer.transaction]);
    expect(answer.transaction).toMatchObject({
      category: "Fun",
      notes: "a cake",
    });
    expect(ofRules(answer)).toEqual({ leftOutOfRules: ["category", "notes"] });
    const said = await leavingNoTrace(() =>
      j.refused("create_transaction", { ...NEW, ...args, category: "Food" }),
    );
    expect(said).toContain("used for a different");
  });

  it("stays without them with `applyRules: false`", async () => {
    const day = "2026-12-04";
    const args = {
      date: day,
      payee: "Corner Market",
      applyRules: false,
      requestKey: "j-without-1",
    };
    const answer = await add(args);
    expect(answer.transaction).toMatchObject(asked("Corner Market", day));
    expect(ofRules(answer)).toEqual({});
    expect(await leavingNoTrace(() => add(args))).toEqual({
      ...answer,
      created: false,
    });
  });
});

describe("a rule that would do more", () => {
  it.each<[string, string, string, object, object]>([
    [
      "sets the amount and the date",
      "Garage",
      "2026-12-05",
      { category: "Food" },
      { filledByRules: ["category"], leftOutOfRules: ["date", "amount"] },
    ],
    [
      "sets the account",
      "Kiosk",
      "2026-12-06",
      { category: "Food" },
      { filledByRules: ["category"], leftOutOfRules: ["account"] },
    ],
    [
      "sets the payee and the cleared state",
      "Chemist",
      "2026-12-07",
      { category: "Food" },
      { filledByRules: ["category"], leftOutOfRules: ["payee", "cleared"] },
    ],
    [
      "sets the payee, for which another rule sets the category",
      "Old Bakery",
      "2026-12-15",
      { category: "Fun" },
      { filledByRules: ["category"], leftOutOfRules: ["payee"] },
    ],
    ["splits it", "Toy Shop", "2026-12-08", {}, { rulesNotUsed: "split" }],
    ["deletes it", "Junk Mail", "2026-12-09", {}, { rulesNotUsed: "delete" }],
    [
      "makes it a transfer",
      "Piggy Bank",
      "2026-12-10",
      {},
      { rulesNotUsed: "transfer" },
    ],
    [
      "has a broken formula",
      "Power Company",
      "2026-12-11",
      { category: "Food" },
      { filledByRules: ["category"] },
    ],
  ])(
    "%s: the transaction is as asked, and alone",
    async (_, payee, day, filled, said) => {
      const args = { date: day, payee, requestKey: `j-more-${day}` };
      const answer = await add(args);
      expect(answer.transaction).toMatchObject({
        ...asked(payee, day),
        ...filled,
      });
      expect(ofRules(answer)).toEqual(said);
      expect(JSON.stringify(answer)).not.toMatch(/formula|error/i);
      // One row, on its day, and none elsewhere: no part, no other side.
      expect(await on(day)).toEqual([answer.transaction]);
      expect(await j.rows({ payee })).toEqual([answer.transaction]);
      expect(await leavingNoTrace(() => add(args))).toEqual({
        ...answer,
        created: false,
      });
    },
  );

  it("sets a category that an off-budget account can't have: only the notes are filled in", async () => {
    const answer = await add({
      account: "House",
      date: "2026-12-12",
      payee: "Corner Market",
      requestKey: "j-house-1",
    });
    expect(answer.transaction).toMatchObject({
      category: null,
      notes: "#groceries",
    });
    expect(ofRules(answer)).toEqual({
      filledByRules: ["notes"],
      leftOutOfRules: ["category"],
    });
  });

  it("sets the category of a split: its parts keep theirs", async () => {
    const answer = await add({
      date: "2026-12-13",
      payee: "Corner Market",
      splits: [
        { amount: "10", category: "Food" },
        { amount: "2.34", category: "Fun" },
      ],
      requestKey: "j-split-1",
    });
    expect(answer).toMatchObject({
      transaction: { category: null, notes: "#groceries" },
      parts: [
        { category: "Food", notes: null },
        { category: "Fun", notes: null },
      ],
      filledByRules: ["notes"],
      leftOutOfRules: ["category"],
    });
  });
});

it("learned no rule, and an update runs none", async () => {
  // Those of the seed: one or more a payee, the split's, two schedules'.
  expect(await inActual(async () => (await api.getRules()).length)).toBe(13);
  const [row] = await on("2026-12-04");
  const { transaction } = await j.call("update_transaction", {
    transactionId: row?.id,
    current: {
      account: "Checking",
      date: "2026-12-04",
      amountCents: -1234,
      payee: "Corner Market",
      category: null,
      notes: null,
    },
    changes: { payee: "Garage" },
  });
  expect(transaction).toEqual({ ...row, payee: "Garage" });
});

it("runs none when one may make a payee, and says so", async () => {
  await inActual(() =>
    api.createRule({
      stage: "pre",
      conditionsOp: "and",
      conditions: [{ field: "notes", op: "contains", value: "zzz" }],
      actions: [{ field: "payee_name", op: "set", value: "Made by a rule" }],
    } as never),
  );
  const answer = await add({
    date: "2026-12-14",
    payee: "Corner Market",
    requestKey: "j-payee-1",
  });
  expect(answer.transaction).toMatchObject(
    asked("Corner Market", "2026-12-14"),
  );
  expect(ofRules(answer)).toEqual({ rulesNotUsed: "may-make-payee" });
  const { payees } = await j.call<{ payees: unknown[] }>("list_payees", {
    search: "Made by",
  });
  expect(payees).toEqual([]);

  // Once the name is an existing payee's, they are run again.
  await inActual(() => api.createPayee({ name: "Made by a rule" }));
  const filled = await add({
    date: "2026-12-16",
    payee: "Corner Market",
    requestKey: "j-payee-2",
  });
  expect(ofRules(filled)).toEqual({ filledByRules: ["category", "notes"] });
});

it("logged the ids alone, and nothing of a rule", () => {
  const text = j.server.stderr();
  const writes = logLines(text).filter(
    ({ event, outcome }) => event === "write" && outcome === "ok",
  );
  expect(writes).toHaveLength(17);
  expect(writes.flatMap(({ rulesNotUsed: why }) => (why ? [why] : []))).toEqual(
    ["split", "delete", "transfer", "may-make-payee"],
  );
  const said = loggedText(text);
  for (const word of ["groceries", "Food", "Market", "formula", "1234"]) {
    expect(said).not.toContain(word);
  }
  expect(leakedSecrets(text, [userJ.apiKey])).toEqual([]);
  expect(j.server.stdoutProblems()).toEqual([]);
});
