// A category's list as Actual stores it, and the automations it is: the one
// place that knows that a refill is two templates (decision 0050). Ids, what
// each has of the category's amount, and taking one out all go by it, so no
// other module has to tell a pair from a template alone.
//
// Read in Actual 26.12.0 (loot-core's
// src/server/budget/category-template-context.ts, bundled in
// @actual-app/api's dist/index.js):
// - a category takes one limit (`checkLimit`), separate or inside a `simple`,
//   `periodic` or `remainder` template: with two, none of it is worked out;
// - the limit's place in the list, or the refill's, changes nothing;
// - when the leftover is at the limit or over it, the amount is set before any
//   template runs, so each one's part is 0, also when money is taken out.

import {
  automationFrom,
  automationId,
  kindOf,
  markedId,
  refillTerms,
  type StoredAutomation,
} from "./automation-terms.js";
import type { Automation, AutomationKind, AutomationTerms } from "./types.js";

/** What Actual answers for a list: its amount, and each template's part. */
export interface WorkedOut {
  readonly amount: number;
  readonly parts: readonly number[];
}

interface Pair {
  readonly limit: number;
  readonly refill: number;
  readonly terms: AutomationTerms;
}

/** The types that may have a limit inside (`checkLimit`). */
const MAY_BE_LIMITED = ["simple", "periodic", "remainder"];

/** Whether it caps its category, by itself or with a limit inside. */
export const hasLimit = ({ type, limit }: StoredAutomation): boolean =>
  type === "limit" || (MAY_BE_LIMITED.includes(String(type)) && Boolean(limit));

export const isRefill = ({ type }: StoredAutomation): boolean =>
  type === "refill";

/**
 * Where the refill and its limit are, if there is just one of each in the
 * list, and nothing in them that isn't known here.
 */
function pairIn(list: readonly StoredAutomation[]): Pair | null {
  if (list.filter(hasLimit).length !== 1) return null;
  if (list.filter(isRefill).length !== 1) return null;
  const limit = list.findIndex(({ type }) => type === "limit");
  const refill = list.findIndex(isRefill);
  const [cap, fill] = [list[limit], list[refill]];
  const terms = cap && fill ? refillTerms(cap, fill) : null;
  return terms === null ? null : { limit, refill, terms };
}

/** The kind, as listed, of the automation that caps the category, if any. */
export function cappedBy(
  list: readonly StoredAutomation[],
): AutomationKind | null {
  if (pairIn(list) !== null) return "refill-up-to";
  const capping = list.find(hasLimit);
  return capping === undefined ? null : kindOf(capping);
}

/** The places in the list of each automation's templates. */
function placesIn(
  list: readonly StoredAutomation[],
  pair: Pair | null,
): readonly (readonly number[])[] {
  return list.flatMap((_, place) => {
    if (place === pair?.limit) return [];
    return [place === pair?.refill ? [pair.limit, place] : [place]];
  });
}

const sum = (parts: readonly number[]) =>
  parts.reduce((total, part) => total + part, 0);

function refillFrom(
  list: readonly StoredAutomation[],
  { limit, refill, terms }: Pair,
  worked: WorkedOut | null,
): Automation {
  const stored = { limit: list[limit], refill: list[refill] };
  const notes = [stored.limit, stored.refill]
    .map((one) => one?.description)
    .filter((note) => typeof note === "string" && note !== "");
  const { priority } = stored.refill ?? {};
  const others = (worked?.parts ?? []).filter(
    (_, place) => place !== limit && place !== refill,
  );
  return {
    id: markedId("refill-up-to", stored),
    kind: "refill-up-to",
    terms,
    priority: typeof priority === "number" ? priority : null,
    note: notes.length === 0 ? null : [...new Set(notes)].join("\n"),
    stored,
    // What the others don't have: Actual gives no template what it takes out.
    amount: worked === null ? null : worked.amount - sum(others),
  };
}

/**
 * The automations of a list, in its order, a refill where its `refill` is;
 * their amounts null when it wasn't worked out.
 */
export function automationsIn(
  list: readonly StoredAutomation[],
  worked: WorkedOut | null,
): readonly Automation[] {
  const pair = pairIn(list);
  return placesIn(list, pair).map(([place = 0, ...more]) =>
    pair !== null && more.length > 0
      ? refillFrom(list, pair, worked)
      : automationFrom(
          list[place] ?? {},
          worked === null ? null : (worked.parts[place] ?? 0),
        ),
  );
}

export const idsOf = (list: readonly StoredAutomation[]): readonly string[] =>
  automationsIn(list, null).map(({ id }) => id);

/** The list without one of its automations, the rest as it is stored. */
export function withoutAutomation(
  list: readonly StoredAutomation[],
  index: number,
): readonly StoredAutomation[] {
  const gone = placesIn(list, pairIn(list))[index] ?? [];
  return list.filter((_, place) => !gone.includes(place));
}

/**
 * Whether a list's automations have these ids: as they are told here, or each
 * template by itself. Taking out a second limit or refill can leave a pair,
 * which whoever asked for that knew as two.
 */
export function hasIds(
  list: readonly StoredAutomation[],
  ids: readonly string[],
): boolean {
  const same = (found: readonly string[]) =>
    found.length === ids.length && found.every((id, at) => id === ids[at]);
  return same(idsOf(list)) || same(list.map(automationId));
}
