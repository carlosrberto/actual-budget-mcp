// "How you sign in": someone's own passkeys, to add, rename and remove, and how
// many recovery codes they have left. All but a name takes their passkey again
// (confirm-routes.ts). The last passkey stays, as without one they would be
// out.

import type { Log } from "../log/index.js";
import type { NewCodes } from "../passkeys/codes.js";
import type { KeptPasskeys } from "../passkeys/kept.js";
import { accountNote } from "./account-log.js";
import type { Confirm } from "./confirm-routes.js";
import { PASSKEY_MADE, PATHS } from "./links.js";
import { ASKING_FIELDS, type Asking } from "./passkey-asking.js";
import type { PasskeyChecks } from "./passkey-checks.js";
import type { RefusalCode } from "./refusals.js";
import {
  layoutOf,
  type Reply,
  type Route,
  type SignedInVisit,
} from "./router.js";
import { shownName } from "./rule.js";
import { ONCE_FIELD, type SentForms } from "./sent-forms.js";
import { LIFE_MS, type Session, type Sessions } from "./sessions.js";
import { pagesFor, type StandingDeps, standingOf } from "./standing.js";
import { addPasskeyPage, howYouSignInPage } from "./views/how-you-sign-in.js";
import type { Site } from "./views/layout.js";
import { codesPage } from "./views/passkeys.js";

export interface HowYouSignInDeps extends StandingDeps {
  readonly site: Site;
  readonly kept: KeptPasskeys;
  readonly asking: Asking;
  readonly passkeys: Pick<PasskeyChecks, "made">;
  readonly confirm: Pick<Confirm, "first">;
  /** New recovery codes; null while too many others are made. */
  readonly makeCodes: () => Promise<NewCodes | null>;
  readonly sentForms: SentForms;
  readonly sessions: Pick<Sessions, "endOthersOf" | "isOn">;
  readonly now: () => Date;
  readonly log: Log;
}

export function howYouSignInRoutes(deps: HowYouSignInDeps): Map<string, Route> {
  const { site, asking, confirm, sentForms } = deps;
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

  const write = accountNote(deps.log);
  const note = (code: string, { personId }: Session) =>
    write(code, { principal: personId });

  /** They come from the page with their codes, and it is so. */
  const justMade = (query: URLSearchParams, personId: string): boolean => {
    const since = (deps.now().getTime() - LIFE_MS) / 1000;
    return (
      query.toString() === PASSKEY_MADE &&
      accounts.passkeysOf(personId).some(({ createdAt }) => createdAt > since)
    );
  };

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
          run({ request, session }) {
            if (session === null) return { kind: "go", to: links.home };
            const { personId, formToken } = session;
            return {
              kind: "page",
              page: howYouSignInPage(layout(session), {
                formToken,
                once: sentForms.fresh(),
                justMade: justMade(request.query, personId),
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
            const { session } = visit;
            const first = confirm.first(session, { to: "add" });
            if (first !== null) return first;
            const answered = asking.answered(visit, form, "add");
            if (
              answered?.purpose.personId !== session.personId ||
              answered.answer === null
            ) {
              return showAdd(visit, "sign-in-not-started");
            }
            const made = await deps.passkeys.made(visit, answered);
            // An admin may have stopped them meanwhile.
            if (!deps.sessions.isOn(session)) {
              return { kind: "go", to: links.home };
            }
            if (typeof made === "string") return showAdd(visit, made);
            const { personId } = session;
            if (!accounts.addPasskey({ ...made, personId })) {
              return showAdd(visit, "passkey-not-kept");
            }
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
          fields: [ONCE_FIELD],
          async run({ session }, form) {
            const once = form[ONCE_FIELD] ?? "";
            if (sentForms.wasSent(once, session.personId)) return back;
            const first = confirm.first(session, { to: "passkeys" });
            if (first !== null) return first;
            sentForms.note(once, session.personId);
            const fresh = await deps.makeCodes();
            if (fresh === null) return refused("too-many-sign-ins");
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
