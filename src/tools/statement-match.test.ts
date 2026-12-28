// How a statement's lines meet an account's transactions: every case of
// decision 0039's tables, and over random small lists, that every line is in
// exactly one place and no transaction in two.

import { describe, expect, it } from "vitest";
import type { Transaction } from "../actual/index.js";
import { row } from "../testing/rows.js";
import {
  compareLines,
  likelyThere,
  MATCH_DAYS,
  pairsOf,
} from "./statement-match.js";

const PERIOD = { start: "2026-11-01", end: "2026-11-30" };
const line = (date: string, amount = -1250) => ({ date, amount });
const tx = (id: string, date: string, amount = -1250, more = {}) =>
  row({ id, date, amount, ...more });
const ids = (rows: readonly Transaction[]) => rows.map(({ id }) => id);

describe("a line", () => {
  it("is missing with no transaction of its amount near it", () => {
    const compared = compareLines(
      [line("2026-11-10")],
      [tx("a", "2026-11-10", -1251), tx("b", "2026-11-10", 1250)],
      PERIOD,
    );
    expect(compared.missing).toEqual([0]);
    expect(ids(compared.onlyInActual)).toEqual(["a", "b"]);
  });

  it("is matched with one, and only one, that can be it", () => {
    const compared = compareLines(
      [line("2026-11-10")],
      [tx("a", "2026-11-15")],
      PERIOD,
    );
    expect(compared.matched).toEqual([
      { line: 0, transaction: expect.objectContaining({ id: "a" }) },
    ]);
    expect(compared.onlyInActual).toEqual([]);
  });

  it.each([
    [MATCH_DAYS, true],
    [-MATCH_DAYS, true],
    [MATCH_DAYS + 1, false],
    [-(MATCH_DAYS + 1), false],
  ])("is matched %i days apart: %s", (days, matches) => {
    const date = new Date(Date.UTC(2026, 10, 15 + days))
      .toISOString()
      .slice(0, 10);
    const compared = compareLines(
      [line("2026-11-15")],
      [tx("a", date)],
      PERIOD,
    );
    expect(compared.matched.length).toBe(matches ? 1 : 0);
    expect(compared.missing.length).toBe(matches ? 0 : 1);
  });
});

describe("a doubtful group", () => {
  it("has three equal fares and their three transactions, though the days pair up", () => {
    const days = ["2026-11-03", "2026-11-08", "2026-11-13"];
    const compared = compareLines(
      days.map((day) => line(day, -290)),
      days.map((day, index) => tx(`t${index}`, day, -290)),
      PERIOD,
    );
    expect(compared.matched).toEqual([]);
    expect(compared.doubtful).toEqual([
      {
        lines: [0, 1, 2],
        candidates: days.map((date) => expect.objectContaining({ date })),
        missingAtLeast: 0,
      },
    ]);
  });

  it("says how many are missing whichever they are", () => {
    const compared = compareLines(
      [line("2026-11-10"), line("2026-11-10")],
      [tx("a", "2026-11-10")],
      PERIOD,
    );
    expect(compared.doubtful).toEqual([
      expect.objectContaining({ lines: [0, 1], missingAtLeast: 1 }),
    ]);
  });

  it("holds two equal ones of one day together", () => {
    const compared = compareLines(
      [line("2026-11-10"), line("2026-11-10")],
      [tx("a", "2026-11-10"), tx("b", "2026-11-10")],
      PERIOD,
    );
    expect(compared.doubtful).toEqual([
      expect.objectContaining({ lines: [0, 1], missingAtLeast: 0 }),
    ]);
  });

  it("is a chain whole: line, transaction, line, transaction", () => {
    const compared = compareLines(
      [line("2026-11-01"), line("2026-11-14")],
      [tx("a", "2026-11-07"), tx("b", "2026-11-20")],
      PERIOD,
    );
    expect(compared.doubtful).toHaveLength(1);
    expect(ids(compared.doubtful[0]?.candidates ?? [])).toEqual(["a", "b"]);
  });

  it("is a decision of `pairsOf` alone", () => {
    expect(pairsOf({ lines: [3], rows: [5] })).toEqual([[3, 5]]);
    expect(pairsOf({ lines: [3, 4], rows: [5, 6] })).toBeNull();
    expect(pairsOf({ lines: [3], rows: [5, 6] })).toBeNull();
    expect(pairsOf({ lines: [3], rows: [] })).toBeNull();
  });
});

describe("the account's transactions", () => {
  it("are listed with no line only within the period", () => {
    const compared = compareLines(
      [line("2026-11-02")],
      [tx("before", "2026-10-30", -5), tx("in", "2026-11-05", -5)],
      PERIOD,
    );
    expect(ids(compared.onlyInActual)).toEqual(["in"]);
  });

  it("match a line outside the period too", () => {
    const compared = compareLines(
      [line("2026-11-02")],
      [tx("a", "2026-10-28")],
      PERIOD,
    );
    expect(ids(compared.matched.map(({ transaction }) => transaction))).toEqual(
      ["a"],
    );
  });

  it("match when reconciled, a transfer or a split's whole", () => {
    const compared = compareLines(
      [line("2026-11-02"), line("2026-11-12", -500), line("2026-11-20", 900)],
      [
        tx("locked", "2026-11-02", -1250, { reconciled: true }),
        tx("moved", "2026-11-12", -500, { transferAccountId: "savings" }),
        tx("whole", "2026-11-20", 900, { isSplit: true }),
      ],
      PERIOD,
    );
    expect(compared.matched.map(({ transaction }) => transaction.id)).toEqual([
      "locked",
      "moved",
      "whole",
    ]);
  });

  it("leave the starting balance out, and say it is in the period", () => {
    const start = tx("start", "2026-11-01", -1250, { startingBalance: true });
    const compared = compareLines([line("2026-11-01")], [start], PERIOD);
    expect(compared.missing).toEqual([0]);
    expect(compared.onlyInActual).toEqual([]);
    expect(compared.startingBalanceInPeriod).toBe(true);
  });
});

describe("the signs", () => {
  it("look reversed when more lines match the other way", () => {
    const rows = [tx("a", "2026-11-02", 1250), tx("b", "2026-11-03", 300)];
    const lines = [line("2026-11-02", -1250), line("2026-11-03", -300)];
    expect(compareLines(lines, rows, PERIOD).signsLookReversed).toBe(true);
    const flipped = lines.map((one) => ({ ...one, amount: -one.amount }));
    expect(compareLines(flipped, rows, PERIOD).signsLookReversed).toBe(false);
  });

  it("don't when as many match either way", () => {
    const rows = [tx("a", "2026-11-02", 1250), tx("b", "2026-11-03", -300)];
    const lines = [line("2026-11-02", -1250), line("2026-11-03", -300)];
    expect(compareLines(lines, rows, PERIOD).signsLookReversed).toBe(false);
  });
});

/** Small numbers, the same on every run. */
function random(seed: number): (below: number) => number {
  let state = seed;
  return (below) => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state % below;
  };
}

it("puts every line in one place, and no transaction in two, over random lists", () => {
  const next = random(36);
  const day = () => `2026-11-${String(1 + next(30)).padStart(2, "0")}`;
  const amount = () => -100 * (1 + next(3));
  for (let round = 0; round < 500; round += 1) {
    const lines = Array.from({ length: next(8) }, () => line(day(), amount()));
    const rows = Array.from({ length: next(8) }, (_, index) =>
      tx(`r${index}`, day(), amount()),
    );
    const compared = compareLines(lines, rows, PERIOD);
    const placed = [
      ...compared.matched.map(({ line: at }) => at),
      ...compared.missing,
      ...compared.doubtful.flatMap(({ lines: at }) => at),
    ].sort((one, other) => one - other);
    expect(placed).toEqual([...lines.keys()]);
    const seen = [
      ...compared.matched.map(({ transaction }) => transaction.id),
      ...compared.doubtful.flatMap(({ candidates }) => ids(candidates)),
      ...ids(compared.onlyInActual),
    ];
    expect(new Set(seen).size).toBe(seen.length);
    // What is matched or doubtful could truly be its line's.
    for (const { line: at, transaction } of compared.matched) {
      expect(transaction.amount).toBe(lines[at]?.amount);
    }
  }
});

describe("what may be there already", () => {
  const item = (date: string, amount = -1250, allowDuplicate = false) => ({
    date,
    amount,
    allowDuplicate,
  });

  it("is an item the account has a transaction for, within the days", () => {
    expect(
      likelyThere(
        [item("2026-11-10"), item("2026-11-30")],
        [tx("a", "2026-11-17", -1250, { reconciled: true })],
      ),
    ).toEqual([{ item: 0, transactionId: "a" }]);
  });

  it("is an item given twice in one list", () => {
    expect(likelyThere([item("2026-11-10"), item("2026-11-10")], [])).toEqual([
      { item: 1, earlierItem: 0 },
    ]);
  });

  it("isn't one the person says is another, which covers that one alone", () => {
    const rows = [tx("a", "2026-11-10")];
    expect(
      likelyThere(
        [item("2026-11-10", -1250, true), item("2026-11-11", -1250)],
        rows,
      ),
    ).toEqual([{ item: 1, transactionId: "a" }]);
  });

  it("isn't for a starting balance", () => {
    const start = tx("s", "2026-11-10", -1250, { startingBalance: true });
    expect(likelyThere([item("2026-11-10")], [start])).toEqual([]);
  });
});
