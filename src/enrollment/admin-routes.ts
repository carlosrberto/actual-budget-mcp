// The admin's view: who is enrolled, and stopping, starting and removing
// them, and allowing changes in each of their budgets (decisions 0024 and
// 0042). An admin sees no key, and a budget only by the id the log has,
// never its name or Sync ID; a person by the id in the form, never by their
// name. Each action is over at once: what the person has running is
// stopped, or, for one budget's writes, what runs in that budget.

import type { Log } from "../log/index.js";
import { budgetId } from "../principals/budget-names.js";
import type { PeopleList } from "../principals/directory.js";
import { type Links, PATHS } from "./links.js";
import { refusalOf } from "./list.js";
import type { Changed, EnrolledPerson, NotChanged, People } from "./people.js";
import type { RefusalCode } from "./refusals.js";
import { layoutOf, type Reply, type Route } from "./router.js";
import type { Session, Sessions } from "./sessions.js";
import { pagesFor, standingOf } from "./standing.js";
import type { Site } from "./views/layout.js";
import { type Listed, peoplePage } from "./views/people.js";

export interface AdminRoutesDeps {
  readonly site: Site;
  readonly people: Pick<
    People,
    "all" | "byId" | "find" | "disable" | "enable" | "remove" | "setWrites"
  >;
  /** The people of the principals file: shown, not changed here. */
  readonly file: Pick<PeopleList, "find">;
  readonly fileIds: readonly string[];
  readonly serverUrl: string;
  readonly sessions: Pick<Sessions, "endAllOf">;
  /** Stops what a person has running, and waits for it. */
  readonly drop: (id: string) => Promise<void>;
  /** Stops what a person has running in a budget that changed, and waits. */
  readonly refresh: (id: string) => Promise<void>;
  readonly log: Log;
}

interface Action {
  /** For the log. */
  readonly code: string;
  readonly change: (id: string) => Changed;
  /** Whether the person is signed out of the page too. */
  readonly signsOut: boolean;
}

const NOT_CHANGED: Readonly<Record<NotChanged, RefusalCode>> = {
  "no-such-person": "no-such-person",
  disabled: "nothing-to-allow",
  "seal-broken": "person-damaged",
  "no-such-budget": "no-such-budget",
  // Not of an admin's changes.
  "needs-name": "page-failed",
  "same-name": "page-failed",
};

export const adminsOnly = ({ visitor }: Session): RefusalCode | null =>
  visitor.isAdmin ? null : "admins-only";

/** Each budget by the log's id, never its name. */
export const budgetsListed = (
  { budgets }: EnrolledPerson,
  actual: string,
): Listed["budgets"] =>
  budgets.map(({ syncId, writes, serverUrl }) => ({
    id: budgetId(syncId),
    writes,
    elsewhere: serverUrl !== actual,
  }));

export function adminRoutes(deps: AdminRoutesDeps): Map<string, Route> {
  const { site, people, sessions, log } = deps;
  const { links } = site;

  const listed = (person: EnrolledPerson): Listed => {
    const { issuer, claim, identity } = person;
    const inFile = deps.file.find({ issuer, claim, value: identity });
    return {
      id: person.id,
      label: person.label,
      // The file answers only person, none or several today: a source that can
      // answer refused or unavailable needs this state's text looked at again.
      state:
        refusalOf(person, deps.serverUrl) ??
        (inFile.kind === "none" ? "enrolled" : "in-the-file-too"),
      budgets: budgetsListed(person, deps.serverUrl),
      createdAt: person.createdAt,
      changedAt: person.changedAt,
    };
  };

  const act = async (
    { code, change, signsOut }: Action,
    admin: Session,
    id: string,
  ): Promise<Reply> => {
    const changed = change(id);
    if (changed !== "ok") {
      return { kind: "refused", code: NOT_CHANGED[changed] };
    }
    if (signsOut) sessions.endAllOf(id);
    log.write({
      level: "info",
      event: "enroll",
      outcome: "ok",
      code,
      principal: id,
      by: admin.personId,
    });
    await deps.drop(id);
    return { kind: "go", to: links.admin };
  };

  const route = (action: Action): Route => ({
    post: {
      fields: ["id"],
      notFor: adminsOnly,
      run: ({ session }, form) => act(action, session, form.id ?? ""),
    },
  });

  return new Map<string, Route>([
    [
      PATHS.admin,
      {
        get: {
          run({ session }): Reply {
            if (session === null) return { kind: "go", to: links.home };
            const code = adminsOnly(session);
            if (code !== null) return { kind: "refused", code };
            const { visitor } = session;
            const more = pagesFor(visitor, standingOf(visitor, deps));
            const page = peoplePage(layoutOf(site, session, more), {
              formToken: session.formToken,
              people: people.all().map(listed),
              fileIds: deps.fileIds,
            });
            return { kind: "page", page };
          },
        },
      },
    ],
    [
      PATHS.disable,
      route({ code: "disabled", change: people.disable, signsOut: true }),
    ],
    [
      PATHS.enable,
      route({ code: "enabled", change: people.enable, signsOut: false }),
    ],
    [
      PATHS.adminRemove,
      route({ code: "removed", change: people.remove, signsOut: true }),
    ],
    ...writesRoutes({ ...deps, links }),
  ]);
}

/** Turning the write tools of one budget on and off. */
export function writesRoutes(
  deps: Pick<AdminRoutesDeps, "refresh" | "log"> & {
    readonly links: Links;
    readonly people: Pick<People, "byId" | "setWrites">;
  },
): Map<string, Route> {
  const { links, people, log } = deps;

  /** Writes on or off for one budget, named by the log's id for it. */
  const writes = (on: boolean): Route => ({
    post: {
      fields: ["id", "budget"],
      notFor: adminsOnly,
      async run({ session }, form) {
        const id = form.id ?? "";
        const person = people.byId(id);
        if (person === null) return { kind: "refused", code: "no-such-person" };
        const budget = person.budgets.find(
          ({ syncId }) => budgetId(syncId) === form.budget,
        );
        if (budget === undefined) {
          return { kind: "refused", code: "no-such-budget" };
        }
        const changed = people.setWrites(id, budget.syncId, on);
        if (changed !== "ok") {
          return { kind: "refused", code: NOT_CHANGED[changed] };
        }
        log.write({
          level: "info",
          event: "enroll",
          outcome: "ok",
          code: on ? "writes-on" : "writes-off",
          principal: id,
          budget: budgetId(budget.syncId),
          by: session.personId,
        });
        await deps.refresh(id);
        return { kind: "go", to: links.admin };
      },
    },
  });

  return new Map([
    [PATHS.writesOn, writes(true)],
    [PATHS.writesOff, writes(false)],
  ]);
}
