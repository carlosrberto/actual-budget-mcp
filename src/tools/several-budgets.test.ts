// The tools of someone with several budgets. The rules every tool must
// follow are checked over the whole registry, so a new tool is held to them
// without editing this file; the rest is with two small fakes.

import { describe, expect, it } from "vitest";
import * as z from "zod";
import { ActualError } from "../actual/errors.js";
import { silentLog } from "../log/index.js";
import { defineTool, READS_ONLY } from "./define-tool.js";
import { TOOLS, toolsFor } from "./index.js";
import { type BudgetTools, toolsOfSeveral } from "./several-budgets.js";
import { type Tool, ToolFailure } from "./types.js";
import { createUsedKeys } from "./used-keys.js";

const NOT_OPENED = () => Promise.reject(new Error("not opened"));
const CONTEXT = { budget: { read: NOT_OPENED }, today: () => "2026-12-28" };
const WITH_CHANGES = toolsFor({ budget: { edit: NOT_OPENED }, log: silentLog });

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

  it.each(
    WITH_CHANGES.filter(({ name }) => name.startsWith("create_")).map(
      (tool) => [tool.name, tool] as const,
    ),
  )("%s takes its key as requestKey, where a repeat is noticed", (_, tool) => {
    expect(shapeOf(tool.input)).toHaveProperty("requestKey");
  });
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
      requestKey: z.string().optional(),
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

  it("with the key of another budget's is refused before it runs", async () => {
    const requestKey = "a-key-for-this-one";
    await call(tool, { budget: "Home", requestKey });
    const again = await failureOf(call(tool, { budget: "Shop", requestKey }));
    expect(again.code).toBe("request-key-used");
    expect(await call(tool, { budget: "Home", requestKey })).toMatchObject({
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
