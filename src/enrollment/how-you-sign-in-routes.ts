// "How you sign in": someone's own passkeys, to add, rename and remove, and how
// many recovery codes they have left. All but a name takes their passkey again
// (confirm-routes.ts). The last passkey stays, as without one they would be
// out.

import type { Gate } from "../limits.js";
import type { Log } from "../log/index.js";
import { browserName } from "../passkeys/browser-name.js";
import type { KeptPasskeys } from "../passkeys/kept.js";
import { keptIn } from "../passkeys/kept-in.js";
import type { Webauthn } from "../passkeys/webauthn.js";
import type { Confirm } from "./confirm-routes.js";
import { PATHS } from "./links.js";
import { ASKING_FIELDS, type Asking } from "./passkey-asking.js";
import type { RefusalCode } from "./refusals.js";
import {
  layoutOf,
  type Reply,
  type Route,
  type SignedInVisit,
} from "./router.js";
import { shownName } from "./rule.js";
import type { Session, Sessions } from "./sessions.js";
import { pagesFor, type StandingDeps, standingOf } from "./standing.js";
import { addPasskeyPage, howYouSignInPage } from "./views/how-you-sign-in.js";
import type { Site } from "./views/layout.js";
import { codesPage } from "./views/passkeys.js";

export interface HowYouSignInDeps extends StandingDeps {
  readonly site: Site;
  readonly kept: KeptPasskeys;
  readonly webauthn: Pick<Webauthn, "made">;
  readonly asking: Asking;
  readonly gate: Gate;
  readonly confirm: Pick<Confirm, "first">;
  readonly sessions: Pick<Sessions, "endOthersOf" | "isOn">;
  readonly now: () => Date;
  readonly log: Log;
}

export function howYouSignInRoutes(deps: HowYouSignInDeps): Map<string, Route> {
  const { site, asking, confirm, log } = deps;
  const { accounts, codes, database } = deps.kept;
  const { links } = site;
  const back: Reply = { kind: "go", to: links.howYouSignIn };
  const refused = (code: RefusalCode): Reply => ({ kind: "refused", code });

  const layout = (session: Session) => {
    const { visitor } = session;
    return layoutOf(
      site,
      session,
      pagesFor(visitor, standingOf(visitor, deps)),
    );
  };

  const note = (code: string, { personId }: Session) =>
    log.write({
      level: "info",
      event: "enroll",
      outcome: "ok",
      code,
      principal: personId,
    });

  const showAdd = async (
    visit: SignedInVisit,
    problem?: RefusalCode,
  ): Promise<Reply> => {
    const { session } = visit;
    const { personId, formToken } = session;
    const account = accounts.byId(personId);
    if (account === null) return { kind: "go", to: links.home };
    const { name, handle } = account;
    const have = accounts.passkeysOf(personId);
    const { ask, cookie } = await asking.toCreate(
      visit,
      { kind: "add", personId },
      { name, handle, have },
    );
    return {
      kind: "page",
      page: addPasskeyPage(layout(session), { ask, formToken, problem }),
      problem,
      cookies: [cookie],
    };
  };

  return new Map<string, Route>([
    [
      PATHS.howYouSignIn,
      {
        get: {
          run({ session }) {
            if (session === null) return { kind: "go", to: links.home };
            const { personId, formToken } = session;
            return {
              kind: "page",
              page: howYouSignInPage(layout(session), {
                formToken,
                passkeys: accounts.passkeysOf(personId),
                codesLeft: codes.countOf(personId),
                now: deps.now(),
              }),
            };
          },
        },
      },
    ],
    [
      PATHS.addPasskey,
      {
        get: {
          run({ request, session }) {
            if (session === null) return { kind: "go", to: links.home };
            return (
              confirm.first(session, { to: "add" }) ??
              showAdd({ request, session })
            );
          },
        },
        post: {
          fields: ASKING_FIELDS,
          async run(visit, form) {
            const { request, session } = visit;
            const first = confirm.first(session, { to: "add" });
            if (first !== null) return first;
            const answered = asking.answered(visit, form, "add");
            if (answered?.purpose.personId !== session.personId) {
              return showAdd(visit, "passkey-not-made");
            }
            const checked = deps.gate.run(() =>
              deps.webauthn.made(answered.answer, answered.challenge),
            );
            if (checked === null) return showAdd(visit, "too-many-sign-ins");
            const made = await checked;
            // An admin may have stopped them meanwhile.
            if (!deps.sessions.isOn(session)) {
              return { kind: "go", to: links.home };
            }
            if (made === null || !asking.use(answered)) {
              return showAdd(visit, "passkey-not-made");
            }
            const isKept = accounts.addPasskey({
              ...made,
              personId: session.personId,
              name: browserName(request.headers["user-agent"]?.[0]),
              keptIn: keptIn(made.aaguid),
            });
            if (!isKept) return showAdd(visit, "passkey-not-kept");
            note("passkey-added", session);
            return { ...back, cookies: [asking.over] };
          },
        },
      },
    ],
    [
      PATHS.renamePasskey,
      {
        post: {
          fields: ["id", "name"],
          run({ session }, form) {
            const name = shownName(form.name ?? "");
            if (name === "") return refused("bad-passkey-name");
            return accounts.renamePasskey(session.personId, form.id ?? "", name)
              ? back
              : refused("no-such-passkey");
          },
        },
      },
    ],
    [
      PATHS.removePasskey,
      {
        post: {
          fields: ["id"],
          run({ session }, form) {
            const first = confirm.first(session, { to: "passkeys" });
            if (first !== null) return first;
            const { personId } = session;
            const id = form.id ?? "";
            const problem = database.transaction((): RefusalCode | null => {
              const theirs = accounts.passkeysOf(personId);
              if (!theirs.some((one) => one.id === id)) {
                return "no-such-passkey";
              }
              if (theirs.length === 1) return "last-passkey";
              accounts.removePasskey(personId, id);
              return null;
            });
            if (problem !== null) return refused(problem);
            // Whoever has that device may be signed in with it.
            deps.sessions.endOthersOf(session);
            note("passkey-removed", session);
            return back;
          },
        },
      },
    ],
    [
      PATHS.newCodes,
      {
        post: {
          fields: [],
          async run({ session }) {
            const first = confirm.first(session, { to: "passkeys" });
            if (first !== null) return first;
            const fresh = await codes.make();
            if (!deps.sessions.isOn(session)) {
              return { kind: "go", to: links.home };
            }
            database.transaction(() =>
              codes.replace(session.personId, fresh.hashes),
            );
            note("codes-made", session);
            return {
              kind: "page",
              page: codesPage(links, {
                codes: fresh.codes,
                next: links.howYouSignIn,
              }),
            };
          },
        },
      },
    ],
  ]);
}
