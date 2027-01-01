// "Sign-in options": someone's own passkeys, to add, rename and remove, and how
// many recovery codes they have left. All but a name takes their passkey again
// (confirm-routes.ts). So does unlinking the account they have at the provider,
// where they can sign in there too. The last way in stays, be it a passkey or
// that account, as without one they would be out.

import type { Log } from "../log/index.js";
import type { NewCodes } from "../passkeys/codes.js";
import type { KeptPasskeys } from "../passkeys/kept.js";
import type { ProviderLink } from "../passkeys/provider-links.js";
import { accountNote } from "./account-log.js";
import type { Confirm } from "./confirm-routes.js";
import { ACCOUNTS_LINKED, PASSKEY_MADE, PATHS } from "./links.js";
import { ASKING_FIELDS, type Asking } from "./passkey-asking.js";
import type { PasskeyChecks } from "./passkey-checks.js";
import type { ProviderAccounts } from "./provider-accounts.js";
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
import type { Site } from "./views/layout.js";
import { codesPage } from "./views/passkeys.js";
import {
  addPasskeyPage,
  noAccountPage,
  signInOptionsPage,
} from "./views/sign-in-options.js";

export interface SignInOptionsDeps extends StandingDeps {
  readonly site: Site;
  readonly kept: KeptPasskeys;
  readonly asking: Asking;
  readonly passkeys: Pick<PasskeyChecks, "made">;
  readonly confirm: Pick<Confirm, "first">;
  /** New recovery codes; null while too many others are made. */
  readonly makeCodes: () => Promise<NewCodes | null>;
  readonly sentForms: SentForms;
  /** Who people are at the provider; null where they sign in at none. */
  readonly providerAccounts: Pick<ProviderAccounts, "unlink"> | null;
  /** Someone's link there; null for none, and where there is no provider. */
  readonly linkOf: (personId: string) => ProviderLink | null;
  readonly sessions: Pick<Sessions, "endOthersOf" | "isOn">;
  readonly now: () => Date;
  readonly log: Log;
}

export function signInOptionsRoutes(
  deps: SignInOptionsDeps,
): Map<string, Route> {
  const { site, asking, providerAccounts, confirm, sentForms, linkOf } = deps;
  const { accounts, codes, database } = deps.kept;
  const { links } = site;
  const back: Reply = { kind: "go", to: links.signInOptions };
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

  /** What they come from having done, by the address, if it is so. */
  const justDone = (query: URLSearchParams, personId: string) => {
    const since = (deps.now().getTime() - LIFE_MS) / 1000;
    switch (query.toString()) {
      case PASSKEY_MADE:
        return accounts
          .passkeysOf(personId)
          .some(({ createdAt }) => createdAt > since)
          ? "passkey"
          : null;
      case ACCOUNTS_LINKED:
        return (linkOf(personId)?.linkedAt ?? 0) > since ? "link" : null;
      default:
        return null;
    }
  };

  /** Their first passkey, which the codes for when they lose it come with. */
  const isFirst = (personId: string) =>
    accounts.passkeysOf(personId).length === 0 && codes.countOf(personId) === 0;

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
      PATHS.signInOptions,
      {
        get: {
          run({ request, session }) {
            if (session === null) return { kind: "go", to: links.home };
            const { personId, formToken, visitor } = session;
            if (visitor.isGuest) {
              const isInFile = standingOf(visitor, deps).kind === "in-file";
              return {
                kind: "page",
                page: noAccountPage(layout(session), { isInFile }),
              };
            }
            return {
              kind: "page",
              page: signInOptionsPage(layout(session), {
                formToken,
                once: sentForms.fresh(),
                justDone: justDone(request.query, personId),
                passkeys: accounts.passkeysOf(personId),
                provider:
                  providerAccounts === null
                    ? null
                    : { label: linkOf(personId)?.label ?? null },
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
            if (session.visitor.isGuest) return back;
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
            if (session.visitor.isGuest) return back;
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
            const { personId } = session;
            const comesWithCodes =
              typeof made !== "string" && isFirst(personId);
            const fresh = comesWithCodes ? await deps.makeCodes() : null;
            // An admin may have stopped them meanwhile.
            if (!deps.sessions.isOn(session)) {
              return { kind: "go", to: links.home };
            }
            if (typeof made === "string") return showAdd(visit, made);
            if (comesWithCodes && fresh === null) {
              return showAdd(visit, "too-many-sign-ins");
            }
            const kept = database.transaction(() => {
              // Another window may have added the first since.
              const codesToShow = isFirst(personId) ? fresh : null;
              if (!accounts.addPasskey({ ...made, personId })) return null;
              if (codesToShow !== null) {
                codes.replace(personId, codesToShow.hashes);
              }
              return { codesToShow };
            });
            if (kept === null) return showAdd(visit, "passkey-not-kept");
            note("passkey-added", session);
            const cookies = [asking.over];
            const { codesToShow } = kept;
            if (codesToShow === null) return { ...back, cookies };
            return {
              kind: "page",
              page: codesPage(links, {
                codes: codesToShow.codes,
                next: links.signInOptions,
              }),
              cookies,
            };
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
              const isLast = theirs.length === 1;
              if (isLast && linkOf(personId) === null) return "last-passkey";
              accounts.removePasskey(personId, id);
              // A code makes a passkey, and they chose to have none.
              if (isLast) codes.replace(personId, []);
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
      PATHS.unlinkAccount,
      {
        post: {
          fields: [],
          run({ session }) {
            if (providerAccounts === null) return back;
            const first = confirm.first(session, { to: "passkeys" });
            if (first !== null) return first;
            const unlinked = providerAccounts.unlink(session.personId);
            if (unlinked !== "ok") return refused(unlinked);
            // Whoever has that account may be signed in with it.
            deps.sessions.endOthersOf(session);
            note("account-unlinked", session);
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
            // They are for whoever has a passkey to lose.
            if (accounts.passkeysOf(session.personId).length === 0) return back;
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
                next: links.signInOptions,
              }),
            };
          },
        },
      },
    ],
  ]);
}
