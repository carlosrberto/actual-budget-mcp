// Categories are moved, and changed, by commands of Actual's app that its API
// documents nowhere, and deleted by one whose effects are written nowhere
// (decision 0051). These tests hold the installed version of Actual to what
// was read of it, against the real one: when an update of it breaks one, the
// test's name says what changed. User S's contract budget is this file's.

import * as api from "@actual-app/api";
import { describe, expect, it } from "vitest";
import { context } from "./helpers.js";
import { inActual } from "./in-actual.js";

const { userSContract: person, userSContractTracking: tracking } = context();
const idOf = (key: string) => person.categoryIds[key] as string;

type Library = Awaited<ReturnType<typeof api.init>>;

const order = async (group: string) =>
  (await api.getCategoryGroups())
    .find(({ name }) => name === group)
    ?.categories?.map(({ name }) => name)
    .join("");

const groupId = async (group: string) =>
  (await api.getCategoryGroups()).find(({ name }) => name === group)
    ?.id as string;

const rowsOf = async (table: string, category: string) =>
  (
    (await api.aqlQuery(
      api.q(table).filter({ category }).select(["month", "amount"]),
    )) as { data: { month: number; amount: number }[] }
  ).data
    .filter(({ amount }) => amount !== 0)
    .sort((one, other) => one.month - other.month)
    .map(({ month, amount }) => [month, amount]);

describe("category-move", () => {
  it("puts it before the target, and at the end for none or an unknown one", () =>
    inActual(person, async (library) => {
      const letters = await groupId("Letters");
      const move = (id: string, targetId: string | null) =>
        library.send("category-move", { id, groupId: letters, targetId });
      expect(await order("Letters")).toBe("DCBA");
      await move(idOf("a"), idOf("d"));
      expect(await order("Letters")).toBe("ADCB");
      await move(idOf("d"), null);
      expect(await order("Letters")).toBe("ACBD");
      await move(idOf("a"), "no-such-category");
      expect(await order("Letters")).toBe("CBDA");
      // Before itself, or before the one after it: it stays.
      await move(idOf("b"), idOf("b"));
      await move(idOf("b"), idOf("d"));
      expect(await order("Letters")).toBe("CBDA");
    }));

  it("moves between groups, checking neither the name nor the kind", () =>
    inActual(person, async (library) => {
      const other = await groupId("Other");
      const income = await groupId("Income");
      const id = await library.send("category-create", {
        name: "x",
        groupId: await groupId("Letters"),
        isIncome: false,
        hidden: false,
      });
      await library.send("category-move", {
        id,
        groupId: other,
        targetId: null,
      });
      expect(await order("Other")).toBe("Xx");
      await library.send("category-move", {
        id,
        groupId: income,
        targetId: null,
      });
      expect(await order("Income")).toContain("x");
      await library.send("category-delete", { id });
    }));
});

describe("category-create", () => {
  const create = (library: Library, name: string, group: string) =>
    library.send("category-create", {
      name,
      groupId: group,
      isIncome: false,
      hidden: false,
    });

  it("answers the id, puts it first, and doesn't take the group's kind", () =>
    inActual(person, async (library) => {
      const id = await create(library, "N", await groupId("Income"));
      expect(await order("Income")).toMatch(/^N/);
      const made = (await api.getCategories()).find((item) => item.id === id);
      expect(made).toMatchObject({ name: "N", is_income: false });
      await library.send("category-delete", { id });
    }));

  it("refuses a name in another case for the letters of ASCII alone", () =>
    inActual(person, async (library) => {
      const other = await groupId("Other");
      await expect(create(library, "x", other)).rejects.toThrow();
      const one = await create(library, "é", other);
      const two = await create(library, "É", other);
      for (const id of [one, two]) {
        await library.send("category-delete", { id });
      }
    }));
});

it("category-update writes the fields it is given alone, and any name", () =>
  inActual(person, async (library) => {
    const id = idOf("x");
    const read = async () =>
      (await api.getCategories()).find((item) => item.id === id);
    const before = await read();
    await library.send("category-update", { id, hidden: true } as never);
    expect(await read()).toEqual({ ...before, hidden: true });
    await library.send("category-update", {
      id,
      name: "Y",
      hidden: false,
    } as never);
    expect(await read()).toEqual({ ...before, name: "Y" });
    await library.send("category-update", { id, name: "X" } as never);
  }));

describe("the groups' commands", () => {
  const create = (library: Library, name: string) =>
    library.send("category-group-create", { name, hidden: false });
  const spending = async () =>
    (await api.getCategoryGroups())
      .filter((group) => !group.is_income)
      .map(({ name }) => name);

  it("create puts it last, and refuses a name in another case for ASCII alone", () =>
    inActual(person, async (library) => {
      const id = await create(library, "Ñandú");
      expect(await spending()).toEqual(["Letters", "Other", "Ñandú"]);
      await expect(create(library, "other")).rejects.toThrow();
      const other = await create(library, "ñandú");
      await library.send("category-group-delete", { id });
      await library.send("category-group-delete", { id: other });
      expect(await spending()).toEqual(["Letters", "Other"]);
    }));

  it("move puts it before the target, and at the end for none", () =>
    inActual(person, async (library) => {
      const other = await groupId("Other");
      const letters = await groupId("Letters");
      const move = (id: string, targetId: string | null) =>
        library.send("category-group-move", { id, targetId });
      await move(other, letters);
      expect(await spending()).toEqual(["Other", "Letters"]);
      await move(other, null);
      expect(await spending()).toEqual(["Letters", "Other"]);
      // Income is shown last, wherever it is.
      const groups = await api.getCategoryGroups();
      expect(groups.at(-1)?.name).toBe("Income");
    }));

  it("update writes the fields it is given alone", () =>
    inActual(person, async (library) => {
      const id = await groupId("Other");
      const read = async () =>
        (await api.getCategoryGroups()).find((group) => group.id === id);
      const before = await read();
      const update = (fields: object) =>
        library.send("category-group-update", { id, ...fields } as never);
      await update({ hidden: true });
      expect(await read()).toEqual({ ...before, hidden: true });
      await update({ hidden: false });
      await update({ name: "Rest" });
      expect(await read()).toEqual({ ...before, name: "Rest" });
      await update({ name: "Other" });
    }));

  it("delete takes the categories in it too, which this server refuses", () =>
    inActual(person, async (library) => {
      const id = await create(library, "Brief");
      const inside = await library.send("category-create", {
        name: "Inside",
        groupId: id,
        isIncome: false,
        hidden: false,
      });
      await library.send("category-group-delete", { id });
      const left = await api.getCategories();
      expect(left.map((item) => item.id)).not.toContain(inside);
    }));
});

it("a rule with a deleted group in a condition stays, and matches nothing", () =>
  inActual(person, async (library) => {
    const group = await library.send("category-group-create", {
      name: "Passing",
      hidden: false,
    });
    const id = await library.send("category-create", {
      name: "Inside",
      groupId: group,
      isIncome: false,
      hidden: false,
    });
    const rule = await api.createRule({
      stage: null,
      conditionsOp: "and",
      conditions: [{ field: "category_group", op: "is", value: group }],
      actions: [{ op: "set", field: "notes", value: "seen" }],
    } as unknown as Parameters<typeof api.createRule>[0]);
    const notes = async () => {
      const transaction = {
        id: "row",
        account: person.accountIds.checking,
        date: "2026-11-05",
        amount: -100,
        category: id,
        notes: "as it was",
      };
      const ran = await library.send("rules-run", {
        transaction: transaction as never,
      });
      return ran.notes;
    };
    expect(await notes()).toBe("seen");
    await library.send("category-move", {
      id,
      groupId: await groupId("Other"),
      targetId: null,
    });
    await library.send("category-group-delete", { id: group });
    expect(JSON.stringify(await api.getRules())).toContain(group);
    expect(await notes()).toBe("as it was");
    await api.deleteRule(rule.id);
    await library.send("category-delete", { id });
  }));

describe("category-delete", () => {
  it("moves the amounts of the months there are, the rows and the rules", async () => {
    await inActual(person, async (library) => {
      expect(await rowsOf("zero_budgets", idOf("a"))).toEqual([
        [202609, 100],
        [202610, 200],
        [202611, 400],
      ]);
      await library.send("category-delete", {
        id: idOf("a"),
        transferId: idOf("b"),
      });
      // At once: nothing is left for later, though it isn't awaited.
      expect(await rowsOf("zero_budgets", idOf("b"))).toEqual([
        [202609, 100],
        [202610, 200],
        [202611, 450],
        [202612, 60],
      ]);
    });
    // On a fresh copy, from what the server was sent.
    await inActual(person, async () => {
      expect(await rowsOf("zero_budgets", idOf("b"))).toHaveLength(4);
      const { data } = (await api.aqlQuery(
        api
          .q("transactions")
          .filter({ category: idOf("b") })
          .select("id"),
      )) as { data: unknown[] };
      expect(data).toHaveLength(3);
      const rules = JSON.stringify(await api.getRules());
      expect(rules).toContain(idOf("b"));
      expect(rules).not.toContain(idOf("a"));
      // Whether overspending stays with it doesn't go along.
      const month = await api.getBudgetMonth("2026-11");
      const b = (
        month.categoryGroups as { categories?: Record<string, unknown>[] }[]
      )
        .flatMap(({ categories }) => categories ?? [])
        .find(({ id }) => id === idOf("b"));
      expect(b).toMatchObject({ budgeted: 450, carryover: false });
    });
  });

  it("follows a second delete, of the one that took the first's", async () => {
    await inActual(person, (library) =>
      library.send("category-delete", {
        id: idOf("b"),
        transferId: idOf("c"),
      }),
    );
    await inActual(person, async () => {
      const { data } = (await api.aqlQuery(
        api
          .q("transactions")
          .filter({ category: idOf("c") })
          .select("id"),
      )) as { data: unknown[] };
      expect(data).toHaveLength(3);
      const rules = JSON.stringify(await api.getRules());
      expect(rules).toContain(idOf("c"));
    });
  });
});

it("category-delete loses what income has budgeted, in a tracking budget", () =>
  inActual(tracking, async (library) => {
    const { salary, bonus } = tracking.categoryIds as Record<string, string>;
    const budgeted = (id: string) => rowsOf("reflect_budgets", id);
    expect(await budgeted(salary as string)).toEqual([[202611, 190000]]);
    await library.send("category-delete", {
      id: salary as string,
      transferId: bonus as string,
    });
    expect(await budgeted(bonus as string)).toEqual([]);
  }));

it("a percentage finds its income by id, or by name in any case", () =>
  inActual(person, async (library) => {
    const of = (category: string) => ({
      type: "percentage",
      directive: "template",
      priority: 1,
      percent: 10,
      previous: false,
      category,
    });
    const fixed = {
      type: "simple",
      directive: "template",
      priority: 1,
      monthly: 30,
    };
    const run = async (...templates: object[]) => {
      const { budgeted, errors } = await library.send(
        "budget/dry-run-category-template",
        {
          month: "2026-11",
          categoryId: idOf("x"),
          templates: templates as never,
        },
      );
      return { budgeted, failed: errors.length > 0 };
    };
    const id = idOf("salary");
    const works = { budgeted: 20000, failed: false };
    expect(await run(of("sALARY"))).toEqual(works);
    expect(await run(of(id))).toEqual(works);
    await library.send("category-update", { id, name: "Wages" } as never);
    expect(await run(of("Salary"))).toEqual({ budgeted: 0, failed: true });
    expect(await run(of(id))).toEqual(works);
    // The others of the same category stop with it.
    expect(await run(fixed)).toEqual({ budgeted: 3000, failed: false });
    expect(await run(fixed, of("Salary"))).toEqual({
      budgeted: 0,
      failed: true,
    });
    await library.send("category-update", { id, name: "Salary" } as never);
  }));
