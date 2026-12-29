// What a stored automation says, and how one is stored: plain functions
// over plain data, for the adapter and the tools (decision 0046).
//
// Read in Actual 26.12.0: the shapes in loot-core's
// src/types/models/templates.ts, what the app's forms store in
// packages/desktop-client/src/components/budget/goals/ (automationExamples.ts,
// reducer.ts, editor/BySaveAutomation.tsx, editor/ScheduleAutomation.tsx) and
// how the engine reads them in src/server/budget/category-template-context.ts,
// bundled in @actual-app/api's dist/index.js:
// - amounts are in units of the currency, not cents: the engine multiplies
//   them by 100 (`amountToInteger`), whatever the currency's decimals;
// - an automation has no id of its own;
// - "save by date" repeats every `repeat` years when `annual`, months when
//   not; with neither it is met once, and past its month it is skipped
//   (`isTemplateExpired`).
//
// One is only taken for one of ours if it has nothing in it that isn't known
// here: a field more may change what it budgets, so it is shown as stored.

import { createHash } from "node:crypto";
import { isDay, isMonth } from "./days.js";
import { isRecord } from "./plain-data.js";
import type {
  Automation,
  AutomationKind,
  AutomationTerms,
  AutomationUnit,
} from "./types.js";

export type StoredAutomation = Readonly<Record<string, unknown>>;

/** The priority the app gives a new one (`DEFAULT_PRIORITY`, reducer.ts). */
export const NEW_PRIORITY = 1;

/** Actual's types, by the form of its app that shows them. */
export const KIND_OF_TYPE: Readonly<Record<string, AutomationKind>> = {
  simple: "fixed-amount",
  periodic: "fixed-amount",
  by: "save-by-date",
  spend: "save-by-date",
  schedule: "cover-schedule",
  percentage: "percent-of-income",
  average: "from-history",
  weeklyAverage: "from-history",
  copy: "from-history",
  limit: "balance-cap",
  refill: "refill-to-cap",
  remainder: "whatever-is-left",
  goal: "long-term-goal",
};

export const AUTOMATION_UNITS: readonly AutomationUnit[] = [
  "day",
  "week",
  "month",
  "year",
];

/** Those in a category that must have one priority (`checkByAndSchedule`). */
export const sharesPriority = ({ type }: StoredAutomation): boolean =>
  type === "by" || type === "schedule";

export function kindOf({ type }: StoredAutomation): AutomationKind {
  return typeof type === "string" && Object.hasOwn(KIND_OF_TYPE, type)
    ? (KIND_OF_TYPE[type] as AutomationKind)
    : "unknown";
}

/** The fields each may have, and still say only what its terms do. */
const COMMON = ["directive", "type", "priority", "description"];
const KNOWN: Readonly<Record<string, readonly string[]>> = {
  periodic: [...COMMON, "amount", "period", "starting"],
  by: [...COMMON, "amount", "month", "annual", "repeat"],
  schedule: [...COMMON, "name", "scheduleId", "full"],
};

const isCount = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) > 0;

const centsOf = (units: number) => Math.round(units * 100);

function periodicTerms(stored: StoredAutomation): AutomationTerms | null {
  const { amount, period, starting } = stored;
  if (typeof amount !== "number" || !isRecord(period)) return null;
  const { period: unit, amount: every, ...more } = period;
  return Object.keys(more).length === 0 &&
    AUTOMATION_UNITS.includes(unit as AutomationUnit) &&
    isCount(every) &&
    typeof starting === "string" &&
    isDay(starting)
    ? {
        kind: "fixed-amount",
        amount: centsOf(amount),
        every,
        unit: unit as AutomationUnit,
        starting,
      }
    : null;
}

function byTerms(stored: StoredAutomation): AutomationTerms | null {
  const { amount, month, annual, repeat } = stored;
  if (typeof amount !== "number") return null;
  if (typeof month !== "string" || !isMonth(month)) return null;
  const terms = {
    kind: "save-by-date",
    amount: centsOf(amount),
    month,
  } as const;
  const times = repeat ?? (annual === true ? 1 : null);
  if (times === null) return { ...terms, everyMonths: null };
  if (!isCount(times)) return null;
  return { ...terms, everyMonths: annual === true ? times * 12 : times };
}

function scheduleTerms(stored: StoredAutomation): AutomationTerms | null {
  const { scheduleId, full } = stored;
  return typeof scheduleId === "string"
    ? { kind: "cover-schedule", scheduleId, whenDue: full === true }
    : null;
}

/** What it says; null unless that is all there is in it. */
export function termsOf(stored: StoredAutomation): AutomationTerms | null {
  const { type } = stored;
  const known =
    typeof type === "string" && Object.hasOwn(KNOWN, type) ? KNOWN[type] : null;
  const said = Object.keys(stored).filter((key) => stored[key] !== undefined);
  if (!known || said.some((key) => !known.includes(key))) return null;
  if (type === "periodic") return periodicTerms(stored);
  return type === "by" ? byTerms(stored) : scheduleTerms(stored);
}

/** As the app's form for it stores one. */
export function storedFrom(
  terms: AutomationTerms,
  priority: number,
  scheduleName: string | null,
): StoredAutomation {
  const common = { directive: "template", priority };
  switch (terms.kind) {
    case "fixed-amount":
      return {
        ...common,
        type: "periodic",
        amount: terms.amount / 100,
        period: { period: terms.unit, amount: terms.every },
        starting: terms.starting,
      };
    case "save-by-date": {
      const { everyMonths } = terms;
      const annual = everyMonths !== null && everyMonths % 12 === 0;
      return {
        ...common,
        type: "by",
        amount: terms.amount / 100,
        month: terms.month,
        ...(everyMonths === null
          ? {}
          : { annual, repeat: annual ? everyMonths / 12 : everyMonths }),
      };
    }
    case "cover-schedule":
      return {
        ...common,
        type: "schedule",
        scheduleId: terms.scheduleId,
        name: scheduleName ?? "",
        full: terms.whenDue,
      };
  }
}

/** Its kind, to be read, and a mark of all that is stored of it. */
export function automationId(stored: StoredAutomation): string {
  const mark = createHash("sha256")
    .update(JSON.stringify(stored))
    .digest("hex");
  return `${kindOf(stored)}-${mark.slice(0, 12)}`;
}

export function automationFrom(
  stored: StoredAutomation,
  amount: number | null,
): Automation {
  const { priority, description } = stored;
  return {
    id: automationId(stored),
    kind: kindOf(stored),
    terms: termsOf(stored),
    priority: typeof priority === "number" ? priority : null,
    note: typeof description === "string" ? description : null,
    stored,
    amount,
  };
}

/**
 * Whether its month has passed by `month`, so that Actual skips it
 * (`isTemplateExpired`). Of a category with none but such, it leaves what is
 * budgeted as it is (`hasOnlyExpiredTemplates`).
 */
export function isOver(
  { type, repeat, annual, month: until }: StoredAutomation,
  month: string,
): boolean {
  return (
    (type === "by" || type === "spend") &&
    !repeat &&
    !annual &&
    typeof until === "string" &&
    until.slice(0, 7) < month
  );
}

/** What starts a line that is an automation, or a clean-up, in the notes. */
const LINE_STARTS = ["#template", "#goal"];
const MARKS = [...LINE_STARTS, "#cleanup"];

/** The lines Actual takes automations from (`getCategoriesWithTemplates`). */
export function automationLines(note: string): readonly string[] {
  return note
    .split("\n")
    .map((line) => line.substring(line.indexOf("#")).trim())
    .filter((line) => LINE_STARTS.some((start) => line.startsWith(start)));
}

/**
 * Whether anything in it may be Actual's: upper or lower case, as its search
 * takes them, and clean-ups too. Actual reads none of them any more once a
 * category's automations are saved.
 */
export function mayHoldAutomations(note: string): boolean {
  const lower = note.toLowerCase();
  return MARKS.some((mark) => lower.includes(mark));
}
