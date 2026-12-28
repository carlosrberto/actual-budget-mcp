// The bank's balance as the two reconciling tools take it, and what each
// answers over a fake budget. What is refused is the adapter's
// (src/actual/reconcile-rules.test.ts).

import { expect, it } from "vitest";
import * as z from "zod";
import { ActualError } from "../actual/errors.js";
import { budgetFormatFromPrefs } from "../actual/format.js";
import { ACCOUNTS, USD } from "../testing/budget.js";
import { setup } from "../testing/change-tool.js";
import { fakeReader } from "../testing/fake-reader.js";
import { bankBalanceInput } from "./account-standing.js";
import { getAccountReconciliation } from "./get-account-reconciliation.js";
import { signedCents } from "./money.js";
import { reconcileAccount } from "./reconcile-account.js";

it.each([
  ["1250.00", 125000],
  ["-87.5", -8750],
  ["-0.05", -5],
  ["1000", 100000],
  ["0", 0],
  ["-0", 0],
])("reads the balance %s", (text, cents) => {
  expect(bankBalanceInput.safeParse(text).success).toBe(true);
  expect(signedCents(text, USD)).toBe(cents);
});

it("takes no decimals of a currency that has none, in either tool", async () => {
  const JPY = budgetFormatFromPrefs({ defaultCurrencyCode: "JPY" });
  expect(signedCents("-9285", JPY)).toBe(-928500);
  expect(signedCents("9285.00", JPY)).toBe(928500);
  expect(() => signedCents("9285.50", JPY)).toThrow(/no decimals/);
  const yen = { ...ASKED, bankBalance: "9285.50" };
  const { refused, reconciled } = setup(reconcileAccount, {
    format: async () => JPY,
  });
  expect((await refused(yen)).message).toContain("no decimals");
  expect(reconciled).toEqual([]);
  await expect(
    read({ account: "card", bankBalance: "9285.50" }, JPY),
  ).rejects.toThrow(/no decimals/);
});

it("says to take the balance from the person, never from the tools", () => {
  expect(bankBalanceInput.description).toMatch(/Never copied from/);
  // As a client gets it.
  expect(z.toJSONSchema(getAccountReconciliation.input)).toMatchObject({
    properties: {
      bankBalance: { description: expect.stringMatching(/Never copied from/) },
    },
  });
});

it.each(["", "-", "1,250.00", "$5", "+5", "5-", "(5)", "1.234", "1e3", 5])(
  "takes no balance written %j",
  (text) => {
    expect(bankBalanceInput.safeParse(text).success).toBe(false);
  },
);

const STANDING = {
  clearedBalance: -25000,
  unclearedBalance: -300,
  toLockCount: 2,
  lastReconciled: null,
};

async function read(args: Record<string, unknown>, format = USD) {
  const asked: string[] = [];
  const reader = fakeReader({
    accounts: async () => ACCOUNTS,
    format: async () => format,
    accountReconciliation: async (id) => {
      asked.push(id);
      return STANDING;
    },
  });
  const answer = await getAccountReconciliation.run(
    getAccountReconciliation.input.parse(args),
    { budget: { read: (use) => use(reader) }, today: () => "2026-12-22" },
  );
  return { asked, answer: getAccountReconciliation.output.parse(answer) };
}

it("says where an account stands, and the difference only with a balance", async () => {
  const { asked, answer } = await read({ account: "Account card" });
  expect(asked).toEqual(["card"]);
  expect(answer).toEqual({
    currency: { code: "USD", symbol: "$", decimalPlaces: 2 },
    account: { id: "card", name: "Account card" },
    clearedBalance: { cents: -25000, formatted: "-$250.00" },
    unclearedBalance: { cents: -300, formatted: "-$3.00" },
    toLockCount: 2,
    lastReconciled: null,
    closed: false,
  });
  const compared = await read({ account: "card", bankBalance: "-240" });
  expect(compared.answer).toMatchObject({ difference: { cents: 1000 } });
  const closed = await read({ account: "old", bankBalance: "-250.00" });
  expect(closed.answer).toMatchObject({
    closed: true,
    difference: { cents: 0 },
  });
});

const ASKED = { account: "account card", bankBalance: "-250", toLockCount: 2 };

it("asks for the account by its id, and answers where it stands now", async () => {
  const { call, reconciled, logged } = setup(reconcileAccount);
  expect(await call(ASKED)).toEqual({
    currency: { code: "USD", symbol: "$", decimalPlaces: 2 },
    changed: true,
    lockedCount: 2,
    matchesBank: true,
    previousLastReconciled: null,
    account: { id: "card", name: "Account card" },
    clearedBalance: { cents: -25000, formatted: "-$250.00" },
    unclearedBalance: { cents: 0, formatted: "$0.00" },
    toLockCount: 0,
    lastReconciled: "2026-12-22T10:00:00.000Z",
  });
  expect(reconciled).toEqual([
    { accountId: "card", bankBalance: -25000, toLockCount: 2 },
  ]);
  // The account alone, and no amount or number.
  expect(logged).toMatchObject([
    {
      event: "write",
      tool: "reconcile_account",
      outcome: "ok",
      ids: [expect.any(String)],
    },
  ]);
  expect(Object.keys(logged[0] ?? {}).sort()).toEqual([
    "event",
    "ids",
    "level",
    "outcome",
    "tool",
  ]);
});

it("says when the account no longer matches its bank after the change", async () => {
  const { call } = setup(reconcileAccount, {
    reconcileAccount: async () => ({
      changed: true,
      lockedCount: 2,
      previousLastReconciled: null,
      now: { ...STANDING, clearedBalance: -22500 },
    }),
  });
  expect(await call(ASKED)).toMatchObject({
    changed: true,
    matchesBank: false,
    clearedBalance: { cents: -22500 },
  });
});

it("logs nothing for a repeat, and a warning for one not confirmed", async () => {
  const repeat = setup(reconcileAccount, {
    reconcileAccount: async () => ({
      changed: false,
      lockedCount: 0,
      previousLastReconciled: null,
      now: STANDING,
    }),
  });
  expect(await repeat.call(ASKED)).toMatchObject({ changed: false });
  expect(repeat.logged).toEqual([]);
  const lost = setup(reconcileAccount, {
    reconcileAccount: () =>
      Promise.reject(new ActualError("write-unconfirmed")),
  });
  await lost.refused(ASKED);
  expect(lost.logged).toMatchObject([
    { level: "warn", code: "write-unconfirmed", ids: ["not-a-uuid"] },
  ]);
});

it("needs all three, and refuses a name that is no account's", async () => {
  const { accepts, refused, reconciled } = setup(reconcileAccount);
  for (const field of Object.keys(ASKED)) {
    expect(accepts({ ...ASKED, [field]: undefined })).toBe(false);
  }
  for (const toLockCount of [-1, 1.5, "2"]) {
    expect(accepts({ ...ASKED, toLockCount })).toBe(false);
  }
  expect((await refused({ ...ASKED, account: "nobody" })).code).toBe(
    "not-found",
  );
  expect(reconciled).toEqual([]);
});
