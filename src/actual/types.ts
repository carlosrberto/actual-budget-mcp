// The adapter's interface: what the rest of the server may know about
// Actual. Plain data only, so that phase 4 can put a worker process
// behind the same interface and send these values over IPC.
//
// Nothing here imports @actual-app/api.

/**
 * One person's Actual credential: an Actual server API key (`actual_`
 * followed by 43 base64url characters), made while signed in as that
 * person and scoped by the server to the budgets chosen when it was
 * made. The server checks the scope on every request that takes a key,
 * so a key can't reach another budget even if this code asked it to.
 *
 * There is no password credential (decision 0005): in Actual's
 * password mode the password opens every budget on the server.
 */
export interface ActualCredential {
  readonly kind: "api-key";
  readonly key: string;
}

/** Where one person's budget is and how to reach it. */
export interface ActualConnection {
  /** The Actual server's base URL, `http:` or `https:`, no user info. */
  readonly serverUrl: string;
  readonly credential: ActualCredential;
  /** The budget's sync id (Settings, Advanced, in Actual's app). */
  readonly syncId: string;
  /** Only for a budget with end-to-end encryption. */
  readonly encryptionPassword?: string;
}

/**
 * An account as the budget stores it. `balance` is integer cents (the
 * budget's minor unit), computed as Actual's own app computes an
 * account's balance (`accountBalance` in its web build, 26.12.0): the
 * sum over every transaction of the account, whatever its date, split
 * children left out (a split counts as its parent's amount, which is
 * what differs when the children don't add up to it).
 */
export interface Account {
  readonly id: string;
  readonly name: string;
  readonly offBudget: boolean;
  readonly closed: boolean;
  readonly balance: number;
}

/**
 * The account totals Actual's app shows (`bindings.ts` in its web
 * build, 26.12.0), integer cents: the first three in its sidebar, the
 * closed one on its mobile accounts page (the sidebar's "Closed
 * accounts" is a heading with no balance). Each one is the app's own
 * query, which, unlike an account's balance, reads splits inlined: a
 * split counts as its children. So a total differs from the sum of the
 * balances by exactly the splits whose children don't add up to their
 * parent.
 */
export interface AccountTotals {
  /** Every open account ("All accounts"). */
  readonly all: number;
  /** Open, on-budget accounts ("On budget"). */
  readonly onBudget: number;
  /** Open, off-budget accounts ("Off budget"). */
  readonly offBudget: number;
  /** Closed accounts (`closedAccountBalance`, on the mobile accounts page). */
  readonly closed: number;
}

/** The number formats Actual offers (Settings, Formatting). */
export type NumberFormat =
  "comma-dot" | "dot-comma" | "space-comma" | "apostrophe-dot" | "comma-dot-in";

/**
 * How the budget writes amounts, from its synced preferences, as
 * Actual's app reads them (`useFormat` in its web build, 26.12.0).
 */
export interface BudgetFormat {
  readonly currency: {
    /** ISO 4217, or `""` when the budget has none set. */
    readonly code: string;
    /** As Actual writes it (`""` for none); not always Intl's. */
    readonly symbol: string;
    /**
     * Digits the app shows after the separator. Amounts are stored as
     * hundredths of the unit whatever this is: 0 for the yen.
     */
    readonly decimalPlaces: number;
  };
  readonly numberFormat: NumberFormat;
  /** Amounts are shown with no decimals. */
  readonly hideFraction: boolean;
  readonly symbolPosition: "before" | "after";
  /** A narrow no-break space between the amount and the symbol. */
  readonly spaceBetweenAmountAndSymbol: boolean;
}

/**
 * A transaction row, with splits inlined: a split purchase appears as
 * its children (each with `parentId` set) and never as its parent, so
 * summing rows never counts the same money twice. Amounts are integer
 * cents; dates are `YYYY-MM-DD`.
 */
export interface Transaction {
  readonly id: string;
  readonly accountId: string;
  readonly date: string;
  readonly amount: number;
  readonly payeeId: string | null;
  readonly categoryId: string | null;
  readonly notes: string | null;
  /** The other side of a transfer, in the other account. */
  readonly transferId: string | null;
  /** Set on a split child: the split purchase it belongs to. */
  readonly parentId: string | null;
  readonly cleared: boolean;
  readonly reconciled: boolean;
  /** The row Actual made for an account's starting balance. */
  readonly startingBalance: boolean;
}

/**
 * Which transactions to read. Both dates are inclusive, and must be
 * real calendar dates. An `accountId` the budget doesn't have is an
 * error (`not-found`), never an empty list.
 */
export interface TransactionRange {
  readonly accountId?: string;
  readonly start: string;
  readonly end: string;
}

/**
 * An open budget, read from a private local copy. Reads only: opening,
 * reading and closing send nothing back to the server (decision 0004).
 */
export interface BudgetReader {
  accounts(): Promise<readonly Account[]>;
  accountTotals(): Promise<AccountTotals>;
  format(): Promise<BudgetFormat>;
  transactions(range: TransactionRange): Promise<readonly Transaction[]>;
  /** Closes the budget and removes its local copy. */
  close(): Promise<void>;
}

/**
 * One person's budget, bound to that person's connection when it is
 * made. `open` downloads the budget, with every change synced to the
 * server so far, and opens it; at most one reader is open at a time.
 * The adapter's own source refuses a second (`already-open`); the
 * server's, over workers, makes it wait its turn (src/principals/).
 */
export interface BudgetSource {
  open(): Promise<BudgetReader>;
  /**
   * Ends the source for good, at once, for a process about to exit: the
   * local copy of an open in progress or open now is removed, even mid-
   * read (that read then fails), and a later `open` is refused.
   * Synchronous, so nothing runs between it and the exit.
   */
  dispose(): void;
}
