// A seed budget, described as data. Later phases add cases (see "The
// seed budget" in docs/plans/v1-server.md) by adding fields here and
// rows to budgets.ts; the right answers stay hand-written next to the
// data, never computed by the code that seeds it.
//
// Amounts are integer cents. Dates are YYYY-MM-DD and all in the past,
// so nothing depends on the day the tests run.

export interface SeedCategory {
  readonly key: string;
  readonly name: string;
}

export interface SeedGroup {
  readonly name: string;
  /**
   * Put the categories in the budget's existing income group instead of
   * a new group (the budget starts with one, named "Income").
   */
  readonly income?: true;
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
}

export interface SeedSplit {
  readonly amount: number;
  readonly category: string;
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
  readonly splits?: readonly SeedSplit[];
  readonly cleared?: boolean;
}

export interface SeedBudget {
  /** The budget's name in Actual; unique per seeded server. */
  readonly name: string;
  readonly groups: readonly SeedGroup[];
  readonly accounts: readonly SeedAccount[];
  readonly transactions: readonly SeedTransaction[];
}

/** What the seed made on the server, by key. */
export interface SeededBudget {
  readonly syncId: string;
  readonly cloudFileId: string;
  readonly accountIds: Readonly<Record<string, string>>;
  readonly categoryIds: Readonly<Record<string, string>>;
}
