// An automation's terms as they came from another process, checked: what the
// changes of a category's automations, and reading them, share.

import { AUTOMATION_UNITS } from "../automation-terms.js";
import { isRecord, MALFORMED } from "../plain-data.js";
import type {
  AutomationsApplying,
  AutomationsAsked,
  AutomationTerms,
  ProposedAutomation,
} from "../types.js";

export function termsFrom(value: unknown): AutomationTerms | typeof MALFORMED {
  if (!isRecord(value)) return MALFORMED;
  const { kind, amount, every, starting, month, everyMonths } = value;
  if (kind === "cover-schedule") {
    const { scheduleId, whenDue } = value;
    return typeof scheduleId === "string" && typeof whenDue === "boolean"
      ? { kind, scheduleId, whenDue }
      : MALFORMED;
  }
  if (typeof amount !== "number") return MALFORMED;
  if (kind === "fixed-amount") {
    const unit = AUTOMATION_UNITS.find((name) => name === value.unit);
    return unit !== undefined &&
      typeof every === "number" &&
      typeof starting === "string"
      ? { kind, amount, every, unit, starting }
      : MALFORMED;
  }
  if (kind === "refill-up-to") {
    const { weeksFrom, keepExcess } = value;
    return (weeksFrom === null || typeof weeksFrom === "string") &&
      typeof keepExcess === "boolean"
      ? { kind, amount, weeksFrom, keepExcess }
      : MALFORMED;
  }
  return kind === "save-by-date" &&
    typeof month === "string" &&
    (everyMonths === null || typeof everyMonths === "number")
    ? { kind, amount, month, everyMonths }
    : MALFORMED;
}

export function proposedFrom(
  value: unknown,
): ProposedAutomation | typeof MALFORMED {
  if (!isRecord(value) || typeof value.categoryId !== "string") {
    return MALFORMED;
  }
  const terms = termsFrom(value.terms);
  return terms === MALFORMED
    ? MALFORMED
    : { categoryId: value.categoryId, terms };
}

const isTexts = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

/** What both changes of a category's automations say of it. */
export function categoryNowFrom(
  value: unknown,
):
  | { readonly categoryId: string; current: readonly string[]; month: string }
  | typeof MALFORMED {
  if (!isRecord(value)) return MALFORMED;
  const { categoryId, current, month } = value;
  return typeof categoryId === "string" &&
    typeof month === "string" &&
    isTexts(current)
    ? { categoryId, current, month }
    : MALFORMED;
}

export function askedFrom(value: unknown): AutomationsAsked | typeof MALFORMED {
  if (!isRecord(value) || typeof value.month !== "string") return MALFORMED;
  const { month } = value;
  if (value.proposed === undefined) return { month };
  const proposed = proposedFrom(value.proposed);
  return proposed === MALFORMED ? MALFORMED : { month, proposed };
}

export function applyingFrom(
  value: unknown,
): AutomationsApplying | typeof MALFORMED {
  if (!isRecord(value)) return MALFORMED;
  const { month, categoryIds } = value;
  return typeof month === "string" && isTexts(categoryIds)
    ? { month, categoryIds }
    : MALFORMED;
}
