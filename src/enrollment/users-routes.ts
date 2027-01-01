// The admin's view where people have an account here: everyone, budgets or not,
// and stopping, starting and removing them, who is an admin, invitations, and a
// link for someone who can't sign in any more. What is the same with a provider
// is in admin-routes.ts.
//
// Who is an admin, stopping one, and a link into someone's account take the
// admin's passkey again (confirm-routes.ts). Stopping anyone else doesn't: it
// has to be quick.

import type { Log } from "../log/index.js";
import type { KeptPasskeys } from "../passkeys/kept.js";
import type { Link, LinkFor } from "../passkeys/links.js";
import { accountNote } from "./account-log.js";
import type {
  AccountChanged,
  AccountPeople,
  AccountPerson,
} from "./account-people.js";
import { adminsOnly, budgetsListed, writesRoutes } from "./admin-routes.js";
import type { Confirm } from "./confirm-routes.js";
import type { Html } from "./html.js";
import { PATHS } from "./links.js";
import { refusalOf } from "./list.js";
import type { People } from "./people.js";
import type { RefusalCode } from "./refusals.js";
import { layoutOf, type Reply, type Route } from "./router.js";
import { shownName } from "./rule.js";
import { ONCE_FIELD, type SentForms } from "./sent-forms.js";
import type { Session, Sessions } from "./sessions.js";
import { pagesFor, type StandingDeps, standingOf } from "./standing.js";
import type { Layout, Site } from "./views/layout.js";
import {
  invitePage,
  type ListedUser,
  linkPage,
  resetPage,
  rolePage,
  usersPage,
} from "./views/users.js";

export interface UsersRoutesDeps extends StandingDeps {
  readonly site: Site;
  /** Where people open the page. */
  readonly origin: string;
  readonly users: AccountPeople;
  readonly people: Pick<People, "find" | "byId" | "setWrites">;
  readonly kept: Pick<KeptPasskeys, "links">;
  readonly confirm: Pick<Confirm, "first">;
  readonly sentForms: SentForms;
  readonly sessions: Pick<Sessions, "endAllOf">;
  /** Stops what a person has running, and waits for it. */
  readonly drop: (id: string) => Promise<void>;
  readonly refresh: (id: string) => Promise<void>;
  readonly log: Log;
}

const NOT_CHANGED: Readonly<
  Record<Exclude<AccountChanged, "ok">, RefusalCode>
> = {
  "no-such-person": "no-such-person",
  "last-admin": "last-admin",
};

export function usersRoutes(deps: UsersRoutesDeps): Map<string, Route> {
  const { site, users, sentForms } = deps;
  const invitations = deps.kept.links;
  const { links } = site;
  const back: Reply = { kind: "go", to: links.admin };
  const refused = (code: RefusalCode): Reply => ({ kind: "refused", code });

  const listed = ({ account, row, hasPasskey }: AccountPerson): ListedUser => ({
    id: account.personId,
    name: account.name,
    isAdmin: account.isAdmin,
    hasPasskey,
    state: (row === null ? null : refusalOf(row, deps.serverUrl)) ?? "enrolled",
    budgets: row === null ? [] : budgetsListed(row, deps.serverUrl),
    joinedAt: account.createdAt,
  });

  const write = accountNote(deps.log);
  const note = (code: string, by: Session, principal?: string) =>
    write(code, {
      ...(principal === undefined ? {} : { principal }),
      by: by.personId,
    });

  /** A page for an admin, or what is instead of it. */
  const show = (
    session: Session | null,
    page: (layout: Layout, session: Session) => Html | RefusalCode,
  ): Reply => {
    if (session === null) return { kind: "go", to: links.home };
    const code = adminsOnly(session);
    if (code !== null) return refused(code);
    const { visitor } = session;
    const more = pagesFor(visitor, standingOf(visitor, deps));
    const shown = page(layoutOf(site, session, more), session);
    return typeof shown === "string"
      ? refused(shown)
      : { kind: "page", page: shown };
  };

  /** What an admin does to another by a page that asks first. */
  const other = (session: Session, id: string): AccountPerson | RefusalCode => {
    if (id === session.personId) return "not-to-yourself";
    return users.byId(id) ?? "no-such-person";
  };

  /** Changes someone, and ends what they have running. */
  const act = (
    code: string,
    change: (id: string) => AccountChanged,
    stops: boolean,
  ): Route => ({
    post: {
      fields: ["id"],
      notFor: adminsOnly,
      async run({ session }, form) {
        const id = form.id ?? "";
        if (stops && users.byId(id)?.account.isAdmin === true) {
          const first = deps.confirm.first(session, { to: "users" });
          if (first !== null) return first;
        }
        const changed = change(id);
        if (changed !== "ok") return refused(NOT_CHANGED[changed]);
        if (stops) deps.sessions.endAllOf(id);
        note(code, session, id);
        await deps.drop(id);
        return back;
      },
    },
  });

  const made = (session: Session, what: LinkFor, name: string): Reply => {
    const { secret, link } = invitations.make(what);
    return show(session, (layout) =>
      linkPage(layout, {
        kind: what.kind === "invitation" ? "invitation" : "reset",
        name,
        address: `${deps.origin}${links.join}#${secret}`,
        endsAt: link.endsAt,
      }),
    );
  };

  return new Map<string, Route>([
    [
      PATHS.admin,
      {
        get: {
          run: ({ session }) =>
            show(session, (layout, { formToken, personId }) =>
              usersPage(layout, {
                formToken,
                own: personId,
                users: users.all().map(listed),
                waiting: invitations.invitations().map(waiting),
              }),
            ),
        },
      },
    ],
    [PATHS.disable, act("disabled", users.disable, true)],
    [PATHS.enable, act("enabled", users.enable, false)],
    [PATHS.adminRemove, act("removed", users.remove, true)],
    ...writesRoutes({ ...deps, links }),
    [
      PATHS.invite,
      {
        get: {
          run: ({ session }) =>
            show(session, (layout, { formToken }) =>
              invitePage(layout, { formToken, once: sentForms.fresh() }),
            ),
        },
        post: {
          fields: ["name", ONCE_FIELD],
          notFor: adminsOnly,
          run({ session }, form) {
            const once = form[ONCE_FIELD] ?? "";
            if (sentForms.wasSent(once, session.personId)) return back;
            const name = shownName(form.name ?? "");
            if (name === "") return refused("name-missing");
            sentForms.note(once, session.personId);
            note("invited", session);
            return made(
              session,
              { kind: "invitation", name, madeBy: session.personId },
              name,
            );
          },
        },
      },
    ],
    [
      PATHS.cancelInvitation,
      {
        post: {
          fields: ["id"],
          notFor: adminsOnly,
          run({ session }, form) {
            if (!invitations.cancelInvitation(form.id ?? "")) {
              return refused("no-such-invitation");
            }
            note("invitation-cancelled", session);
            return back;
          },
        },
      },
    ],
    [
      PATHS.role,
      {
        get: {
          run: ({ request, session }) =>
            show(session, (layout, admin) => {
              const person = other(admin, request.query.get("id") ?? "");
              if (typeof person === "string") return person;
              const { formToken } = admin;
              return rolePage(layout, { formToken, ...listed(person) });
            }),
        },
        post: {
          fields: ["id", "role"],
          notFor: adminsOnly,
          run({ session }, form) {
            const id = form.id ?? "";
            const person = other(session, id);
            if (typeof person === "string") return refused(person);
            if (form.role !== "admin" && form.role !== "user") {
              return refused("no-such-role");
            }
            const first = deps.confirm.first(session, { to: "role", id });
            if (first !== null) return first;
            const isAdmin = form.role === "admin";
            const changed = users.setAdmin(id, isAdmin);
            if (changed !== "ok") return refused(NOT_CHANGED[changed]);
            note(isAdmin ? "made-admin" : "no-more-admin", session, id);
            return back;
          },
        },
      },
    ],
    [
      PATHS.reset,
      {
        get: {
          run: ({ request, session }) =>
            show(session, (layout, admin) => {
              const person = other(admin, request.query.get("id") ?? "");
              if (typeof person === "string") return person;
              const { formToken } = admin;
              const once = sentForms.fresh();
              return resetPage(layout, { formToken, once, ...listed(person) });
            }),
        },
        post: {
          fields: ["id", ONCE_FIELD],
          notFor: adminsOnly,
          run({ session }, form) {
            const once = form[ONCE_FIELD] ?? "";
            if (sentForms.wasSent(once, session.personId)) return back;
            const id = form.id ?? "";
            const person = other(session, id);
            if (typeof person === "string") return refused(person);
            const first = deps.confirm.first(session, { to: "reset", id });
            if (first !== null) return first;
            sentForms.note(once, session.personId);
            note("reset-link-made", session, id);
            return made(
              session,
              { kind: "reset", personId: id, madeBy: session.personId },
              person.account.name,
            );
          },
        },
      },
    ],
  ]);
}

const waiting = ({ id, name, createdAt, endsAt }: Link) => ({
  id,
  name: name ?? "",
  createdAt,
  endsAt,
});
