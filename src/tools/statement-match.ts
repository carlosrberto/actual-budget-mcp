// How the lines of a bank statement meet an account's transactions
// (decision 0039): plain functions over plain data, without Actual.
//
// A line's candidates are the transactions with exactly its amount, dated at
// most `MATCH_DAYS` before or after it, both ends included: the window of
// Actual's own import (`matchTransactions`, loot-core's
// src/server/accounts/sync.ts, at the tag v26.12.0). Unlike the import, this
// never chooses among several: lines and transactions linked through shared
// candidates form a group, and a group is settled only as `pairsOf` says.

import { daysBetween } from "../actual/days.js";
import type { Transaction } from "../actual/index.js";

/** The days a line and its transaction may be apart, either way. */
export const MATCH_DAYS = 7;

/** A line of the statement: its day, and its amount in cents. */
export interface StatementLine {
  readonly date: string;
  readonly amount: number;
}

export interface Period {
  readonly start: string;
  readonly end: string;
}

/** Lines, by their place in the list, and the transactions they could be. */
export interface DoubtfulGroup {
  readonly lines: readonly number[];
  readonly candidates: readonly Transaction[];
  /** How many of the lines are missing whichever pairing is true. */
  readonly missingAtLeast: number;
  /** How many of the candidates are no line's whichever pairing is true. */
  readonly onlyInActualAtLeast: number;
}

export interface Comparison {
  readonly matched: readonly {
    readonly line: number;
    readonly transaction: Transaction;
  }[];
  readonly missing: readonly number[];
  readonly doubtful: readonly DoubtfulGroup[];
  /** In the period, with no line: in the order the rows were given. */
  readonly onlyInActual: readonly Transaction[];
  /** More lines would have a candidate with the opposite sign. */
  readonly signsLookReversed: boolean;
  /** Whether the account's starting balance is in the period. */
  readonly startingBalanceInPeriod: boolean;
}

/** Whether a transaction could be the one of a line with that day and amount. */
export function couldBe(
  line: StatementLine,
  row: Pick<Transaction, "date" | "amount">,
): boolean {
  return (
    row.amount === line.amount &&
    Math.abs(daysBetween(line.date, row.date)) <= MATCH_DAYS
  );
}

const inPeriod = ({ date }: { date: string }, { start, end }: Period) =>
  date >= start && date <= end;

/** No bank line stands for it: it is never matched nor listed. */
const isComparable = (row: Transaction) => !row.startingBalance;

interface Group {
  readonly lines: number[];
  readonly rows: number[];
}

/** Lines and rows linked through candidates, each group in the lines' order. */
function groupsOf(
  lines: readonly StatementLine[],
  rows: readonly Transaction[],
): Group[] {
  // Union-find over the lines (0 to n - 1) and the rows (n onwards).
  const parent = [...Array(lines.length + rows.length).keys()];
  const root = (at: number): number => {
    let found = at;
    while (parent[found] !== found) found = parent[found] ?? found;
    parent[at] = found;
    return found;
  };
  for (const [index, line] of lines.entries()) {
    for (const [place, row] of rows.entries()) {
      if (couldBe(line, row)) parent[root(lines.length + place)] = root(index);
    }
  }
  const groups = new Map<number, Group>();
  const groupOf = (at: number) => {
    const key = root(at);
    const group = groups.get(key) ?? { lines: [], rows: [] };
    groups.set(key, group);
    return group;
  };
  for (const index of lines.keys()) groupOf(index).lines.push(index);
  for (const place of rows.keys()) {
    groupOf(lines.length + place).rows.push(place);
  }
  return [...groups.values()];
}

/**
 * Which line is which transaction in a group of lines and their candidates,
 * or null when that is a guess: then the group is doubtful. The maintainer's
 * rule, taken literally: one line with one transaction is a match, and more
 * than one candidate is doubtful, even when the days pair them up. Choosing
 * otherwise is a change of this function alone.
 */
export function pairsOf(
  group: Pick<Group, "lines" | "rows">,
): readonly (readonly [line: number, row: number])[] | null {
  const [line, ...otherLines] = group.lines;
  const [row, ...otherRows] = group.rows;
  if (line === undefined || row === undefined) return null;
  return otherLines.length === 0 && otherRows.length === 0
    ? [[line, row]]
    : null;
}

/**
 * The most lines of a group that can each have a transaction of their own, at
 * once (a maximum matching, by augmenting paths). Every other line is surely
 * missing, and every other candidate surely no line's, whichever is true.
 */
export function mostPairs(
  group: Pick<Group, "lines" | "rows">,
  lines: readonly StatementLine[],
  rows: readonly Transaction[],
): number {
  const lineOf = new Map<number, number>();
  const pairUp = (line: number, tried: Set<number>): boolean => {
    for (const place of group.rows) {
      const row = rows[place];
      const asked = lines[line];
      if (tried.has(place) || row === undefined || asked === undefined)
        continue;
      if (!couldBe(asked, row)) continue;
      tried.add(place);
      const taken = lineOf.get(place);
      if (taken === undefined || pairUp(taken, tried)) {
        lineOf.set(place, line);
        return true;
      }
    }
    return false;
  };
  return group.lines.filter((line) => pairUp(line, new Set())).length;
}

/** How many lines have a candidate with the sign they were given, and the other. */
function signsOf(
  lines: readonly StatementLine[],
  rows: readonly Transaction[],
): { same: number; reversed: number } {
  const has = (line: StatementLine) => rows.some((row) => couldBe(line, row));
  return {
    same: lines.filter(has).length,
    reversed: lines.filter((line) => has({ ...line, amount: -line.amount }))
      .length,
  };
}

/**
 * Each line matched, missing or doubtful, and the period's transactions that
 * no line could be. `rows` are the account's transactions, a split as its
 * whole, read from `MATCH_DAYS` before the period to as many after it.
 */
export function compareLines(
  lines: readonly StatementLine[],
  allRows: readonly Transaction[],
  period: Period,
): Comparison {
  const rows = allRows.filter(isComparable);
  const matched: { line: number; transaction: Transaction }[] = [];
  const missing: number[] = [];
  const doubtful: DoubtfulGroup[] = [];
  const unmatched = new Set<number>();
  for (const group of groupsOf(lines, rows)) {
    if (group.lines.length === 0) {
      for (const place of group.rows) unmatched.add(place);
      continue;
    }
    if (group.rows.length === 0) {
      missing.push(...group.lines);
      continue;
    }
    const pairs = pairsOf(group);
    if (pairs !== null) {
      for (const [line, place] of pairs) {
        const transaction = rows[place];
        if (transaction !== undefined) matched.push({ line, transaction });
      }
      continue;
    }
    const paired = mostPairs(group, lines, rows);
    doubtful.push({
      lines: group.lines,
      candidates: group.rows.flatMap((place) => rows[place] ?? []),
      missingAtLeast: group.lines.length - paired,
      onlyInActualAtLeast: group.rows.length - paired,
    });
  }
  const { same, reversed } = signsOf(lines, rows);
  return {
    matched: matched.sort((one, other) => one.line - other.line),
    missing: missing.sort((one, other) => one - other),
    doubtful: doubtful.sort(
      (one, other) => (one.lines[0] ?? 0) - (other.lines[0] ?? 0),
    ),
    onlyInActual: rows.filter(
      (row, place) => unmatched.has(place) && inPeriod(row, period),
    ),
    signsLookReversed: reversed > same,
    startingBalanceInPeriod: allRows.some(
      (row) => row.startingBalance && inPeriod(row, period),
    ),
  };
}

/** An item to add, and why it may be there already. */
export type LikelyThere =
  | { readonly item: number; readonly transactionId: string }
  | { readonly item: number; readonly earlierItem: number };

/**
 * The items that may be in the account already: one of `rows` could be it, by
 * the comparison's rule, or an earlier item has its day and amount. An item
 * with `allowDuplicate` is the person's word that it is another one. A
 * starting balance counts as in the comparison: it is no line's.
 */
export function likelyThere(
  items: readonly (StatementLine & { readonly allowDuplicate: boolean })[],
  rows: readonly Transaction[],
): readonly LikelyThere[] {
  const comparable = rows.filter(isComparable);
  return items.flatMap((item, index): LikelyThere[] => {
    if (item.allowDuplicate) return [];
    const there = comparable.find((row) => couldBe(item, row));
    if (there !== undefined) {
      return [{ item: index, transactionId: there.id }];
    }
    const earlier = items
      .slice(0, index)
      .findIndex(
        ({ date, amount }) => date === item.date && amount === item.amount,
      );
    return earlier === -1 ? [] : [{ item: index, earlierItem: earlier }];
  });
}
