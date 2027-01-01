// The apps someone connected, each with a button to disconnect it; and, for
// an admin, the apps added to this server by hand, for one that has no
// document of its own (decision 0054).

import { appNameFrom, isReturnAddress } from "../connections/apps.js";
import { hashOf } from "../connections/connections.js";
import type { Log } from "../log/index.js";
import type { RandomBytes } from "../storage/key-file.js";
import { PATHS } from "./links.js";
import { appsOf, type HolderLookup, type PageApps } from "./page-apps.js";
import type { RefusalCode } from "./refusals.js";
import {
  layoutOf,
  type Reply,
  type Route,
  type SignedInVisit,
} from "./router.js";
import type { Session } from "./sessions.js";
import { pagesFor, type StandingDeps, standingOf } from "./standing.js";
import { addedAppPage, adminAppsPage } from "./views/admin-apps.js";
import { appsPage } from "./views/apps.js";
import type { Site } from "./views/layout.js";

export interface AppsRoutesDeps extends StandingDeps, HolderLookup {
  readonly site: Site;
  readonly apps: PageApps;
  readonly random: RandomBytes;
  readonly log: Log;
}

const ID_BYTES = 16;
const SECRET_BYTES = 32;

const adminsOnly = ({ visitor }: Session): RefusalCode | null =>
  visitor.isAdmin ? null : "admins-only";

const refused = (code: RefusalCode): Reply => ({ kind: "refused", code });

export function appsRoutes(deps: AppsRoutesDeps): Map<string, Route> {
  const { site, apps, log } = deps;
  const { links } = site;

  const layout = (session: Session) =>
    layoutOf(
      site,
      session,
      pagesFor(session.visitor, standingOf(session.visitor, deps)),
    );
  const done = (code: string, principal: string) =>
    log.write({
      level: "info",
      event: "connect",
      outcome: "ok",
      code,
      principal,
    });

  const disconnect = (session: Session, id: string): Reply => {
    // Found among theirs: an id alone ends nobody else's.
    const app = appsOf(session.visitor, apps.connections, deps).find(
      (one) => one.id === id,
    );
    if (app === undefined || !apps.connections.endOf(app.holder, id)) {
      return refused("no-such-connection");
    }
    done("disconnected", app.holder);
    return { kind: "go", to: links.apps };
  };

  const add = (
    { session }: SignedInVisit,
    typed: { readonly name: string; readonly returnAddress: string },
    withSecret: boolean,
  ): Reply => {
    const name = appNameFrom(typed.name);
    if (name === "") return refused("bad-app-name");
    const address = typed.returnAddress.trim();
    if (!isReturnAddress(address, { ownScheme: true })) {
      return refused("bad-return-address");
    }
    const id = deps.random(ID_BYTES).toString("hex");
    const secret = withSecret
      ? deps.random(SECRET_BYTES).toString("base64url")
      : null;
    apps.rows.add({
      id,
      name,
      returnAddresses: [address],
      secretHash: secret === null ? null : hashOf(secret),
      addedBy: session.personId,
    });
    done("app-added", session.personId);
    // Not sent on to the list, as elsewhere: a secret is shown in this answer,
    // and kept nowhere to be shown in another.
    return secret === null
      ? { kind: "go", to: links.adminApps }
      : { kind: "page", page: addedAppPage(layout(session), { id, secret }) };
  };

  return new Map<string, Route>([
    [
      PATHS.apps,
      {
        get: {
          run({ session }): Reply {
            if (session === null) return { kind: "go", to: links.home };
            const page = appsPage(layout(session), {
              formToken: session.formToken,
              apps: appsOf(session.visitor, apps.connections, deps),
            });
            return { kind: "page", page };
          },
        },
      },
    ],
    [
      PATHS.disconnect,
      {
        post: {
          fields: ["id"],
          run: ({ session }, form) => disconnect(session, form.id ?? ""),
        },
      },
    ],
    [
      PATHS.adminApps,
      {
        get: {
          run({ session }): Reply {
            if (session === null) return { kind: "go", to: links.home };
            const code = adminsOnly(session);
            if (code !== null) return refused(code);
            const page = adminAppsPage(layout(session), {
              formToken: session.formToken,
              apps: apps.rows.allAdded(),
            });
            return { kind: "page", page };
          },
        },
        post: {
          fields: ["name", "return_address", "secret"],
          notFor: adminsOnly,
          run: (visit, form) =>
            add(
              visit,
              {
                name: form.name ?? "",
                returnAddress: form.return_address ?? "",
              },
              form.secret === "yes",
            ),
        },
      },
    ],
    [
      PATHS.removeApp,
      {
        post: {
          fields: ["id"],
          notFor: adminsOnly,
          run({ session }, form) {
            if (!apps.rows.remove(form.id ?? "")) return refused("no-such-app");
            done("app-removed", session.personId);
            return { kind: "go", to: links.adminApps };
          },
        },
      },
    ],
  ]);
}
