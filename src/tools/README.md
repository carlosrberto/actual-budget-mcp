# tools

The MCP tools, read-only. A tool is a module with a `ToolSpec`
(`types.ts`): its name, description, Zod input and output schemas, its
hints, and `run`, which reads the budget through `BudgetAccess` and
returns plain data. It knows nothing about MCP, auth or people.

- A new tool is a new module built with `defineTool`, added to `TOOLS`
  in `index.ts`: nothing else changes.
- Input is `z.strictObject`: an unknown argument is an error, never
  ignored.
- What a tool throws becomes a `ToolFailure` (`define-tool.ts`): an
  adapter error keeps its code and fixed message, anything else is one
  generic failure.
- Amounts are integer cents until the answer, which gives each as
  `{ cents, formatted }` (`money.ts`), written as Actual's app writes
  it in the budget's currency.
- Build the answer in a plain function over what the adapter read
  (`describeAccounts`), tested without Actual.
- `BudgetAccess` (`budget-access.ts`) opens the budget for one read
  and closes it, over a `BudgetSource`: in the server, the person's
  workers (`src/principals/`), which also make a person's reads take
  turns, whoever asks.
