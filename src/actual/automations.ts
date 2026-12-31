// Every category's automations, and what each would budget in a month.
// Reads only.
//
// Read in @actual-app/api 26.12.0 (loot-core's src/server/budget/, in
// dist/index.js), and relied on here:
//
// - A category's automations are a list in its `goal_def`, as JSON text.
//   Whether they are Actual's own or taken from its notes is
//   `template_settings.source`: "ui" or "notes", which is the default. For
//   "notes", `goal_def` is only what Actual last read in them, so the notes
//   are what counts.
// - `budget/dry-run-category-template` (`dryRunCategoryTemplate`) works a list
//   out for one category in a month, writing nothing, stored or not: what the
//   app's form shows as the projected amount, and each one's part of it, in
//   the list's order. It counts neither other categories nor, for a priority
//   above 0, whether To Budget has as much. For an income category of an
//   envelope budget it answers 0 and no error.
// - `getCategoryTemplateAmount` (`api/budget-get-category-template-amount`)
//   does it for lines in the notes, read anew and stored nowhere. It throws
//   for a line it can't read, and for income, whose lines no other message
//   reads without storing them.
// - An error is for the category whole: what is wrong is told apart here, as
//   its text names a schedule or a category.
// - The app shows automations with two of its experimental features on, kept
//   as synced prefs. The engine looks at neither.
//
// The dry run is a message of the library, not a function it documents, so
// what it answers is checked field by field. automations-contract.test.ts
// says what changed when an upgrade breaks any of this.

import * as api from "@actual-app/api";
import { automationsIn } from "./automation-list.js";
import {
  checkRoom,
  editableList,
  listFrom,
  newStored,
  type StoredCategory,
} from "./automation-rules.js";
import {
  automationLines,
  isOver,
  type StoredAutomation,
  sharesPriority,
} from "./automation-terms.js";
import { readBudgetMonth } from "./budget-months.js";
import { categoryIn } from "./budget-rules.js";
import { ActualError } from "./errors.js";
import { checkFindable, isPlain } from "./ids.js";
import { isRecord } from "./plain-data.js";
import {
  idOrNull,
  integerOf,
  type Library,
  type Row,
  read,
  readPrefs,
  rowsData,
  runQuery,
} from "./query.js";
import { readSchedule, readScheduleRefs } from "./schedules.js";
import type {
  AutomationProblem,
  AutomationsAsked,
  CategoryAutomations,
  MonthAutomations,
  ScheduleRef,
} from "./types.js";

const FLAGS = ["flags.goalTemplatesEnabled", "flags.goalTemplatesUIEnabled"];

const shownIn = (prefs: Readonly<Row>) =>
  FLAGS.every((flag) => String(prefs[flag]) === "true");

const isTracking = (prefs: Readonly<Row>) => prefs.budgetType === "tracking";

/** Every category not deleted, with its automations as they are stored. */
export async function readStoredCategories(): Promise<
  readonly StoredCategory[]
> {
  const rows = rowsData(
    await read(() =>
      runQuery(
        api
          .q("categories")
          .select(["id", "is_income", "goal_def", "template_settings"]),
      ),
    ),
  );
  const notes = new Map(
    rowsData(await read(() => runQuery(api.q("notes").select("*")))).map(
      ({ id, note }) => [id, idOrNull(note) ?? ""],
    ),
  );
  return rows.map((row) => {
    const { template_settings: settings } = row;
    return {
      categoryId: String(row.id),
      income: row.is_income === true,
      managed: isRecord(settings) && settings.source === "ui",
      stored: listFrom(row.goal_def),
      note: notes.get(row.id) ?? "",
    };
  });
}

interface DryRun {
  readonly amount: number;
  readonly parts: readonly number[];
  readonly failed: boolean;
}

const OTHER_SHAPE =
  "Actual worked out the automations in another way than this server knows.";

function dryRunFrom(answer: unknown, count: number): DryRun {
  const { budgeted, perTemplate, errors } = isRecord(answer) ? answer : {};
  if (
    !Array.isArray(errors) ||
    !Array.isArray(perTemplate) ||
    perTemplate.length !== count
  ) {
    throw new ActualError("actual-error", { reason: OTHER_SHAPE });
  }
  return {
    amount: integerOf(budgeted, OTHER_SHAPE),
    parts: perTemplate.map((part) => integerOf(part, OTHER_SHAPE)),
    failed: errors.length > 0,
  };
}

async function dryRun(
  library: Library,
  month: string,
  categoryId: string,
  templates: readonly StoredAutomation[],
): Promise<DryRun> {
  const answer: unknown = await library
    .send("budget/dry-run-category-template", {
      month,
      categoryId,
      // One of a kind its types don't have is worked out as nothing.
      templates: [...templates] as never,
    })
    // One so odd that the engine stops at it is that category's alone.
    .catch(() => ({
      budgeted: 0,
      perTemplate: templates.map(() => 0),
      errors: ["stopped"],
    }));
  return dryRunFrom(answer, templates.length);
}

/** Whether it is a schedule that this automation is for, by id or name. */
const isFor = (
  { scheduleId, name }: StoredAutomation,
  schedule: ScheduleRef,
): boolean =>
  typeof scheduleId === "string"
    ? schedule.id === scheduleId
    : schedule.name?.trim() === String(name).trim();

/** The schedules that these automations cover, of those there are. */
async function coveredBy(
  list: readonly StoredAutomation[],
): Promise<readonly ScheduleRef[]> {
  const covering = list.filter(({ type }) => type === "schedule");
  if (covering.length === 0) return [];
  return (await readScheduleRefs()).filter((schedule) =>
    covering.some((one) => isFor(one, schedule)),
  );
}

/** Throws if Actual could take another schedule for one these cover. */
export async function checkCovered(
  list: readonly StoredAutomation[],
): Promise<void> {
  for (const { id } of await coveredBy(list)) checkFindable("schedule", id);
}

/** Whether Actual finds the category, and each schedule, that it works out. */
async function isFindable({
  categoryId,
  managed,
  stored,
  note,
}: StoredCategory): Promise<boolean> {
  if (!isPlain(categoryId)) return false;
  if (managed) {
    return (await coveredBy(stored ?? [])).every(({ id }) => isPlain(id));
  }
  // A line of the notes names its schedule, somewhere in it.
  const lines = automationLines(note).join("\n");
  if (!lines.toLowerCase().includes("schedule")) return true;
  return (await readScheduleRefs()).every(
    ({ id, name }) =>
      isPlain(id) || name === null || !lines.includes(name.trim()),
  );
}

function problemOf(
  list: readonly StoredAutomation[],
  schedules: readonly ScheduleRef[],
): AutomationProblem {
  const isThere = (one: StoredAutomation) =>
    schedules.some(
      (schedule) => schedule.name !== null && isFor(one, schedule),
    );
  const covering = list.filter(({ type }) => type === "schedule");
  if (!covering.every(isThere)) return "schedule-missing";
  const priorities = list.filter(sharesPriority).map((it) => it.priority);
  return new Set(priorities).size > 1 ? "priorities-differ" : "cannot-work-out";
}

async function workOut(
  library: Library,
  month: string,
  category: StoredCategory,
  tracking: boolean,
): Promise<CategoryAutomations> {
  const { categoryId, income, stored } = category;
  const common = { categoryId, source: "automations", noteLines: [] } as const;
  const without = (problem: AutomationProblem): CategoryAutomations => ({
    ...common,
    automations: automationsIn(stored ?? [], null),
    projected: null,
    problem,
  });
  if (stored === null) return without("unreadable");
  if (stored.length === 0) {
    return { ...common, automations: [], projected: 0, problem: null };
  }
  if (income && !tracking) return without("income");
  if (!(await isFindable(category))) return without("cannot-work-out");
  const { amount, parts, failed } = await dryRun(
    library,
    month,
    categoryId,
    stored,
  );
  if (failed) return without(problemOf(stored, await readScheduleRefs()));
  // The dry run answers 0, and applying leaves what there is.
  const projected = stored.every((one) => isOver(one, month))
    ? (categoryIn(await readBudgetMonth(month), categoryId)?.budgeted ?? 0)
    : amount;
  return {
    ...common,
    automations: automationsIn(stored, { amount, parts }),
    projected,
    problem: null,
  };
}

async function workOutNotes(
  month: string,
  category: StoredCategory,
  tracking: boolean,
): Promise<CategoryAutomations> {
  const { categoryId, income, note } = category;
  const common = {
    categoryId,
    source: "notes",
    automations: [],
    noteLines: automationLines(note),
  } as const;
  if (income) {
    const problem = tracking ? "income-in-notes" : "income";
    return { ...common, projected: null, problem };
  }
  const amount: unknown = (await isFindable(category))
    ? await api.getCategoryTemplateAmount(month, categoryId).catch(() => null)
    : null;
  return amount === null
    ? { ...common, projected: null, problem: "cannot-work-out" }
    : {
        ...common,
        projected: integerOf(amount, OTHER_SHAPE),
        problem: null,
      };
}

/** Those of the categories given, in their order, also of one with none. */
export async function workOutAutomations(
  library: Library,
  month: string,
  categories: readonly StoredCategory[],
): Promise<MonthAutomations> {
  const prefs = await readPrefs();
  const worked: CategoryAutomations[] = [];
  for (const category of categories) {
    const inNotes =
      !category.managed && automationLines(category.note).length > 0;
    worked.push(
      inNotes
        ? await workOutNotes(month, category, isTracking(prefs))
        : await workOut(
            library,
            month,
            // Not Actual's own, and no line in the notes: what it last read.
            category.managed ? category : { ...category, stored: [] },
            isTracking(prefs),
          ),
    );
  }
  return { shownInActual: shownIn(prefs), categories: worked };
}

/** The one proposed, after those its category has: refused as creating it is. */
async function withProposed(
  categories: readonly StoredCategory[],
  { categoryId, terms }: NonNullable<AutomationsAsked["proposed"]>,
  today: string,
): Promise<readonly StoredCategory[]> {
  const category = categories.find((it) => it.categoryId === categoryId);
  const list = editableList(category ?? null);
  const added = newStored(terms, list, {
    income: category?.income === true,
    tracking: isTracking(await readPrefs()),
    schedule: await scheduleOf(terms, today),
    today,
  });
  checkRoom(list, added);
  return categories.map((it) =>
    it.categoryId === categoryId
      ? { ...it, managed: true, stored: [...list, ...added] }
      : it,
  );
}

/** The schedule an automation covers, if it covers one that is there. */
export async function scheduleOf(
  terms: NonNullable<AutomationsAsked["proposed"]>["terms"],
  today: string,
) {
  if (terms.kind !== "cover-schedule") return null;
  return (await readSchedule(terms.scheduleId, today))?.schedule ?? null;
}

/** Those of the categories with these ids; one that isn't there is left out. */
export async function readAutomationsOf(
  library: Library,
  month: string,
  categoryIds: readonly string[],
): Promise<readonly CategoryAutomations[]> {
  const stored = (await readStoredCategories()).filter(({ categoryId }) =>
    categoryIds.includes(categoryId),
  );
  return (await workOutAutomations(library, month, stored)).categories;
}

/** Every category that has any, or is proposed one, in the budget's order. */
export async function readAutomations(
  library: Library,
  { month, proposed }: AutomationsAsked,
  today: string,
): Promise<MonthAutomations> {
  const stored = await readStoredCategories();
  const all =
    proposed === undefined
      ? stored
      : await withProposed(stored, proposed, today);
  const having = all.filter(({ managed, stored: list, note }) =>
    managed
      ? list === null || list.length > 0
      : automationLines(note).length > 0,
  );
  return workOutAutomations(library, month, having);
}
