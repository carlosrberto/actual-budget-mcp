// Asking Actual's library, and checking what it answers: whatever it
// throws becomes a fixed-message error, and an answer of another shape
// than expected is a failure, never passed on. For the adapter's own
// modules only.

import * as api from "@actual-app/api";
import { ActualError, toOpenError } from "./errors.js";
import { checkNames, safeFilter } from "./query-filter.js";

/** The library once started, for the messages it takes. */
export type Library = Awaited<ReturnType<typeof api.init>>;

export type Row = Record<string, unknown>;

/** Runs a read; anything Actual throws becomes a fixed-message error. */
export async function read<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (thrown) {
    throw toOpenError(thrown);
  }
}

/**
 * Runs a query, whatever the texts in its filters are; anywhere else in it only
 * names of Actual's are taken. The only way to run one: any other module that
 * calls `aqlQuery` fails library-calls.test.ts.
 */
export function runQuery(query: ReturnType<typeof api.q>): Promise<unknown> {
  const { filterExpressions, ...rest } = query.serialize();
  checkNames([
    rest.selectExpressions,
    rest.groupExpressions,
    rest.orderExpressions,
  ]);
  // By the first field of each: with none said, the API's `unfilter` takes
  // nothing out, and the filters as they were would stay beside these.
  const bare = query.unfilter(
    filterExpressions.map((filter) => Object.keys(filter)[0] ?? ""),
  );
  return api.aqlQuery(
    filterExpressions.reduce<typeof query>(
      (safe, filter) => safe.filter(safeFilter(filter) as typeof filter),
      bare,
    ),
  );
}

function dataOf(result: unknown): unknown {
  if (typeof result !== "object" || result === null || !("data" in result)) {
    throw new ActualError("actual-error", {
      reason: "A query returned no data.",
    });
  }
  return result.data;
}

/** A sum's integer cents. */
export function integerData(result: unknown): number {
  const data = dataOf(result);
  // An account with no transactions sums to null.
  if (data === null) return 0;
  return integerOf(data, "A sum was not an integer.");
}

export function rowsData(result: unknown): Row[] {
  const data = dataOf(result);
  if (!Array.isArray(data)) {
    throw new ActualError("actual-error", {
      reason: "A query returned no rows.",
    });
  }
  return data as Row[];
}

/** An integer, or a failure saying `reason`, a fixed text. */
export function integerOf(value: unknown, reason: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    throw new ActualError("actual-error", { reason });
  }
  // Not -0, which Actual works out for a refill with nothing to take out, and
  // which would be written "-$0.00".
  return value === 0 ? 0 : value;
}

export function idOrNull(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

/** The budget's synced prefs, ids to strings. */
export async function readPrefs(): Promise<Readonly<Row>> {
  const prefs: unknown = await read(() => api.getPreferences());
  if (typeof prefs !== "object" || prefs === null) {
    throw new ActualError("actual-error", {
      reason: "The budget's preferences did not read.",
    });
  }
  return prefs as Row;
}
