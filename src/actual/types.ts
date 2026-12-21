// The adapter's interface: what the rest of the server may know about
// Actual. Plain data only, so that phase 4 can put a worker process
// behind the same interface and send these values over IPC.
//
// Nothing here imports @actual-app/api.

/**
 * One person's Actual credential.
 *
 * - `api-key`: an Actual server API key (`actual_` followed by 43
 *   base64url characters), made while signed in as that person and
 *   scoped by the server to the budgets chosen when it was made. The
 *   server checks the scope on every sync request, so a key can't
 *   reach another budget even if this code asked it to.
 * - `password`: the server's password login. Each open signs in, and
 *   each close signs out again, which ends that server session.
 */
export type ActualCredential =
  | { readonly kind: "api-key"; readonly key: string }
  | { readonly kind: "password"; readonly password: string };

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
 * budget's minor unit), summed over every transaction of the account,
 * whatever its date, with split parents left out (their children carry
 * the amounts).
 */
export interface Account {
  readonly id: string;
  readonly name: string;
  readonly offBudget: boolean;
  readonly closed: boolean;
  readonly balance: number;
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

/** Which transactions to read. Both dates are inclusive. */
export interface TransactionRange {
  readonly accountId?: string;
  readonly start: string;
  readonly end: string;
}

/** An open budget. Reads only. */
export interface BudgetReader {
  accounts(): Promise<readonly Account[]>;
  transactions(range: TransactionRange): Promise<readonly Transaction[]>;
  /** Closes the budget and removes its local copy. */
  close(): Promise<void>;
}

/**
 * One person's budget, bound to that person's connection when it is
 * made. `open` downloads the budget and opens it; at most one reader is
 * open at a time.
 */
export interface BudgetSource {
  open(): Promise<BudgetReader>;
}
