// Enrolling: a pasted key is checked, one of the budgets it opens is
// picked and really opened, and only then is anything stored. And leaving.

import { ActualError, type ActualErrorCode } from "../actual/errors.js";
import type { ListedBudget } from "../actual/types.js";
import { type Log, withPrincipal } from "../log/index.js";
import type { BudgetChecks } from "../principals/budget-checks.js";
import type { CheckLimits } from "./limits.js";
import type { Links } from "./links.js";
import { PATHS } from "./links.js";
import type { People } from "./people.js";
import type { RefusalCode } from "./refusals.js";
import type { Reply, Route } from "./router.js";
import type { Session, Sessions } from "./sessions.js";
import { notToEnroll, type StandingDeps, standingOf } from "./standing.js";

export interface EnrollRoutesDeps extends StandingDeps {
  readonly links: Links;
  readonly people: People;
  readonly sessions: Sessions;
  readonly checks: Pick<BudgetChecks, "list" | "open">;
  readonly limits: CheckLimits;
  /** Stops what the person has running with what they had before. */
  readonly drop: (id: string) => Promise<void>;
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

const refused = (code: RefusalCode): Reply => ({ kind: "refused", code });

export function enrollRoutes(deps: EnrollRoutesDeps): Map<string, Route> {
  const { links, people, sessions, checks, log } = deps;
  const home: Reply = { kind: "go", to: links.home };

  const notFor = ({ visitor }: Session) =>
    notToEnroll(visitor, standingOf(visitor, deps));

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

  const done = (code: string, principal: string) =>
    log.write({
      level: "info",
      event: "enroll",
      outcome: "ok",
      code,
      principal,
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
    return home;
  };

  const pickBudget = async (
    session: Session,
    syncId: string,
    password: string,
  ): Promise<Reply> => {
    const key = sessions.keyOf(session);
    if (key === null) return refused("no-key-checked");
    const budget = key.budgets.find((listed) => listed.syncId === syncId);
    if (budget === undefined) return refused("budget-not-there");
    if (budget.encrypted && password === "") {
      return refused("needs-encryption-password");
    }
    const credential = {
      apiKey: key.apiKey,
      ...(budget.encrypted ? { encryptionPassword: password } : {}),
    };
    const opened = await checked(session, false, (named) => {
      sessions.countTry(session);
      return checks.open({ ...credential, syncId }, named);
    });
    if (!("value" in opened)) return opened;
    const { visitor, personId } = session;
    const changed = people.enroll(visitor.who, {
      label: visitor.label,
      serverUrl: deps.serverUrl,
      syncId,
      credential,
    });
    if (changed !== "ok") {
      return refused(changed === "disabled" ? "person-disabled" : "row-broken");
    }
    sessions.forgetKey(session);
    done("enrolled", personId);
    await deps.drop(personId);
    return home;
  };

  const leave = async (session: Session): Promise<Reply> => {
    sessions.forgetKey(session);
    const { personId } = session;
    // By who they are, as enrolling is: an id is a digest of it.
    const row = people.find(session.visitor.who);
    if (row !== null && people.leave(row.id) === "ok") done("left", personId);
    await deps.drop(personId);
    return home;
  };

  return new Map<string, Route>([
    [
      PATHS.key,
      {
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
        post: {
          fields: ["sync_id", "encryption_password"],
          notFor,
          run: ({ session }, form) =>
            pickBudget(
              session,
              form.sync_id ?? "",
              form.encryption_password ?? "",
            ),
        },
      },
    ],
    [
      PATHS.remove,
      { post: { fields: [], run: ({ session }) => leave(session) } },
    ],
  ]);
}
