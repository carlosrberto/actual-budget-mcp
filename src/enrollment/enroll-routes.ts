// Enrolling: a pasted key is checked, one of the budgets it opens is
// picked and really opened, and only then is anything stored. That budget is
// added to the person's, or, if it is one of theirs, given that key. And
// renaming one, removing one, and leaving (decision 0042).
//
// A change to one budget asks the pool for the person again (`refresh`), so
// that the work under way in that budget stops and the others' goes on.
// Leaving stops it all (`drop`).

import { ActualError, type ActualErrorCode } from "../actual/errors.js";
import type { ListedBudget } from "../actual/types.js";
import { type Log, withPrincipal } from "../log/index.js";
import type { BudgetChecks } from "../principals/budget-checks.js";
import { budgetId, budgetName, nameKey } from "../principals/budget-names.js";
import type { CheckLimits } from "./check-limits.js";
import { askAt, PATHS } from "./links.js";
import {
  budgetOf,
  type Changed,
  type EnrolledPerson,
  type People,
  replacedBy,
} from "./people.js";
import type { RefusalCode } from "./refusals.js";
import { layoutOf, type Reply, type Route } from "./router.js";
import type { Session, Sessions } from "./sessions.js";
import {
  mayAdd,
  notToEnroll,
  pagesFor,
  type StandingDeps,
  standingOf,
} from "./standing.js";
import { addPage } from "./views/key.js";
import type { Site } from "./views/layout.js";

export interface EnrollRoutesDeps extends StandingDeps {
  readonly site: Site;
  readonly people: People;
  readonly sessions: Sessions;
  readonly checks: Pick<BudgetChecks, "list" | "open">;
  readonly limits: CheckLimits;
  /** Stops all that the person has running. */
  readonly drop: (id: string) => Promise<void>;
  /** Stops what the person has running in a budget that went or changed. */
  readonly refresh: (id: string) => Promise<void>;
  readonly log: Log;
}

/** What each failure of a check is to the person. */
const FAILURES: Readonly<Partial<Record<ActualErrorCode, RefusalCode>>> = {
  "invalid-connection": "not-an-api-key",
  "auth-failed": "key-refused",
  "budget-not-found": "budget-not-there",
  "encryption-failed": "wrong-encryption-password",
  "network-failure": "actual-unreachable",
  timeout: "actual-too-slow",
  "rate-limited": "actual-rate-limited",
};

/** What a change that wasn't made is to the person. */
const NOT_CHANGED: Readonly<Record<Exclude<Changed, "ok">, RefusalCode>> = {
  disabled: "person-disabled",
  "no-such-person": "no-such-budget",
  "no-such-budget": "no-such-budget",
  "seal-broken": "row-broken",
  "needs-name": "needs-budget-name",
  "same-name": "same-budget-name",
};

const refused = (code: RefusalCode): Reply => ({ kind: "refused", code });

/** A name typed in a form: null for none, undefined for one that can't be. */
function typedName(text: string): string | null | undefined {
  if (text.trim() === "") return null;
  return budgetName(text) ?? undefined;
}

/**
 * The names a budget they pick needs, or why they can't have it. Their
 * first needs none; with one already, the new one does, and so does the one
 * they have if it has none. Checked again where it is kept.
 */
function namesFor(
  row: EnrolledPerson | null,
  form: { readonly name: string; readonly firstName: string },
):
  | { readonly name: string | null; readonly firstName: string | null }
  | RefusalCode {
  const name = typedName(form.name);
  const firstName = typedName(form.firstName);
  if (name === undefined || firstName === undefined) return "bad-budget-name";
  const budgets = row?.budgets ?? [];
  if (budgets.length === 0) return { name, firstName: null };
  if (name === null) return "needs-budget-name";
  const needsFirst = budgets.length === 1 && budgets[0]?.name === null;
  if (needsFirst && firstName === null) return "needs-budget-name";
  const names = [
    ...budgets.flatMap((budget) => (budget.name === null ? [] : [budget.name])),
    ...(needsFirst && firstName !== null ? [firstName] : []),
    name,
  ];
  if (new Set(names.map(nameKey)).size < names.length) {
    return "same-budget-name";
  }
  return { name, firstName: needsFirst ? firstName : null };
}

export function enrollRoutes(deps: EnrollRoutesDeps): Map<string, Route> {
  const { site, people, sessions, checks, log } = deps;
  const { links } = site;
  const home: Reply = { kind: "go", to: links.home };

  /** Enrolled: on to the app they were connecting, if there was one. */
  const onward = (session: Session): Reply => {
    const waits = sessions.waitingFor(session);
    return waits === null ? home : { kind: "go", to: askAt(links, waits) };
  };

  /** Whoever has a budget goes on where they add another. */
  const afterKey = ({ visitor }: Session): Reply => {
    const adds = mayAdd(visitor, standingOf(visitor, deps));
    return { kind: "go", to: adds ? links.key : links.home };
  };

  /** Where whoever has a budget adds another; anyone else does it at home. */
  const add = (session: Session | null): Reply => {
    if (session === null) return home;
    const { visitor, formToken } = session;
    const standing = standingOf(visitor, deps);
    if (!mayAdd(visitor, standing)) return home;
    const layout = layoutOf(site, session, pagesFor(visitor, standing));
    const page = addPage(layout, {
      formToken,
      budgets: sessions.budgetsOf(session),
      person: standing.row,
      serverUrl: deps.serverUrl,
    });
    return { kind: "page", page };
  };

  const notFor = ({ visitor }: Session) =>
    notToEnroll(visitor, standingOf(visitor, deps));

  /** Renaming is for whoever has budgets here that serve them, or could. */
  const notToRename = ({ visitor }: Session): RefusalCode | null => {
    const standing = standingOf(visitor, deps);
    switch (standing.kind) {
      case "enrolled":
      case "server-changed":
        return null;
      case "in-file":
        return "in-the-file";
      case "disabled":
        return "person-disabled";
      case "not-enrolled":
        return "no-such-budget";
    }
  };

  /** Runs a check within the limits; its value, or the refusal it ends in. */
  const checked = async <T>(
    session: Session,
    counted: boolean,
    work: (named: Log) => Promise<T>,
  ): Promise<{ readonly value: T } | Reply> => {
    const { personId } = session;
    const running = deps.limits.run(personId, counted, () =>
      work(withPrincipal(log, personId)),
    );
    if (typeof running === "string") return refused(running);
    let value: T;
    try {
      value = await running;
    } catch (thrown) {
      if (!(thrown instanceof ActualError)) throw thrown;
      return refused(FAILURES[thrown.code] ?? "check-failed");
    }
    // They signed out meanwhile, or an admin stopped them.
    return sessions.isOn(session) ? { value } : home;
  };

  /** A line of the log: never a budget's name, only its id. */
  const done = (code: string, principal: string, syncId?: string) =>
    log.write({
      level: "info",
      event: "enroll",
      outcome: "ok",
      code,
      principal,
      ...(syncId === undefined ? {} : { budget: budgetId(syncId) }),
    });

  const checkKey = async (session: Session, pasted: string): Promise<Reply> => {
    const apiKey = pasted.trim();
    const listed = await checked<readonly ListedBudget[]>(
      session,
      true,
      (named) => {
        // Only now: a limit's refusal leaves them the key they had.
        sessions.forgetKey(session);
        return checks.list(apiKey, named);
      },
    );
    if (!("value" in listed)) return listed;
    const budgets = listed.value;
    if (budgets.length === 0) return refused("key-opens-nothing");
    sessions.keepKey(session, { apiKey, budgets });
    return afterKey(session);
  };

  interface Picked {
    readonly syncId: string;
    readonly password: string;
    readonly name: string;
    readonly firstName: string;
  }

  const pickBudget = async (
    session: Session,
    { syncId, password, ...typed }: Picked,
  ): Promise<Reply> => {
    const key = sessions.keyOf(session);
    if (key === null) return refused("no-key-checked");
    const budget = key.budgets.find((listed) => listed.syncId === syncId);
    if (budget === undefined) return refused("budget-not-there");
    if (budget.encrypted && password === "") {
      return refused("needs-encryption-password");
    }
    const { visitor, personId } = session;
    const before = people.find(visitor.who);
    const isTheirs = before !== null && budgetOf(before, syncId) !== undefined;
    const replaced =
      before === null ? null : replacedBy(before, deps.serverUrl, syncId);
    const replaces = replaced !== null;
    // Before the budget is downloaded, which a name typed wrong would waste.
    const names =
      isTheirs || replaces
        ? { name: null, firstName: null }
        : namesFor(before, typed);
    if (typeof names === "string") return refused(names);
    const credential = {
      apiKey: key.apiKey,
      ...(budget.encrypted ? { encryptionPassword: password } : {}),
    };
    const opened = await checked(session, false, (named) => {
      sessions.countTry(session);
      return checks.open({ ...credential, syncId }, named);
    });
    if (!("value" in opened)) return opened;
    const changed = people.enroll(visitor.who, {
      label: visitor.label,
      serverUrl: deps.serverUrl,
      syncId,
      credential,
      ...names,
    });
    if (changed !== "ok") return refused(NOT_CHANGED[changed]);
    // The budget has this key now; the key is kept while it opens one they
    // could still add.
    sessions.takeFromKey(session, syncId);
    const after = people.find(visitor.who);
    const more = (sessions.keyOf(session)?.budgets ?? []).some(
      (listed) =>
        after === null || budgetOf(after, listed.syncId) === undefined,
    );
    if (!more) sessions.forgetKey(session);
    const code =
      before === null
        ? "enrolled"
        : isTheirs
          ? "key-changed"
          : // What the database has now, should another window have changed it.
            replaced !== null &&
              after !== null &&
              budgetOf(after, replaced.syncId) === undefined
            ? "budget-replaced"
            : "budget-added";
    done(code, personId, syncId);
    await deps.refresh(personId);
    return onward(session);
  };

  /** Their own row, found by who they are: an id is a digest of it. */
  const rowOf = (session: Session) => people.find(session.visitor.who);

  const rename = async (
    session: Session,
    syncId: string,
    typed: string,
  ): Promise<Reply> => {
    const name = budgetName(typed);
    if (name === null) return refused("bad-budget-name");
    const row = rowOf(session);
    if (row === null) return refused("no-such-budget");
    const changed = people.rename(row.id, syncId, name);
    if (changed !== "ok") return refused(NOT_CHANGED[changed]);
    done("budget-renamed", session.personId, syncId);
    await deps.refresh(session.personId);
    return home;
  };

  const removeBudget = async (
    session: Session,
    syncId: string,
  ): Promise<Reply> => {
    const row = rowOf(session);
    if (row === null) return refused("no-such-budget");
    // Their last one: they leave, as with the form for all of them.
    const isLast = row.budgets.length === 1;
    const changed = people.removeBudget(row.id, syncId);
    if (changed !== "ok") return refused(NOT_CHANGED[changed]);
    if (isLast) {
      sessions.forgetKey(session);
      done("left", session.personId);
      await deps.drop(session.personId);
      return home;
    }
    done("budget-removed", session.personId, syncId);
    await deps.refresh(session.personId);
    return home;
  };

  const leave = async (session: Session): Promise<Reply> => {
    sessions.forgetKey(session);
    const { personId } = session;
    const row = rowOf(session);
    if (row !== null && people.leave(row.id) === "ok") done("left", personId);
    await deps.drop(personId);
    return home;
  };

  return new Map<string, Route>([
    [
      PATHS.key,
      {
        onTheWay: true,
        get: { run: ({ session }) => add(session) },
        post: {
          fields: ["api_key"],
          notFor,
          run: ({ session }, form) => checkKey(session, form.api_key ?? ""),
        },
      },
    ],
    [
      PATHS.budget,
      {
        onTheWay: true,
        post: {
          fields: ["sync_id", "encryption_password", "name", "first_name"],
          notFor,
          run: ({ session }, form) =>
            pickBudget(session, {
              syncId: form.sync_id ?? "",
              password: form.encryption_password ?? "",
              name: form.name ?? "",
              firstName: form.first_name ?? "",
            }),
        },
      },
    ],
    [
      PATHS.rename,
      {
        post: {
          fields: ["sync_id", "name"],
          notFor: notToRename,
          run: ({ session }, form) =>
            rename(session, form.sync_id ?? "", form.name ?? ""),
        },
      },
    ],
    // Like leaving, for anyone: removing a key is never refused.
    [
      PATHS.removeBudget,
      {
        post: {
          fields: ["sync_id"],
          run: ({ session }, form) => removeBudget(session, form.sync_id ?? ""),
        },
      },
    ],
    [
      PATHS.remove,
      { post: { fields: [], run: ({ session }) => leave(session) } },
    ],
  ]);
}
