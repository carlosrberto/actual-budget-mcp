// Every tool, on user D's tracking budget with its schedules, due and
// missed ones too (see write-nothing.ts).

import { USER_D_TODAY } from "../seed/user-d.js";
import { context } from "./helpers.js";
import { itWritesNothing } from "./write-nothing.js";

itWritesNothing(context().userD, USER_D_TODAY, {
  get_category_trend: { category: "Food", start: "2026-09", end: "2026-11" },
  get_account_reconciliation: { account: "Main" },
  get_statement_comparison: {
    account: "Main",
    lines: [{ date: "2026-10-05", amount: "-5.00" }],
  },
});
