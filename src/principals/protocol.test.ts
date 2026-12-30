// The IPC messages: an error crosses as its parts and comes back the
// same, anything else as a generic failure; a malformed message is
// dropped on either side.

import { describe, expect, it } from "vitest";
import { ActualError } from "../actual/errors.js";
import {
  fromWire,
  type Method,
  parseFromWorker,
  parseToWorker,
  toWire,
} from "./protocol.js";

const SPEC = {
  serverUrl: "https://actual.example.test",
  syncId: "sync-user",
  apiKey: { file: "/secrets/user" },
  tempRoot: "/tmp",
};

describe("errors on the wire", () => {
  it("keep an adapter error's code, Actual's code and its reason", () => {
    const error = new ActualError("rate-limited", {
      actualCode: "too-many-requests",
      reason: "It asks to wait 30 seconds.",
    });
    const back = fromWire(toWire(error));
    expect(back).toBeInstanceOf(ActualError);
    expect(back.code).toBe("rate-limited");
    expect(back.actualCode).toBe("too-many-requests");
    expect(back.message).toBe(error.message);
  });

  it("carry nothing of an error that isn't the adapter's", () => {
    const wire = toWire(new Error("https://secret.example.test/x"));
    expect(wire).toEqual({ code: "actual-error" });
  });

  it("come back as a generic failure when the code is unknown", () => {
    expect(fromWire({ code: "rm -rf" }).code).toBe("actual-error");
  });

  it("drop a reason that is too long, and an Actual code that isn't a slug", () => {
    const back = fromWire({
      code: "auth-failed",
      actualCode: "Not A Code",
      reason: "x".repeat(301),
    });
    expect(back.message).toBe(new ActualError("auth-failed").message);
    expect(back.actualCode).toBeUndefined();
  });

  it("take a longer reason only as the answer to a change that says it needs one", () => {
    const reasonOf = (length: number, method?: Method) =>
      fromWire({ code: "not-found", reason: "x".repeat(length) }, method).reason
        ?.length;
    expect(reasonOf(1500, "setCleared")).toBe(1500);
    expect(reasonOf(1501, "setCleared")).toBeUndefined();
    expect(reasonOf(1500, "setBudgeted")).toBe(1500);
    expect(reasonOf(2500, "rehearseAutomations")).toBe(2500);
    expect(reasonOf(2501, "rehearseAutomations")).toBeUndefined();
    for (const method of [
      undefined,
      "open",
      "accounts",
      "setCategory",
    ] as const) {
      expect(reasonOf(300, method)).toBe(300);
      expect(reasonOf(301, method)).toBeUndefined();
    }
  });
});

describe("parseToWorker", () => {
  it("takes an init with file refs, or value refs", () => {
    expect(parseToWorker({ type: "init", spec: SPEC })).toEqual({
      type: "init",
      spec: SPEC,
    });
    const valued = {
      ...SPEC,
      apiKey: { value: "k" },
      encryptionPassword: { value: "p" },
    };
    expect(parseToWorker({ type: "init", spec: valued })).toEqual({
      type: "init",
      spec: valued,
    });
  });

  it.each([
    ["no spec", { type: "init" }],
    [
      "a ref with both",
      { type: "init", spec: { ...SPEC, apiKey: { file: "a", value: "b" } } },
    ],
    ["no temp root", { type: "init", spec: { ...SPEC, tempRoot: undefined } }],
    ["an unknown method", { type: "call", id: 1, method: "write" }],
    [
      "a read without its argument",
      { type: "call", id: 1, method: "budgetMonth" },
    ],
    [
      "an argument of another type",
      { type: "call", id: 1, method: "schedules", arg: 20261231 },
    ],
    [
      "an argument to a read that takes none",
      { type: "call", id: 1, method: "accounts", arg: "a" },
    ],
    ["no id", { type: "call", method: "open" }],
    [
      "transactions without a range",
      { type: "call", id: 1, method: "transactions" },
    ],
    ["a string", "open"],
  ])("drops %s", (_, message) => {
    expect(parseToWorker(message)).toBeNull();
  });

  it("takes a range of whole splits, and only as true", () => {
    const call = (arg: object) =>
      parseToWorker({ type: "call", id: 3, method: "transactions", arg });
    expect(call({ whole: true })).toMatchObject({ arg: { whole: true } });
    expect(call({ whole: "true" })).toBeNull();
  });

  it("takes a transactions call with its range", () => {
    expect(
      parseToWorker({
        type: "call",
        id: 3,
        method: "transactions",
        arg: {
          start: "2026-01-01",
          end: "2026-01-31",
          accountId: "a",
          categoryId: "c",
        },
      }),
    ).toEqual({
      type: "call",
      id: 3,
      method: "transactions",
      arg: {
        start: "2026-01-01",
        end: "2026-01-31",
        accountId: "a",
        categoryId: "c",
      },
    });
  });
});

describe("parseToWorker, for automations", () => {
  const FIXED = {
    kind: "fixed-amount",
    amount: 40000,
    every: 1,
    unit: "month",
    starting: "2026-12-01",
  };
  const BY = {
    kind: "save-by-date",
    amount: 5,
    month: "2027-12",
    everyMonths: null,
  };
  const COVER = { kind: "cover-schedule", scheduleId: "s", whenDue: true };
  const REFILL = {
    kind: "refill-up-to",
    amount: 5,
    weeksFrom: "2027-01-02",
    keepExcess: true,
  };
  const call = (method: string, arg: unknown) => ({
    type: "call",
    id: 1,
    method,
    arg,
  });
  const asked = { categoryId: "c", current: ["a"], month: "2026-12" };

  it.each([
    ["automations", { month: "2026-12" }],
    ...[FIXED, BY, COVER, REFILL, { ...REFILL, weeksFrom: null }].flatMap(
      (terms) => [
        [
          "automations",
          { month: "2026-12", proposed: { categoryId: "c", terms } },
        ] as const,
        ["createAutomation", { ...asked, terms }] as const,
      ],
    ),
    ["rehearseAutomations", { month: "2026-12", categoryIds: ["c"] }],
    ["deleteAutomation", { ...asked, automationId: "a" }],
  ] as const)("takes %s %j, and nothing it doesn't know", (method, arg) => {
    const taken = parseToWorker(call(method, { ...arg, more: 1 }));
    expect(taken).toEqual(call(method, arg));
  });

  it.each([
    ["automations", {}],
    ["automations", { month: "2026-12", proposed: { terms: FIXED } }],
    ["rehearseAutomations", { month: "2026-12", categoryIds: [1] }],
    ["createAutomation", { ...asked, terms: { ...FIXED, unit: "decade" } }],
    ["createAutomation", { ...asked, terms: { ...BY, everyMonths: "1" } }],
    ["createAutomation", { ...asked, terms: { ...COVER, whenDue: 1 } }],
    ["createAutomation", { ...asked, terms: { ...REFILL, weeksFrom: 5 } }],
    ["createAutomation", { ...asked, terms: { ...REFILL, keepExcess: 1 } }],
    ["createAutomation", { ...asked, terms: { kind: "remainder" } }],
    ["createAutomation", { ...asked, current: "a", terms: FIXED }],
    ["deleteAutomation", asked],
  ])("drops %s %j", (method, arg) => {
    expect(parseToWorker(call(method, arg))).toBeNull();
  });
});

describe("parseToWorker, for a change", () => {
  const NEW = {
    id: "t",
    accountId: "a",
    date: "2026-12-01",
    amount: -1250,
    payee: null,
    categoryId: null,
    notes: null,
    cleared: false,
  };
  const call = (method: string, arg: unknown) => ({
    type: "call",
    id: 1,
    method,
    arg,
  });

  it("takes a spec that says it may write, and only as true", () => {
    const spec = { ...SPEC, writes: true };
    expect(parseToWorker({ type: "init", spec })).toEqual({
      type: "init",
      spec,
    });
    for (const writes of [false, "true", 1, null]) {
      expect(
        parseToWorker({ type: "init", spec: { ...SPEC, writes } }),
      ).toBeNull();
    }
  });

  it.each([null, { id: "p" }, { newName: "Corner Market" }])(
    "takes a new transaction with the payee %j, and no field it doesn't know",
    (payee) => {
      const arg = { ...NEW, payee };
      expect(
        parseToWorker(call("createTransaction", { ...arg, reconciled: true })),
      ).toEqual(call("createTransaction", arg));
    },
  );

  const PART = { id: "p", amount: -5, categoryId: "c", notes: null };

  it("takes a split with all of its parts, and drops one with a part it can't read", () => {
    const arg = { ...NEW, parts: [PART, { ...PART, notes: "x" }] };
    expect(parseToWorker(call("createTransaction", arg))).toEqual(
      call("createTransaction", arg),
    );
    for (const bad of [
      { ...PART, amount: "5" },
      { ...PART, categoryId: null },
      { ...PART, id: undefined },
      { ...PART, notes: undefined },
      null,
    ]) {
      const parts = [PART, bad];
      expect(
        parseToWorker(call("createTransaction", { ...NEW, parts })),
      ).toBeNull();
    }
    expect(
      parseToWorker(call("createTransaction", { ...NEW, parts: "two" })),
    ).toBeNull();
  });

  it("takes a transfer, and drops one with any field missing", () => {
    const arg = {
      fromId: "f",
      toId: "t",
      fromAccountId: "a",
      toAccountId: "b",
      date: "2026-12-01",
      amount: 5,
      categoryId: null,
      notes: null,
      cleared: false,
    };
    expect(parseToWorker(call("createTransfer", arg))).toEqual(
      call("createTransfer", arg),
    );
    for (const field of Object.keys(arg)) {
      expect(
        parseToWorker(call("createTransfer", { ...arg, [field]: undefined })),
      ).toBeNull();
    }
  });

  it("takes a category change", () => {
    const arg = { transactionId: "t", from: null, to: "c" };
    expect(parseToWorker(call("setCategory", arg))).toEqual(
      call("setCategory", arg),
    );
  });

  it("takes several to mark, and nothing it doesn't know of them", () => {
    const target = { transactionId: "t", date: "2026-12-01", amount: -5 };
    const arg = { transactions: [target, target], cleared: false };
    const more = { ...target, reconciled: true };
    expect(
      parseToWorker(
        call("setCleared", { ...arg, transactions: [target, more] }),
      ),
    ).toEqual(call("setCleared", arg));
    for (const field of Object.keys(target)) {
      const transactions = [target, { ...target, [field]: undefined }];
      expect(
        parseToWorker(call("setCleared", { ...arg, transactions })),
      ).toBeNull();
    }
  });

  it("takes an account to reconcile, and drops one with any field missing", () => {
    const arg = { accountId: "a", bankBalance: -5, toLockCount: 2 };
    expect(
      parseToWorker(call("reconcileAccount", { ...arg, force: true })),
    ).toEqual(call("reconcileAccount", arg));
    for (const field of Object.keys(arg)) {
      const partial = { ...arg, [field]: undefined };
      expect(parseToWorker(call("reconcileAccount", partial))).toBeNull();
    }
  });

  const CURRENT = {
    accountId: "a",
    date: "2026-12-01",
    amount: -1250,
    payeeId: null,
    categoryId: "c",
    notes: null,
  };
  const REMOVAL = { transactionId: "t", current: CURRENT };

  it.each([
    {},
    { notes: null, payee: null },
    {
      accountId: "b",
      date: "2026-12-02",
      amount: 5,
      payee: { newName: "Book Shop" },
      notes: "x",
    },
  ])("takes an update to %j, and no field it doesn't know", (to) => {
    const arg = { ...REMOVAL, to };
    expect(
      parseToWorker(
        call("updateTransaction", { ...arg, to: { ...to, reconciled: true } }),
      ),
    ).toEqual(call("updateTransaction", arg));
  });

  it("takes a delete", () => {
    expect(parseToWorker(call("deleteTransaction", REMOVAL))).toEqual(
      call("deleteTransaction", REMOVAL),
    );
  });

  it.each(Object.keys(CURRENT))(
    "drops an update or a delete that doesn't say its current %s",
    (field) => {
      const current = { ...CURRENT, [field]: undefined };
      for (const method of ["updateTransaction", "deleteTransaction"]) {
        const arg = { ...REMOVAL, current, to: {} };
        expect(parseToWorker(call(method, arg))).toBeNull();
      }
    },
  );

  it.each([
    ["nothing", "createTransaction", undefined],
    ["nothing to change to", "updateTransaction", REMOVAL],
    [
      "an amount as text to change to",
      "updateTransaction",
      { ...REMOVAL, to: { amount: "5" } },
    ],
    [
      "a payee of no kind to change to",
      "updateTransaction",
      { ...REMOVAL, to: { payee: {} } },
    ],
    [
      "notes of another type to change to",
      "updateTransaction",
      { ...REMOVAL, to: { notes: 5 } },
    ],
    [
      "an account of another type to change to",
      "updateTransaction",
      { ...REMOVAL, to: { accountId: null } },
    ],
    [
      "a day of another type to change to",
      "updateTransaction",
      { ...REMOVAL, to: { date: 20261201 } },
    ],
    ["no id", "deleteTransaction", { current: CURRENT }],
    ["an amount as text", "createTransaction", { ...NEW, amount: "12" }],
    [
      "no category said",
      "createTransaction",
      { ...NEW, categoryId: undefined },
    ],
    ["a payee of no kind", "createTransaction", { ...NEW, payee: {} }],
    ["cleared as text", "createTransaction", { ...NEW, cleared: "false" }],
    ["no transaction", "setCategory", { from: null, to: null }],
    ["no `from`", "setCategory", { transactionId: "t", to: "c" }],
    ["no list to mark", "setCleared", { cleared: true }],
    [
      "one to mark that is no object",
      "setCleared",
      { cleared: true, transactions: ["t"] },
    ],
    ["no state to mark them with", "setCleared", { transactions: [] }],
    ["no `to`", "setCategory", { transactionId: "t", from: "c" }],
  ])("drops one with %s", (_, method, arg) => {
    expect(parseToWorker(call(method, arg))).toBeNull();
  });
});

describe("parseFromWorker", () => {
  it("takes each kind of answer", () => {
    expect(parseFromWorker({ type: "ready" })).toEqual({ type: "ready" });
    expect(parseFromWorker({ type: "result", id: 1, value: [1] })).toEqual({
      type: "result",
      id: 1,
      value: [1],
    });
    expect(
      parseFromWorker({ type: "error", id: 2, error: { code: "closed" } }),
    ).toEqual({ type: "error", id: 2, error: { code: "closed" } });
    expect(
      parseFromWorker({ type: "init-failed", error: { code: "auth-failed" } }),
    ).toEqual({ type: "init-failed", error: { code: "auth-failed" } });
  });

  it.each([
    ["no type", { id: 1 }],
    ["an error without a code", { type: "error", id: 1, error: {} }],
    ["a result without an id", { type: "result", value: 1 }],
    ["null", null],
  ])("drops %s", (_, message) => {
    expect(parseFromWorker(message)).toBeNull();
  });
});
