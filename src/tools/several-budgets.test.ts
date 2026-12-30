// The tools of someone with several budgets. The rules every tool must
// follow are checked over the whole registry, so a new tool is held to them
// without editing this file; the rest is with two small fakes.

import { describe, expect, it } from "vitest";
import * as z from "zod";
import { changesThrough } from "../actual/change-kinds/index.js";
import { ActualError } from "../actual/errors.js";
import type { BudgetEditor } from "../actual/index.js";
import { silentLog } from "../log/index.js";
import { changeArgsOf } from "../testing/change-args.js";
import { fakeBudgetToChange } from "../testing/change-tool.js";
import { SCHEDULE_ID } from "../testing/schedules.js";
import { defineTool, READS_ONLY } from "./define-tool.js";
import { CHANGE_TOOLS, TOOLS, toolsFor } from "./index.js";
import { type BudgetTools, toolsOfSeveral } from "./several-budgets.js";
import { type Tool, ToolFailure } from "./types.js";
import { createUsedKeys } from "./used-keys.js";

/** An adapter that refuses every change: then nothing was sent. */
const REFUSING = changesThrough(() =>
  Promise.reject(new ActualError("not-found")),
);
const NOT_OPENED = () => Promise.reject(new Error("not opened"));
const CONTEXT = { budget: { read: NOT_OPENED }, today: () => "2026-12-28" };
const WITH_CHANGES = toolsFor({
  budget: { read: NOT_OPENED, edit: NOT_OPENED },
  log: silentLog,
});

const budget = (
  name: string,
  tools: readonly Tool[],
  writes = false,
): BudgetTools => ({
  id: `b-${name.toLowerCase()}`,
  name,
  writes,
  tools,
  context: CONTEXT,
});

const several = (...budgets: BudgetTools[]) =>
  toolsOfSeveral(budgets, createUsedKeys());

function toolIn(tools: readonly Tool[], name: string): Tool {
  const tool = tools.find((one) => one.name === name);
  if (tool === undefined) throw new Error(`no ${name}`);
  return tool;
}

/** As the transport calls it: what its schema refuses doesn't run. */
const call = async (tool: Tool, args: unknown) =>
  tool.output.parse(await tool.run(tool.input.parse(args), CONTEXT));

const failureOf = async (running: Promise<unknown>) => {
  const thrown = await running.then(
    () => undefined,
    (error: unknown) => error,
  );
  if (!(thrown instanceof ToolFailure)) throw new Error("not refused");
  return thrown;
};

describe("every tool of the registry, for someone with two budgets", () => {
  const tools = several(
    budget("Home", WITH_CHANGES, true),
    budget("Shop", TOOLS),
  );

  it("is there once, after list_budgets", () => {
    expect(tools.map(({ name }) => name)).toEqual([
      "list_budgets",
      ...WITH_CHANGES.map(({ name }) => name),
    ]);
  });

  it.each(WITH_CHANGES.map((tool) => [tool.name, tool] as const))(
    "%s takes and answers a budget, and is otherwise as it was",
    (name, before) => {
      const { input, output, description, title, hints } = toolIn(tools, name);
      expect({ description, title, hints }).toEqual({
        description: before.description,
        title: before.title,
        hints: before.hints,
      });
      const shapes = [
        [input, before.input, "input"],
        [output, before.output, "output"],
      ] as const;
      for (const [now, then, io] of shapes) {
        const { budget: added, ...rest } = shapeOf(now);
        expect(added).toBeDefined();
        expect(rest).toEqual(shapeOf(then));
        const schema = z.toJSONSchema(now, { io });
        expect(schema.required).toContain("budget");
        expect(schema.additionalProperties).toBe(false);
      }
      const asked = input.safeParse({ notAnArgument: true });
      const paths = asked.error?.issues.map(({ code, path }) =>
        path.length === 0 ? code : path.join("."),
      );
      expect(paths).toContain("budget");
    },
  );
});

/** Home and Shop, each with every change over a fake budget of its own. */
function changing(tool: string, inHome: Partial<BudgetEditor> = {}) {
  const home = fakeBudgetToChange(inHome);
  const shop = fakeBudgetToChange();
  const made = toolIn(
    several(
      budget("Home", toolsFor(home.deps), true),
      budget("Shop", toolsFor(shop.deps), true),
    ),
    tool,
  );
  const args = changeArgsOf(tool);
  const ask = (name: string) => call(made, { ...args, budget: name });
  return { ask, home, shop };
}

const lost = () => Promise.reject(new Error("the worker is gone"));

describe("every tool that changes the budget", () => {
  const CHANGES = WITH_CHANGES.filter(({ hints }) => !hints.readOnlyHint);
  const each = it.each(CHANGES.map((tool) => [tool.name, tool] as const));

  it("is one of them", () => {
    expect(CHANGES).toHaveLength(CHANGE_TOOLS.length);
  });

  each("%s says how a repeat of it is safe, truly", (name, tool) => {
    const { repeat } = tool;
    const { required = [] } = z.toJSONSchema(tool.input, { io: "input" });
    if (repeat?.by === "request-key") {
      const { requestKey, ...rest } = changeArgsOf(name);
      expect(repeat.key(tool.input.parse({ ...rest, requestKey }))).toBe(
        requestKey,
      );
      expect(tool.input.safeParse(rest).success).toBe(false);
      return;
    }
    if (repeat?.by === "own-name") {
      expect(tool.hints.destructiveHint).toBe(false);
      expect(shapeOf(tool.input)).not.toHaveProperty("requestKey");
      expect(repeat.names.length).toBeGreaterThan(0);
      expect(required).toEqual(expect.arrayContaining([...repeat.names]));
      return;
    }
    // It replaces or removes what the call says is there. One that only adds
    // has nothing to expect, unless what it adds to is saved whole, and has
    // no ids for a key to make (decision 0046).
    expect(tool.hints.destructiveHint).toBe(
      name !== "create_budget_automation",
    );
    expect(shapeOf(tool.input)).not.toHaveProperty("requestKey");
    expect(repeat?.states.length).toBeGreaterThan(0);
    expect(required).toEqual(
      expect.arrayContaining([...(repeat?.states ?? [])]),
    );
  });

  // What makes a repeat safe is that the ids come from the key alone: the
  // same key makes the same ones, and another key none of them.
  each("%s makes the ids it adds from its request key", async (name, tool) => {
    if (tool.repeat?.by !== "request-key") return;
    const idsWith = async (requestKey: string) => {
      const budget = fakeBudgetToChange();
      const made = toolIn(toolsFor(budget.deps), name);
      await call(made, { ...changeArgsOf(name), requestKey });
      return (
        budget.logged
          .flatMap(({ ids = [] }) => ids)
          // The schedule a payment pays was there already.
          .filter((id) => id !== SCHEDULE_ID)
      );
    };
    const first = await idsWith("one-key-for-it");
    expect(first.length).toBeGreaterThan(0);
    expect(await idsWith("one-key-for-it")).toEqual(first);
    const other = await idsWith("another-key-for-it");
    expect(other).toHaveLength(first.length);
    expect(other.filter((id) => first.includes(id))).toEqual([]);
  });

  each(
    "%s, repeated in the other budget, has its key refused",
    async (name, tool) => {
      const { ask, shop } = changing(name);
      await ask("Home");
      if (tool.repeat?.by !== "request-key") return;
      expect((await failureOf(ask("Shop"))).code).toBe("request-key-used");
      expect(shop.opened()).toBe(0);
      await ask("Home");
    },
  );

  each(
    "%s, failing after its change, says so and keeps its key",
    async (name, tool) => {
      // Only once it is made: one may open the budget before, to work it out.
      const { ask, home, shop } = changing(name, {
        close: async () => {
          if (home.logged.length > 0) await lost();
        },
      });
      const failure = await failureOf(ask("Home"));
      expect(home.logged).toContainEqual(
        expect.objectContaining({ event: "write", tool: name, outcome: "ok" }),
      );
      expect(failure.code).toBe("write-unconfirmed");
      if (tool.repeat?.by !== "request-key") return;
      expect((await failureOf(ask("Shop"))).code).toBe("request-key-used");
      expect(shop.opened()).toBe(0);
    },
  );

  each(
    "%s, refused before its change, can go to the other budget",
    async (name) => {
      const { ask, home, shop } = changing(name, REFUSING);
      expect((await failureOf(ask("Home"))).code).not.toBe("write-unconfirmed");
      expect(home.logged).toEqual([]);
      await ask("Shop");
      expect(shop.logged).toHaveLength(1);
    },
  );
});

it("refuses to wrap a tool that changes a budget and doesn't say its repeat", () => {
  const hints = { ...READS_ONLY, readOnlyHint: false };
  expect(() => several(budget("Home", [echo("", { hints })]))).toThrow(
    "must say its repeat",
  );
});

const shapeOf = (schema: z.ZodType) =>
  (schema as z.ZodObject<Record<string, z.ZodType>>).shape;

/** A tool that answers what it was asked, and where. */
const echo = (where: string, more: Partial<Tool> = {}): Tool => ({
  ...defineTool({
    name: "get_echo",
    title: "Echo",
    description: "Says what it was asked.",
    input: z.strictObject({
      n: z.int().default(1),
    }),
    output: z.strictObject({ asked: z.string(), where: z.string() }),
    hints: READS_ONLY,
    run: async (asked) => ({ asked: JSON.stringify(asked), where }),
  }),
  ...more,
});

describe("a call", () => {
  const tools = several(
    budget("Home", [echo("home")]),
    budget("Shop", [echo("shop")]),
  );
  const tool = toolIn(tools, "get_echo");

  it("runs in the budget it names, which the answer says and the tool isn't told", async () => {
    expect(await call(tool, { budget: "Shop", n: 2 })).toEqual({
      budget: "Shop",
      asked: '{"n":2}',
      where: "shop",
    });
    expect(await call(tool, { budget: "Home" })).toMatchObject({
      budget: "Home",
      where: "home",
    });
  });

  it("tells the log the budget's id, not its name", () => {
    expect(tool.budgetId?.({ budget: "Shop" })).toBe("b-shop");
  });

  it.each([{}, { budget: "Old Name" }, { budget: "shop" }, { budget: 1 }])(
    "with %j is refused with the names there are",
    async (args) => {
      const refused = tool.input.safeParse(args);
      expect(refused.error?.issues.map(({ message }) => message)).toEqual([
        'Say which budget, by its exact name: "Home", "Shop". If the person didn\'t say which, ask.',
      ]);
      // Nor does it run for whoever didn't ask the schema.
      const { code, message } = await failureOf(tool.run(args, CONTEXT));
      expect(code).toBe("unknown-budget");
      expect(message).toContain('"Home", "Shop"');
    },
  );

  it("that fails says in which budget, with the tool's own code", async () => {
    const breaks = (thrown: Error) =>
      toolIn(
        several(
          budget("Home", [echo("home")]),
          budget("Shop", [echo("", { run: () => Promise.reject(thrown) })]),
        ),
        "get_echo",
      ).run({ budget: "Shop" }, CONTEXT);
    expect(
      await failureOf(breaks(new ActualError("network-failure"))),
    ).toMatchObject({
      code: "network-failure",
      message: 'The Actual server could not be reached. (Budget: "Shop".)',
    });
    const { message } = await failureOf(breaks(new ActualError("busy")));
    expect(message).toContain("All the person's budgets are read one at a");
    const unforeseen = await failureOf(breaks(new Error("a secret")));
    expect(unforeseen.code).toBe("internal-error");
    expect(unforeseen.message).not.toContain("secret");
  });

  it("finds a budget by the same letters, put together differently", async () => {
    const named = toolIn(
      several(budget("Caf\u00e9", [echo("cafe")]), budget("Shop", [])),
      "get_echo",
    );
    expect(await call(named, { budget: "Cafe\u0301" })).toEqual({
      budget: "Caf\u00e9",
      asked: '{"n":1}',
      where: "cafe",
    });
  });

  it("has its key checked whatever the tool calls it, once for all it adds", async () => {
    const adds: Partial<Tool> = {
      name: "create_echoes",
      input: z.strictObject({ statement: z.string(), rows: z.array(z.int()) }),
      output: z.strictObject({ asked: z.string(), where: z.string() }),
      repeat: {
        by: "request-key",
        key: (input) => (input as { statement: string }).statement,
      },
    };
    const adding = toolIn(
      several(
        budget("Home", [echo("home", adds)], true),
        budget("Shop", [echo("shop", adds)], true),
      ),
      "create_echoes",
    );
    const args = { statement: "a-key-for-this-one", rows: [1, 2, 3] };
    await call(adding, { ...args, budget: "Home" });
    const again = await failureOf(call(adding, { ...args, budget: "Shop" }));
    expect(again.code).toBe("request-key-used");
    expect(await call(adding, { ...args, budget: "Home" })).toMatchObject({
      where: "home",
    });
  });
});

describe("a tool that only one budget has", () => {
  const changes = { ...echo("shop"), name: "update_echo" };

  it.each([
    ["first", [budget("Shop", [changes], true), budget("Home", [])]],
    ["last", [budget("Home", []), budget("Shop", [changes], true)]],
  ])("is refused for the other, that one being %s", async (_, budgets) => {
    const tool = toolIn(several(...budgets), "update_echo");
    const { code, message } = await failureOf(call(tool, { budget: "Home" }));
    expect(code).toBe("writes-off");
    expect(message).toContain("Home");
    expect(await call(tool, { budget: "Shop" })).toMatchObject({
      where: "shop",
    });
  });

  it("isn't there when no budget has it", () => {
    const tools = several(budget("Home", TOOLS), budget("Shop", TOOLS));
    expect(tools.every(({ hints }) => hints.readOnlyHint)).toBe(true);
  });
});

it("refuses to wrap a tool that has a budget field of its own", () => {
  const own = echo("", { input: z.strictObject({ budget: z.string() }) });
  expect(() => several(budget("Home", [own]), budget("Shop", [own]))).toThrow(
    'without "budget"',
  );
});

it("list_budgets gives the names, and which can be changed", async () => {
  const [list] = several(budget("Home", [], true), budget("Shop", []));
  if (list === undefined) throw new Error("no list_budgets");
  expect(list.budgetId).toBeUndefined();
  expect(await call(list, {})).toEqual({
    budgets: [
      { name: "Home", canChange: true },
      { name: "Shop", canChange: false },
    ],
  });
});
