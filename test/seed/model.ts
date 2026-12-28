// A seed budget, described as data. Later phases add cases (see "The
// seed budget" in docs/plans/v1-server.md) by adding fields here and
// rows to budgets.ts; the right answers stay hand-written next to the
// data, never computed by the code that seeds it.
//
// Amounts are integer cents. Dates are YYYY-MM-DD: all in the
// past, or years ahead, so nothing depends on the day the tests run.

import type * as api from "@actual-app/api";

export interface SeedCategory {
  readonly key: string;
  readonly name: string;
  readonly hidden?: true;
  /** An income category, though its group is a spending one. */
  readonly isIncome?: true;
}

export interface SeedGroup {
  readonly name: string;
  /**
   * Put the categories in the budget's existing income group instead of
   * a new group (the budget starts with one, named "Income").
   */
  readonly income?: true;
  readonly hidden?: true;
  readonly categories: readonly SeedCategory[];
}

export interface SeedAccount {
  readonly key: string;
  readonly name: string;
  readonly offBudget?: true;
  /** Made with the account, then moved to `date` (Actual dates it today). */
  readonly startingBalance: { readonly amount: number; readonly date: string };
  /** Closed after every transaction is in; its balance must be zero by then. */
  readonly closeAtEnd?: true;
  /** Deleted after every transaction is in, which deletes its rows too. */
  readonly deleteAtEnd?: true;
}

export interface SeedSplit {
  readonly amount: number;
  /** Uncategorized without one. */
  readonly category?: string;
  readonly notes?: string;
}

export interface SeedTransaction {
  readonly account: string;
  readonly date: string;
  readonly amount: number;
  /** A payee by name, made if new. Not with `transferTo`. */
  readonly payee?: string;
  readonly category?: string;
  readonly notes?: string;
  /**
   * The other account of a transfer. The row is added with
   * `runTransfers: true`, so Actual makes the other side itself.
   */
  readonly transferTo?: string;
  /** The date of the transfer's other side, when it arrives later. */
  readonly arrivesOn?: string;
  /** The schedule it pays, by name. */
  readonly schedule?: string;
  readonly splits?: readonly SeedSplit[];
  /** Actual's default is cleared. */
  readonly cleared?: false;
  /** Marked reconciled after it is added. */
  readonly reconciled?: true;
  /**
   * Added after the budget was uploaded, through a normal sync, so it
   * is a sync message on the server rather than part of the file: the
   * way most of a real budget's changes are stored.
   */
  readonly afterUpload?: true;
  /**
   * Added after the account is closed (`closeAtEnd`), which Actual's
   * API allows: a closed account can then hold money, so leaving
   * closed accounts out of a total changes it.
   */
  readonly afterClose?: true;
}

/**
 * A schedule that posts its transaction automatically, due on the day
 * the tests run. Opening the budget must not post it (decision 0004).
 */
export interface SeedDueSchedule {
  readonly name: string;
  readonly account: string;
  /** A payee by name, made if new. Not with `transferTo`. */
  readonly payee?: string;
  readonly transferTo?: string;
  readonly amount: number;
}

/** Any other schedule. Its first date is far off, so nothing posts it. */
export interface SeedSchedule {
  readonly name: string;
  readonly account: string;
  /** A payee by name, made if new. Not with `transferTo`. */
  readonly payee?: string;
  readonly transferTo?: string;
  readonly amount: number | { readonly num1: number; readonly num2: number };
  readonly amountOp: "is" | "isapprox" | "isbetween";
  /** A day, or a recurrence as Actual stores it (`RecurConfig`). */
  readonly date: Parameters<typeof api.createSchedule>[0]["date"];
  readonly completed?: true;
  /** Actual adds its transactions by itself. */
  readonly posts?: true;
}

/** What an action sets: as it is, or an id by the seed's key or a name. */
export type SeedRuleValue =
  | string
  | number
  | boolean
  | { readonly category: string }
  | { readonly account: string }
  | { readonly payee: string }
  | { readonly payeeOfAccount: string };

/** A rule for a payee's rows, its actions as Actual stores them. */
export interface SeedRule {
  readonly payee: string;
  /** Run before the others. */
  readonly pre?: true;
  readonly actions: readonly {
    readonly op: string;
    readonly field?: string;
    readonly value?: SeedRuleValue;
    readonly options?: object;
  }[];
}

/** A category's amount for a month, on Actual's budget page. */
export interface SeedBudgeted {
  readonly month: string;
  readonly category: string;
  readonly amount: number;
}

export interface SeedBudget {
  /** The budget's name in Actual; unique per seeded server. */
  readonly name: string;
  readonly groups: readonly SeedGroup[];
  readonly accounts: readonly SeedAccount[];
  readonly transactions: readonly SeedTransaction[];
  readonly dueSchedules?: readonly SeedDueSchedule[];
  readonly schedules?: readonly SeedSchedule[];
  readonly budgeted?: readonly SeedBudgeted[];
  /** Rules, as Actual makes them: the category a payee's rows get. */
  readonly payeeRules?: readonly {
    readonly payee: string;
    readonly category: string;
  }[];
  /** Rules that do anything else. */
  readonly rules?: readonly SeedRule[];
  /** Rules that split a payee's rows in two, half to each category. */
  readonly splitRules?: readonly {
    readonly payee: string;
    readonly categories: readonly [string, string];
  }[];
  /** Overspending stays with the category, from `month` on. */
  readonly rollsOver?: readonly {
    readonly month: string;
    readonly category: string;
  }[];
  /** An income category whose income is for the next month, from `month` on. */
  readonly incomeRollsOver?: readonly {
    readonly month: string;
    readonly category: string;
  }[];
  /** Money held by hand in a month for the next one. */
  readonly held?: readonly {
    readonly month: string;
    readonly amount: number;
  }[];
  /**
   * Add plain rows in one call: thousands of them one at a time would
   * take minutes.
   */
  readonly inBulk?: true;
  /**
   * Synced preferences (Settings, in Actual's app), by id: how the
   * budget writes amounts, e.g. `defaultCurrencyCode`.
   */
  readonly prefs?: Readonly<Record<string, string>>;
  /**
   * Turn on end-to-end encryption, with a password made by the setup
   * for the run (never a fixture).
   */
  readonly encrypted?: true;
  /**
   * Renamed after the upload, through a normal sync: every later
   * download then gets a `prefs` message, which Actual's library applies
   * with a `metadata.json` write nobody waits for (decision 0010).
   */
  readonly renamedAfterUpload?: string;
  /**
   * Uploaded again, before any change after the upload, with its
   * `lastUploaded` pref long past: the file on the server then says so
   * in its `metadata.json`, the date Actual's library checks before
   * uploading a budget it loads (`possiblyUpload`, decision 0004).
   */
  readonly uploadedLongAgo?: true;
}

/** What the seed made on the server, by key. */
export interface SeededBudget {
  readonly syncId: string;
  readonly cloudFileId: string;
  readonly accountIds: Readonly<Record<string, string>>;
  readonly categoryIds: Readonly<Record<string, string>>;
  /** Payees by name, as the seed made them (transfer payees left out). */
  readonly payeeIds: Readonly<Record<string, string>>;
}
