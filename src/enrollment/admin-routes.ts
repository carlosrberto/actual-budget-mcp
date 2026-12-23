// The admin's view: who is enrolled, and stopping, starting and removing
// them, and allowing changes (decision 0024). An admin sees no key and no
// budget, and names a person by the id in the form, never by their name.
// Each action is over at once: what the person has running is stopped.

import type { Log } from "../log/index.js";
import type { PeopleList } from "../principals/directory.js";
import type { Links } from "./links.js";
import { PATHS } from "./links.js";
import { refusalOf } from "./list.js";
import type { Changed, EnrolledPerson, NotChanged, People } from "./people.js";
import type { RefusalCode } from "./refusals.js";
import { layoutOf, type Reply, type Route } from "./router.js";
import type { Session, Sessions } from "./sessions.js";
import { type Listed, peoplePage } from "./views/people.js";

export interface AdminRoutesDeps {
  readonly links: Links;
  readonly people: Pick<
    People,
    "all" | "disable" | "enable" | "remove" | "setWrites"
  >;
  /** The people of the principals file: shown, not changed here. */
  readonly file: Pick<PeopleList, "find">;
  readonly fileIds: readonly string[];
  readonly serverUrl: string;
  readonly sessions: Pick<Sessions, "endAllOf">;
  /** Stops what a person has running, and waits for it. */
  readonly drop: (id: string) => Promise<void>;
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
};

const adminsOnly = ({ visitor }: Session): RefusalCode | null =>
  visitor.isAdmin ? null : "admins-only";

export function adminRoutes(deps: AdminRoutesDeps): Map<string, Route> {
  const { links, people, sessions, log } = deps;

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
      hasKey: person.stored !== null,
      writes: person.writes,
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
            const page = peoplePage(layoutOf(links, session), {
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
    [
      PATHS.writesOn,
      route({
        code: "writes-on",
        change: (id) => people.setWrites(id, true),
        signsOut: false,
      }),
    ],
    [
      PATHS.writesOff,
      route({
        code: "writes-off",
        change: (id) => people.setWrites(id, false),
        signsOut: false,
      }),
    ],
  ]);
}
