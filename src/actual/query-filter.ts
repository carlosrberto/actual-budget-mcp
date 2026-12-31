// A query's filter, with every text in it safe for Actual to put in its SQL.
//
// Read in @actual-app/api 26.12.0 (loot-core's src/server/aql/compiler.ts, in
// dist/index.js: `compileExpr`, `compileLiteral`, `val`, `compileOp`):
// - a text compared with an id goes in the SQL as it is, quotes and all. Any
//   other is escaped;
// - a text that starts with `$` is a field's name, one that starts with `:` a
//   parameter, and `\$` in it becomes `$`;
// - what is in the list of `$oneof` is none of that: each goes in the SQL
//   between quotes, as it is. An empty list fits nothing;
// - a field's name, wherever it is, goes in the SQL too.
//
// So a text that isn't plain is asked for as a list of one, its quotes doubled.
// An id can be any text: Actual makes a UUID, but takes the one an importer
// gives (`api/transactions-add`). If a version of Actual escapes such a list
// too, a text with a quote is found nowhere, and nothing else changes.

import { ActualError } from "./errors.js";
import { isPlain } from "./ids.js";

type Filter = Readonly<Record<string, unknown>>;

/** A field, of the table or of one joined, a function's name, or all fields. */
const NAME = /^(\$?[\w.]+|\*)$/;

/** What ends the SQL where it is; no text of Actual's has it. */
const END = "\0";

const unsafe = () =>
  new ActualError("actual-error", {
    reason: "A query is written in a way that isn't safe.",
  });

const listOf = (texts: readonly unknown[]) =>
  texts
    .filter((text) => !String(text).includes(END))
    .map((text) => String(text).replaceAll("'", "''"));

const isFilter = (value: unknown): value is Filter =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isSafe = (value: unknown) =>
  typeof value === "string"
    ? value === "" || isPlain(value)
    : typeof value !== "object" || value === null;

/** One operator of a condition, as `$eq` and its text. */
function safeOperator(op: string, value: unknown): [string, unknown] {
  if (op === "$transform") {
    checkNames(value);
    return [op, value];
  }
  if (op === "$oneof") {
    if (!Array.isArray(value) || value.some(isFilter)) throw unsafe();
    return [op, listOf(value)];
  }
  if (isSafe(value)) return [op, value];
  if (op === "$eq" && typeof value === "string") {
    return ["$oneof", listOf([value])];
  }
  throw unsafe();
}

const safeOperators = (value: Filter) =>
  Object.fromEntries(
    Object.entries(value).map(([op, asked]) => safeOperator(op, asked)),
  );

function safeCondition(field: string, value: unknown): unknown {
  if (field === "$and" || field === "$or") {
    if (Array.isArray(value)) {
      return value.map((one) => {
        if (!isFilter(one)) throw unsafe();
        return safeFilter(one);
      });
    }
    if (!isFilter(value)) throw unsafe();
    return safeFilter(value);
  }
  // Several conditions on one field, each with its operators.
  if (Array.isArray(value)) {
    return value.map((one) => {
      if (!isFilter(one)) throw unsafe();
      return safeOperators(one);
    });
  }
  if (isFilter(value)) return safeOperators(value);
  return isSafe(value) ? value : { $oneof: listOf([value]) };
}

/** The same filter, whatever the texts in it are. */
export function safeFilter(filter: Filter): Record<string, unknown> {
  checkNames(Object.keys(filter));
  return Object.fromEntries(
    Object.entries(filter).map(([field, value]) => [
      field,
      safeCondition(field, value),
    ]),
  );
}

/**
 * Throws unless each text in it is a name of Actual's: what is selected, worked
 * out, grouped or ordered by takes nothing else, so no text of a call.
 */
export function checkNames(value: unknown): void {
  if (typeof value === "string") {
    if (!NAME.test(value)) throw unsafe();
  } else if (Array.isArray(value)) {
    for (const one of value) checkNames(one);
  } else if (isFilter(value)) {
    checkNames(Object.keys(value));
    checkNames(Object.values(value));
  }
}
