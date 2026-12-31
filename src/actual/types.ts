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

/** A credential and its server, before any budget is chosen. */
export interface KeyConnection {
  /** The Actual server's base URL, `http:` or `https:`, no user info. */
  readonly serverUrl: string;
  readonly credential: ActualCredential;
}

/** A budget a credential opens, as the server lists it. */
export interface ListedBudget {
  readonly syncId: string;
  /** As its owner named it; may be empty. */
  readonly name: string;
  /** Whether it needs an encryption password too. */
  readonly encrypted: boolean;
}

/** The budgets one credential opens, asked for once. */
export interface BudgetList {
  list(): Promise<readonly ListedBudget[]>;
  /** Removes what it has on disk at once, for a process about to exit. */
  dispose(): void;
}

/** Where one person's budget is and how to reach it. */
export interface ActualConnection extends KeyConnection {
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
 * A transaction row. A read of several gives a split purchase as its
 * children (each with `parentId` set) or, when asked for `whole` ones,
 * as its parent, with `isSplit`; never as both, so summing rows never
 * counts the same money twice. Amounts are integer cents; dates are
 * `YYYY-MM-DD`.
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
  /** The other account, when the payee is an account: a transfer. */
  readonly transferAccountId: string | null;
  /** Set on a split child: the split purchase it belongs to. */
  readonly parentId: string | null;
  /** The notes of the split purchase a child belongs to. */
  readonly parentNotes: string | null;
  /** The whole's own amount, as stored: its parts may not add up to it. */
  readonly parentAmount: number | null;
  readonly cleared: boolean;
  readonly reconciled: boolean;
  /** The row Actual made for an account's starting balance. */
  readonly startingBalance: boolean;
  /** The whole of a split, read as one row: its parts are apart. */
  readonly isSplit: boolean;
  /**
   * The schedule it is linked to as a payment; of a part, the one its whole
   * is. One deleted since is none.
   */
  readonly schedule: ScheduleRef | null;
}

/**
 * Which transactions to read. Both dates are inclusive, and must be
 * real calendar dates; without one, there is no limit on that side. An
 * `accountId` or a `categoryId` the budget doesn't have is an error
 * (`not-found`), never an empty list. A split is its parts, unless
 * `whole` asks for it as one row, which has no category.
 */
export interface TransactionRange {
  readonly accountId?: string;
  readonly categoryId?: string;
  readonly start?: string;
  readonly end?: string;
  readonly whole?: true;
}

/** A category. Being income is its own flag, not its group's. */
export interface Category {
  readonly id: string;
  readonly name: string;
  readonly income: boolean;
  /** Its own flag: a category in a hidden group may not be hidden itself. */
  readonly hidden: boolean;
}

/** A category group, in the app's order, with its categories in theirs. */
export interface CategoryGroup extends Category {
  readonly categories: readonly Category[];
}

/** A category that was deleted, for a repeat of that to find. */
export interface DeletedCategory {
  readonly id: string;
  readonly name: string;
  readonly groupId: string | null;
}

/** A category group that was deleted, for a repeat of that to find. */
export interface DeletedCategoryGroup {
  readonly id: string;
  readonly name: string;
}

/** A payee; one with a `transferAccountId` stands for that account. */
export interface Payee {
  readonly id: string;
  readonly name: string;
  readonly transferAccountId: string | null;
}

/** One line of a budget month, integer cents. */
export interface BudgetMonthAmounts {
  /** Null where Actual keeps no budget: income in an envelope budget. */
  readonly budgeted: number | null;
  /** What came in (positive) or went out (negative), refunds netted. */
  readonly activity: number;
  /** Null where Actual keeps no balance: income in an envelope budget. */
  readonly balance: number | null;
}

export interface BudgetMonthCategory extends Category, BudgetMonthAmounts {
  /** A negative balance stays with the category next month. */
  readonly rollsOverOverspending: boolean;
}

export interface BudgetMonthGroup extends Category, BudgetMonthAmounts {
  readonly categories: readonly BudgetMonthCategory[];
}

interface BudgetMonthTotals {
  /** `YYYY-MM`. */
  readonly month: string;
  readonly income: number;
  /** Assigned to spending categories: positive. */
  readonly budgeted: number;
  /** The spending groups' activity: negative when money went out. */
  readonly spent: number;
  readonly balance: number;
  readonly groups: readonly BudgetMonthGroup[];
}

/**
 * A month of the budget, as Actual's budget page shows it, integer
 * cents. `toBudget` is `fromLastMonth + income + lastMonthOverspent -
 * budgeted - heldForNextMonth`.
 */
export interface EnvelopeMonth extends BudgetMonthTotals {
  readonly type: "envelope";
  readonly toBudget: number;
  readonly fromLastMonth: number;
  /** Last month's overspending that no category kept: 0 or negative. */
  readonly lastMonthOverspent: number;
  readonly heldForNextMonth: number;
}

export interface TrackingMonth extends BudgetMonthTotals {
  readonly type: "tracking";
  readonly budgetedIncome: number;
}

export type BudgetMonth = EnvelopeMonth | TrackingMonth;

/** What a schedule expects to pay: `from` and `to` are equal but for a range. */
export interface ScheduleAmount {
  readonly kind: "exact" | "approximate" | "range";
  readonly from: number;
  readonly to: number;
}

/** How a schedule repeats, as it was set up. */
export interface Recurrence {
  readonly frequency: "daily" | "weekly" | "monthly" | "yearly";
  /** Every this many days, weeks, months or years. */
  readonly interval: number;
  /**
   * For a monthly one set to chosen days: `day` is `"day"` for the nth
   * day of the month, or a weekday (`MO`) for its nth one; -1 is the last.
   */
  readonly on: readonly { readonly day: string; readonly nth: number }[];
  readonly start: string;
  readonly endDate: string | null;
  /** Ends after this many occurrences. */
  readonly endsAfter: number | null;
  readonly weekends: "kept" | "moved-before" | "moved-after";
}

/** When a schedule falls: on one day, or again and again. */
export type ScheduleDates =
  { readonly once: string } | { readonly repeats: Recurrence };

export interface ScheduleOccurrence {
  readonly date: string;
  /** A transaction linked to the schedule pays it, as Actual tells. */
  readonly paid: boolean;
}

/** A schedule as stored; schedule-status.ts tells where it stands on a day. */
export interface Schedule {
  readonly id: string;
  readonly name: string | null;
  readonly payeeId: string | null;
  readonly accountId: string | null;
  readonly amount: ScheduleAmount | null;
  /** The next payment's day as stored: past when missed, or not moved on yet. */
  readonly nextDate: string | null;
  readonly completed: boolean;
  readonly postsAutomatically: boolean;
  /** How early it shows as upcoming, as Actual stores it (schedule-status.ts). */
  readonly upcomingLength: string;
  /** Null for a one-off. */
  readonly recurrence: Recurrence | null;
  /** `nextDate`, however far, and every later day it falls on up to the day asked. */
  readonly occurrences: readonly ScheduleOccurrence[];
  /**
   * The days it fell on in the week before `nextDate`; null when they can't
   * be told.
   */
  readonly weekBefore: readonly string[] | null;
  /** False when Actual can't expand its recurrence: only `nextDate` is known. */
  readonly expanded: boolean;
}

/** What an automation does, by the name Actual's app gives its form. */
export type AutomationKind =
  | "fixed-amount"
  | "save-by-date"
  | "cover-schedule"
  /** A cap and a refill, which Actual stores apart (automation-list.ts). */
  | "refill-up-to"
  | "percent-of-income"
  | "from-history"
  | "balance-cap"
  | "refill-to-cap"
  | "whatever-is-left"
  | "long-term-goal"
  /** One this server doesn't know: a later Actual may have more. */
  | "unknown";

export type AutomationUnit = "day" | "week" | "month" | "year";

/** What an automation that this server can make says, integer cents. */
export type AutomationTerms =
  | {
      readonly kind: "fixed-amount";
      readonly amount: number;
      /** Every this many of `unit`, counted from `starting`. */
      readonly every: number;
      readonly unit: AutomationUnit;
      readonly starting: string;
    }
  | {
      readonly kind: "save-by-date";
      readonly amount: number;
      /** `YYYY-MM`: the month that has it all. */
      readonly month: string;
      /** Null for a target met once. */
      readonly everyMonths: number | null;
    }
  | {
      readonly kind: "cover-schedule";
      readonly scheduleId: string;
      /** All of it in the month it falls, instead of a part each month. */
      readonly whenDue: boolean;
    }
  | {
      readonly kind: "refill-up-to";
      readonly amount: number;
      /**
       * The first day of its first week, when the amount is for each week of
       * the month; null when it is for the month.
       */
      readonly weeksFrom: string | null;
      /** What is left over above the amount stays, and isn't taken out. */
      readonly keepExcess: boolean;
    };

/** One of a category's automations (decision 0046). */
export interface Automation {
  /**
   * Made from what is stored, as Actual gives it none: the same while it
   * stays as it is, and shared by two that are alike.
   */
  readonly id: string;
  readonly kind: AutomationKind;
  /** Null unless `kind` is one made here, with nothing in it but its terms. */
  readonly terms: AutomationTerms | null;
  /** Lower ones are given money first; null for a kind that has none. */
  readonly priority: number | null;
  /** What the person wrote about it. */
  readonly note: string | null;
  /**
   * As Actual stores it, amounts in units of the currency; of a refill, its
   * `limit` and its `refill`.
   */
  readonly stored: Readonly<Record<string, unknown>>;
  /**
   * Its part of what the category would get; null when it can't be told. Of a
   * refill, below 0 when it takes money out.
   */
  readonly amount: number | null;
}

/** Why Actual can't work out a category's automations. */
export type AutomationProblem =
  /** Income of an envelope budget, which nothing is budgeted for. */
  | "income"
  /** What is stored, or a line of the notes, can't be read. */
  | "unreadable"
  /** The schedule of one was deleted, or has no name. */
  | "schedule-missing"
  /** Those that save by a date or cover a schedule must share a priority. */
  | "priorities-differ"
  /** Income's lines in the notes: the library works them out for no caller. */
  | "income-in-notes"
  | "cannot-work-out";

/** A category's automations, and what they would budget in a month. */
export interface CategoryAutomations {
  readonly categoryId: string;
  /**
   * Where Actual takes them from: its automations, or the lines in the
   * category's notes, which are older and Actual's app moves on request.
   */
  readonly source: "automations" | "notes";
  /** In Actual's order; none for `notes`. */
  readonly automations: readonly Automation[];
  /** The lines, for `notes`. */
  readonly noteLines: readonly string[];
  /**
   * As if the category were alone, whatever there is to budget; what it has
   * already when they are all over, as applying them leaves it.
   */
  readonly projected: number | null;
  readonly problem: AutomationProblem | null;
}

/** The automations of a budget, as they stand in one month. */
export interface MonthAutomations {
  /** Whether Actual's app shows them: a feature that is off by default. */
  readonly shownInActual: boolean;
  /** Only the categories that have some, and the one proposed for. */
  readonly categories: readonly CategoryAutomations[];
}

/** An automation that a category would have, to be told what it would do. */
export interface ProposedAutomation {
  readonly categoryId: string;
  readonly terms: AutomationTerms;
}

export interface AutomationsAsked {
  /** `YYYY-MM`; one that the budget has. */
  readonly month: string;
  /** Counted as if it were there, last. Nothing is saved. */
  readonly proposed?: ProposedAutomation;
}

/** An automation to add to a category. */
export interface NewAutomation extends ProposedAutomation {
  /** The ids of those it has, in order: refused if it hasn't these by now. */
  readonly current: readonly string[];
  /** The month to work it out for, and to set the category's goal in. */
  readonly month: string;
}

export interface AutomationRemoval {
  readonly categoryId: string;
  /** One of `current`. */
  readonly automationId: string;
  /** As in `NewAutomation`. */
  readonly current: readonly string[];
  readonly month: string;
}

/** What adding or removing an automation left. */
export interface AutomationsChanged {
  /** False when it was so already: nothing was sent. */
  readonly changed: boolean;
  readonly shownInActual: boolean;
  /** The category as it is now. */
  readonly now: CategoryAutomations;
  /** The one removed; null when it was gone already, or nothing was removed. */
  readonly removed: Automation | null;
}

/** Categories to apply the automations of in a month: all, or none. */
export interface AutomationsApplying {
  readonly month: string;
  readonly categoryIds: readonly string[];
}

/** What applying would leave, worked out by Actual in a copy thrown away. */
export interface AutomationsRehearsed {
  /** The month as it is. */
  readonly before: BudgetMonth;
  /** In the order asked. */
  readonly categories: readonly {
    readonly categoryId: string;
    /** What it would have budgeted. */
    readonly amount: number;
    /** What its automations ask for: more than `amount` when money ran out. */
    readonly projected: number;
  }[];
}

/** Where an account stands against its bank (decision 0035), integer cents. */
export interface AccountReconciliation {
  /** Every cleared transaction, whatever its date; a split by its whole. */
  readonly clearedBalance: number;
  readonly unclearedBalance: number;
  /**
   * Cleared transactions not reconciled yet, which reconciling locks. A
   * split counts as one, however many parts it has.
   */
  readonly toLockCount: number;
  /** An ISO 8601 instant, in UTC; null if it never was. */
  readonly lastReconciled: string | null;
}

/**
 * An open budget, read from a private local copy. Reads only: opening,
 * reading and closing send nothing back to the server (decision 0004).
 */
export interface BudgetReader {
  accounts(): Promise<readonly Account[]>;
  accountTotals(): Promise<AccountTotals>;
  format(): Promise<BudgetFormat>;
  /** Splits as their children; newest first, as the app lists them. */
  transactions(range: TransactionRange): Promise<readonly Transaction[]>;
  /** Every category not deleted, hidden ones too, in the app's order. */
  categoryGroups(): Promise<readonly CategoryGroup[]>;
  deletedCategories(): Promise<readonly DeletedCategory[]>;
  deletedCategoryGroups(): Promise<readonly DeletedCategoryGroup[]>;
  payees(): Promise<readonly Payee[]>;
  /** Those with one of these ids or names, in upper or lower case. */
  deletedPayees(wanted: readonly string[]): Promise<readonly DeletedPayee[]>;
  /** Every rule that Actual can read, in the order it runs them. */
  rules(): Promise<readonly Rule[]>;
  /** The months that have a budget, `YYYY-MM`, oldest first. */
  budgetMonths(): Promise<readonly string[]>;
  /** One of them; any other is `not-found`. */
  budgetMonth(month: string): Promise<BudgetMonth>;
  /** Every schedule, with the days it falls on up to `through`. */
  schedules(through: string): Promise<readonly Schedule[]>;
  /** Every category's automations, and what each would budget in a month. */
  automations(asked: AutomationsAsked): Promise<MonthAutomations>;
  /**
   * What applying the automations of some categories, together, would leave.
   * The last thing asked of an open budget: its copy isn't the budget's any
   * more, so whatever comes after is refused.
   */
  rehearseAutomations(
    asked: AutomationsApplying,
  ): Promise<AutomationsRehearsed>;
  /** Of one account, closed or not; an unknown id is `not-found`. */
  accountReconciliation(accountId: string): Promise<AccountReconciliation>;
  /** Closes the budget and removes its local copy. */
  close(): Promise<void>;
}

/** A transaction to add: its account, payee and category already found. */
export interface NewTransaction {
  /**
   * Made from the request, so that a repeat has the same one and finds
   * the first instead of adding another.
   */
  readonly id: string;
  readonly accountId: string;
  readonly date: string;
  /** Integer cents, negative for money out; never 0. */
  readonly amount: number;
  /** An existing payee, one to make, or none. */
  readonly payee: { readonly id: string } | { readonly newName: string } | null;
  /** Null for a split: its parts have theirs. */
  readonly categoryId: string | null;
  readonly notes: string | null;
  readonly cleared: boolean;
  /** Makes it a split, divided in these; they add up to `amount`. */
  readonly parts?: readonly NewPart[];
  /** The person's rules fill in its category and notes, if null here (decision 0037). */
  readonly fillFromRules?: true;
}

/**
 * Transactions to add to one account, all of them or none, in the order
 * given (decision 0039). Each is plain: no split, and no transfer.
 */
export interface NewTransactions {
  readonly transactions: readonly NewTransaction[];
}

/** A part of a split to add; its account, day and payee are the whole's. */
export interface NewPart {
  /** Made from the request, as the whole's. */
  readonly id: string;
  /** Integer cents, as the whole's; never 0. */
  readonly amount: number;
  readonly categoryId: string;
  readonly notes: string | null;
}

/** Money to move between two accounts: two transactions, linked. */
export interface NewTransfer {
  /** The side the money leaves, and the one it enters: made from the request. */
  readonly fromId: string;
  readonly toId: string;
  readonly fromAccountId: string;
  readonly toAccountId: string;
  readonly date: string;
  /** Integer cents moved: always positive. */
  readonly amount: number;
  /** Only between an account on budget and one off: the on-budget side's. */
  readonly categoryId: string | null;
  readonly notes: string | null;
  readonly cleared: boolean;
}

/** A transaction's category, from what the asker believes it is. */
export interface CategoryChange {
  readonly transactionId: string;
  /** What it replaces: refused if the transaction has another by now. */
  readonly from: string | null;
  readonly to: string | null;
}

/**
 * What a transaction is, in every field a change could lose: said by who
 * asks for one, and compared with the budget (decision 0028).
 */
export type TransactionState = Pick<
  Transaction,
  "accountId" | "date" | "amount" | "payeeId" | "categoryId" | "notes"
>;

/** What a transaction should have; a field left out stays as it is. */
export interface TransactionFields {
  readonly accountId?: string;
  readonly date?: string;
  /** Integer cents, negative for money out; never 0. */
  readonly amount?: number;
  readonly payee?: NewTransaction["payee"];
  readonly notes?: string | null;
}

export interface TransactionUpdate {
  readonly transactionId: string;
  /** Refused if the transaction isn't this by now. */
  readonly current: TransactionState;
  readonly to: TransactionFields;
}

export interface TransactionRemoval {
  readonly transactionId: string;
  /** Refused if the transaction isn't this by now. */
  readonly current: TransactionState;
}

/** A transaction to mark, and what the asker believes it is (decision 0033). */
export interface ClearedTarget {
  /** The whole of a split, never a part. */
  readonly transactionId: string;
  /** Refused if the transaction hasn't this day and amount by now. */
  readonly date: string;
  readonly amount: number;
}

/** Transactions to mark cleared, or uncleared: all of them, or none. */
export interface ClearedChange {
  readonly transactions: readonly ClearedTarget[];
  readonly cleared: boolean;
}

/** An account to reconcile, and what the asker believes of it (decision 0035). */
export interface ReconcileChange {
  readonly accountId: string;
  /** Integer cents, negative for money owed. Refused if the cleared balance isn't this. */
  readonly bankBalance: number;
  /** As `toLockCount` of AccountReconciliation: refused if it isn't so by now. */
  readonly toLockCount: number;
}

/** What reconciling left. */
export interface Reconciled {
  /** False when nothing was left to lock and nothing was sent: a repeat. */
  readonly changed: boolean;
  /** How many it locked, a split as one. */
  readonly lockedCount: number;
  readonly previousLastReconciled: string | null;
  /** Where the account stands now. */
  readonly now: AccountReconciliation;
}

/** What a category is to have budgeted in a month, integer cents. */
export interface BudgetedAmount {
  readonly categoryId: string;
  readonly amount: number;
}

/** Amounts to budget in one month: all of them, or none (decision 0038). */
export interface BudgetedChange {
  /** `YYYY-MM`; one that the budget has. */
  readonly month: string;
  /** Each category once. */
  readonly categories: readonly (BudgetedAmount & {
    /** Refused if it has neither this nor `amount` budgeted by now. */
    readonly current: number;
  })[];
}

/** Part of what is budgeted for one category, to move to another. */
export interface BudgetedMove {
  /** `YYYY-MM`; one that the budget has. */
  readonly month: string;
  readonly fromId: string;
  readonly toId: string;
  /** Integer cents: always positive. */
  readonly amount: number;
  /** What each has budgeted before the move: refused if it isn't so by now. */
  readonly fromBudgeted: number;
  readonly toBudgeted: number;
}

/** What setting or moving budgeted amounts left: the month before and after. */
export interface Budgeted {
  /** False when a repeat found it done already: nothing was sent. */
  readonly changed: boolean;
  readonly before: BudgetMonth;
  /** The same as `before` when nothing changed. */
  readonly now: BudgetMonth;
}

/** What a change left: the transaction as Actual's server has it now. */
export interface Written {
  readonly transaction: Transaction;
  /** False when a repeat found it done already: nothing was sent. */
  readonly changed: boolean;
}

/** A schedule, by its id and its name if it has one. */
export interface ScheduleRef {
  readonly id: string;
  readonly name: string | null;
}

/**
 * Why no schedule could be looked for: a rule may make a payee, so none
 * was run; a rule split the transaction first; or the rules failed.
 */
export type ScheduleNotChecked = "may-make-payee" | "split" | "failed";

/**
 * The schedule found, if any, or why it couldn't be looked for: null when
 * it was, or when no rule names one.
 */
export interface FoundSchedule {
  readonly scheduleId: string | null;
  readonly notChecked: ScheduleNotChecked | null;
}

/** The schedule something added pays, by the person's rules (decision 0030). */
export interface Linked {
  readonly schedule: ScheduleRef | null;
  /** Why it couldn't be looked for; null when nothing kept it from being. */
  readonly scheduleNotChecked: ScheduleNotChecked | null;
}

/** A transaction's schedule, from what the asker believes it is (decision 0040). */
export interface ScheduleLink {
  /** The whole of a split, never a part. */
  readonly transactionId: string;
  /** What it replaces: refused if it is linked to another by now. */
  readonly from: string | null;
  readonly to: string | null;
}

/** What linking a transaction to a schedule, or unlinking it, left. */
export interface ScheduleLinked extends Written {
  readonly previous: ScheduleRef | null;
  /** The one it is linked to now. */
  readonly schedule: Schedule | null;
  /** The transfer's other side, linked with it; null when it is none. */
  readonly otherId: string | null;
  /**
   * Whether Actual takes it for the payment of the day the schedule would
   * expect next without it; null with no schedule, or one that is over.
   */
  readonly paysNextDate: boolean | null;
}

/** A schedule's amount, its dates, or both, to change. */
export interface ScheduleUpdate {
  readonly scheduleId: string;
  /** Refused if the schedule hasn't these by now. */
  readonly current: {
    readonly amount: ScheduleAmount | null;
    readonly dates: ScheduleDates | null;
  };
  /** What is left out stays as it is. */
  readonly to: {
    readonly amount?: ScheduleAmount;
    readonly dates?: ScheduleDates;
  };
}

/** What a change of a schedule left. */
export interface ScheduleChanged {
  /** False when it was so already: nothing was sent. */
  readonly changed: boolean;
  readonly previous: Schedule;
  readonly schedule: Schedule;
}

/** The payment of a schedule's next day, to add. */
export interface SchedulePayment {
  /** Made from the request, as a new transaction's. */
  readonly id: string;
  /** The other side's, should the schedule be a transfer. */
  readonly otherId: string;
  readonly scheduleId: string;
  /** The day it pays: refused if it isn't the schedule's next one. */
  readonly dueDate: string;
  /** The day it was paid. */
  readonly date: string;
  /** Integer cents on the schedule's account, negative for money out. */
  readonly amount: number;
  readonly categoryId: string | null;
  readonly notes: string | null;
  readonly cleared: boolean;
  readonly fillFromRules?: true;
}

/** What paying a schedule left. */
export interface SchedulePaid extends Written {
  /** The transfer's other side; null when it is none. */
  readonly other: Transaction | null;
  readonly schedule: Schedule;
  /** Only when the rules were to fill it in. */
  readonly rules?: RulesReport;
}

/** The next day of a schedule, to skip. */
export interface ScheduleSkip {
  readonly scheduleId: string;
  /** Refused if it isn't the schedule's next one. */
  readonly day: string;
}

/** A schedule to create: its account and payee already found. */
export interface NewSchedule {
  /** Made from the request, as a new transaction's. */
  readonly id: string;
  readonly name: string;
  readonly accountId: string;
  /** One that stands for an account makes it a transfer. */
  readonly payee: { readonly id: string } | { readonly newName: string };
  readonly amount: ScheduleAmount;
  readonly dates: ScheduleDates;
  readonly postsAutomatically: boolean;
}

/** What creating a schedule left. */
export interface ScheduleCreated {
  /** False when a repeat found it made already: nothing was sent. */
  readonly changed: boolean;
  readonly schedule: Schedule;
}

/** A row as the person's rules left it: any field, of any type. */
export type RuledRow = Readonly<Record<string, unknown>>;

/** What came of running the rules over a row, or why none was run to its end. */
export type RuleOutcome =
  | { readonly ruled: RuledRow }
  | { readonly notRun: "may-make-payee" | "failed" };

/** What a rule can change of a transaction, by Actual's names. */
export type RuledField =
  "account" | "date" | "amount" | "payee" | "category" | "notes" | "cleared";

/** What the rules may fill in, when it was left empty. */
export type FilledField = Extract<RuledField, "category" | "notes">;

/**
 * Why nothing was taken from the rules: one may make a payee, so none was
 * run; they failed; or they split the transaction, delete it or make it a
 * transfer.
 */
export type RulesNotUsed =
  "may-make-payee" | "failed" | "split" | "delete" | "transfer";

/** What the person's rules did for a new transaction, never what they say. */
export interface RulesReport {
  readonly filled: readonly FilledField[];
  /** What they would have changed too, and wasn't. */
  readonly leftOut: readonly RuledField[];
  readonly notUsed: RulesNotUsed | null;
}

/** What adding a transaction left: a split's parts too, in their order. */
export interface Created extends Written, Linked {
  readonly parts: readonly Transaction[];
  /** Only when the rules were to fill it in. */
  readonly rules?: RulesReport;
}

/** What adding several left: each, in the order asked. */
export interface CreatedMany {
  /** False when a repeat found them all: nothing was sent. */
  readonly changed: boolean;
  readonly transactions: readonly Created[];
}

/** What adding a transfer left: its two sides. */
export interface Transferred extends Linked {
  readonly from: Transaction;
  readonly to: Transaction;
  /** False when a repeat found it made already: nothing was sent. */
  readonly changed: boolean;
}

/** What an update left, and what was there before it. */
export interface Updated extends Written {
  readonly previous: Transaction;
}

/** What a removal removed: null when it was deleted already, and nothing was sent. */
export interface Removed {
  readonly previous: Transaction | null;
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

/**
 * Where something goes in its list: a category among those of its group, by
 * the id of the one it is next to. Hidden ones count.
 */
export type Position =
  "start" | "end" | { readonly before: string } | { readonly after: string };

/** A category to add to a group. */
export interface NewCategory {
  readonly name: string;
  readonly groupId: string;
  readonly hidden: boolean;
  /** Null for where Actual puts it: first. */
  readonly position: Position | null;
}

/** What a category is, as whoever asks for a change believes it to be. */
export interface CategoryState {
  readonly name: string;
  readonly groupId: string;
  /** Itself, or its group. */
  readonly hidden: boolean;
}

export interface CategoryUpdate {
  readonly categoryId: string;
  readonly current: CategoryState;
  /** What it should have; what is left out stays. */
  readonly to: {
    readonly name?: string;
    readonly groupId?: string;
    /** Itself: in a hidden group it is hidden all the same. */
    readonly hidden?: boolean;
    /** In its group, or in the one it moves to: there the end, if left out. */
    readonly position?: Position;
  };
}

/** Every group before and after a change of one of them, or of a category. */
export interface CategoriesChanged {
  /** False when it was so already, and nothing was sent. */
  readonly changed: boolean;
  /** The one that was added or changed. */
  readonly id: string;
  readonly before: readonly CategoryGroup[];
  readonly now: readonly CategoryGroup[];
}

export interface CategoryRemoval {
  readonly categoryId: string;
  readonly current: CategoryState;
  /** The category that takes what it has. */
  readonly transferToId: string | null;
  /** Its automations may go with it. */
  readonly deleteAutomations: boolean;
}

/** What a change of a category left, and what it stopped elsewhere. */
export interface CategoryUpdated extends CategoriesChanged {
  /**
   * Automations that take a percentage of this income category by the name it
   * had: they find it no more. A repeat counts them too.
   */
  readonly automationsStopped: number;
}

/** What a category has, that deleting it moves or loses. */
export interface CategoryUse {
  /** Transactions and parts of a split, on whatever day. */
  readonly transactions: number;
  /** What it has budgeted in each month that isn't 0, `YYYY-MM`. */
  readonly budgeted: ReadonlyMap<string, number>;
  /** Rules that name it, those of schedules included. */
  readonly rules: number;
  readonly automations: number;
  /** Automations of other categories that take a part of its income. */
  readonly percentagesOfIt: number;
  readonly note: string | null;
}

/** A new group, for spending categories: Actual has one for income. */
export interface NewCategoryGroup {
  readonly name: string;
  readonly hidden: boolean;
  /** Among the spending groups; null for the last, where Actual puts it. */
  readonly position: Position | null;
}

/** What a call says a group is now. */
export interface CategoryGroupState {
  readonly name: string;
  readonly hidden: boolean;
}

export interface CategoryGroupUpdate {
  readonly groupId: string;
  readonly current: CategoryGroupState;
  /** What to change: a field left out stays. */
  readonly to: {
    readonly name?: string;
    readonly hidden?: boolean;
    readonly position?: Position;
  };
}

export interface CategoryGroupRemoval {
  readonly groupId: string;
  readonly current: CategoryGroupState;
}

export interface CategoryGroupRemoved {
  /** False when it had been deleted already, and nothing was sent. */
  readonly changed: boolean;
}

export interface CategoryRemoved {
  /** False when it had been deleted already, and nothing was sent. */
  readonly changed: boolean;
  /** What went with it, or to the other one; null when nothing was sent. */
  readonly had: {
    readonly transactions: number;
    readonly budgetedMonths: number;
    readonly rules: number;
    readonly automations: number;
    readonly note: string | null;
  } | null;
}

/** When a rule runs: before the others, among them, or after. */
export type RuleStage = "pre" | "default" | "post";

export type RuleField =
  "payee" | "importedPayee" | "account" | "category" | "notes" | "amount";

export type RuleOp =
  | "is"
  | "isNot"
  | "oneOf"
  | "notOneOf"
  | "contains"
  | "doesNotContain"
  | "isApprox"
  | "isBetween"
  | "gt"
  | "gte"
  | "lt"
  | "lte";

/**
 * What a transaction must be for a rule to act on it. The value is an id for a
 * payee, an account and a category, null for none; text; or cents. It is a list
 * for `oneOf` and `notOneOf`, and two amounts for `isBetween`.
 */
export interface RuleCondition {
  readonly field: RuleField;
  readonly op: RuleOp;
  readonly value: string | number | null | readonly (string | number)[];
  /** For an amount: only money in, or out, compared without its sign. */
  readonly direction: "in" | "out" | null;
}

export type RuleDoes =
  "set-category" | "set-payee" | "set-notes" | "prepend-notes" | "append-notes";

export interface RuleAction {
  readonly does: RuleDoes;
  /** An id for a category and a payee, and text for notes. */
  readonly value: string;
}

/** All that a rule says, of those that can be written here. */
export interface RuleParts {
  readonly stage: RuleStage;
  /** Whether all of the conditions must hold, or any. */
  readonly conditionsOp: "and" | "or";
  readonly conditions: readonly RuleCondition[];
  readonly actions: readonly RuleAction[];
}

/** Something that a rule names by its id; no name when it isn't there. */
export interface RuleNamed {
  readonly kind: "payee" | "account" | "category" | "category group";
  readonly id: string;
  readonly name: string | null;
}

/** Why a rule isn't changed here: it is a schedule's, or says more than `RuleParts` can. */
export type RuleReadOnly = "schedule" | "unsupported";

export interface Rule {
  readonly id: string;
  /** The whole of it in one line, which no other rule's could be. */
  readonly text: string;
  /** Null for one that says more than they can. */
  readonly parts: RuleParts | null;
  readonly readOnly: RuleReadOnly | null;
  /** The schedule whose rule it is. */
  readonly schedule: ScheduleRef | null;
  readonly named: readonly RuleNamed[];
}

/** A rule to change: what it says is replaced part by part, each whole. */
export interface RuleUpdate {
  readonly ruleId: string;
  /** The `text` it has now. */
  readonly current: string;
  readonly to: Partial<RuleParts>;
}

export interface RuleRemoval {
  readonly ruleId: string;
  readonly current: string;
}

export interface RuleCreated {
  readonly changed: boolean;
  readonly rule: Rule;
  /** Rules, those of schedules too, for a payee that this one replaces. */
  readonly mayStop: readonly Rule[];
}

export interface RuleUpdated extends RuleCreated {
  readonly previous: Rule;
}

export interface DeletedPayee {
  readonly id: string;
  readonly name: string;
}

/** What a payee has, and how Actual treats it. */
export interface PayeeUse {
  readonly id: string;
  /** Each part of a split counted, and never its whole. */
  readonly transactions: number;
  /** Splits whose whole has this payee, whatever their parts have. */
  readonly splits: number;
  readonly favorite: boolean;
  /** Whether Actual makes rules from how its transactions are categorized. */
  readonly learnsCategories: boolean;
  /** The places saved for it. */
  readonly locations: number;
}

export interface PayeeMerge {
  readonly keepId: string;
  readonly mergeIds: readonly string[];
  /** How many transactions those to merge have together. */
  readonly transactionCount: number;
}

export interface PayeesMerged {
  readonly changed: boolean;
  /** The one kept, as it is now. */
  readonly kept: PayeeUse;
  /** Those merged, as they were; none when nothing was done. */
  readonly merged: readonly PayeeUse[];
  /** How many rules named one of them, those of schedules left out. */
  readonly rules: number;
  readonly schedules: number;
  /** Rules that set one thing to two values since. */
  readonly disagreeing: readonly Rule[];
}

export interface RuleRemoved {
  readonly changed: boolean;
  /** The one deleted; null when it was already. */
  readonly rule: Rule | null;
}
