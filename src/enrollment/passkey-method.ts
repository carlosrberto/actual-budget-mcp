// Signing in with a passkey: a method of the sign-in step (sign-in.ts). The
// page asks for whichever passkey of this server's the person picks, so nobody
// types who they are, and an answer that isn't good says nothing of who is
// here: whatever is wrong with it, the page says the same.

import type { Gate } from "../limits.js";
import type { KeptPasskeys } from "../passkeys/kept.js";
import type { Webauthn } from "../passkeys/webauthn.js";
import type { AccountHolders } from "./account-holders.js";
import {
  ASK_WHO_FIELD,
  isRequestId,
  type Links,
  PATHS,
  REQUEST_FIELD,
} from "./links.js";
import { type Answered, ASKING_FIELDS, type Asking } from "./passkey-asking.js";
import type { RefusalCode } from "./refusals.js";
import type { Reply, Visit } from "./router.js";
import type { Visitor } from "./rule.js";
import {
  HOME,
  type Next,
  onTheWay,
  type SignInDone,
  type SignInMethod,
} from "./sign-in.js";
import { signInPage } from "./views/passkeys.js";

export interface PasskeyMethodDeps {
  readonly links: Links;
  readonly kept: Pick<KeptPasskeys, "accounts" | "database">;
  readonly webauthn: Pick<Webauthn, "saidBy" | "used">;
  readonly asking: Asking;
  /** How many answers are checked at once. */
  readonly checks: Gate;
  readonly holders: AccountHolders;
  readonly done: SignInDone;
}

export function passkeyMethod(deps: PasskeyMethodDeps): SignInMethod {
  const { links, asking, holders, webauthn } = deps;
  const { accounts, database } = deps.kept;

  /** The page to sign in on, and what went wrong before, if it did. */
  const show = async (
    visit: Visit,
    next: Next,
    problem?: RefusalCode,
  ): Promise<Reply> => {
    const { ask, cookie } = await asking.toUse(visit, {
      kind: "sign-in",
      next,
    });
    return {
      kind: "page",
      page: signInPage(links, { ask, problem }),
      problem,
      cookies: [cookie],
      ...onTheWay(next),
    };
  };

  /** Who an answer is from, when it is good; counted as used then. */
  const whoIs = async (
    answered: Answered<"sign-in">,
  ): Promise<Visitor | RefusalCode> => {
    const { answer, challenge } = answered;
    const said = webauthn.saidBy(answer);
    const passkey = said === null ? null : accounts.passkey(said.id);
    if (said === null || passkey === null) return "passkey-refused";
    const now = await webauthn.used(answer, challenge, passkey);
    if (now === null) return "passkey-refused";
    if (!asking.use(answered)) return "sign-in-not-started";
    // Read again, as an admin may have changed it while it was checked.
    return database.transaction(() => {
      const owner = accounts.passkey(said.id)?.personId;
      const account = accounts.byHandle(said.handle);
      if (account === null || account.personId !== owner) {
        return "passkey-refused";
      }
      if (holders.isDisabled(owner)) return "person-disabled";
      accounts.countUse(said.id, now);
      return holders.visitorOf(account);
    });
  };

  const startAt = (next: Next, more: Readonly<Record<string, string>>) => {
    const query = new URLSearchParams({
      ...(next.kind === "home" ? {} : { [REQUEST_FIELD]: next.id }),
      ...more,
    }).toString();
    return query === "" ? links.signIn : `${links.signIn}?${query}`;
  };

  return {
    routes: new Map([
      [
        PATHS.signIn,
        {
          get: {
            run(visit: Visit) {
              const id = visit.request.query.get(REQUEST_FIELD) ?? "";
              return show(
                visit,
                isRequestId(id) ? { kind: "connect", id } : HOME,
              );
            },
          },
          openPost: {
            fields: ASKING_FIELDS,
            async run(visit, form) {
              const answered = asking.answered(visit, form, "sign-in");
              if (answered === null) {
                return show(visit, HOME, "sign-in-not-started");
              }
              const { next } = answered.purpose;
              const checked = deps.checks.run(() => whoIs(answered));
              if (checked === null) {
                return show(visit, next, "too-many-sign-ins");
              }
              const visitor = await checked;
              if (typeof visitor === "string") {
                return show(visit, next, visitor);
              }
              const reply = await deps.done.signedIn(visit, visitor, next);
              return {
                ...reply,
                cookies: [...(reply.cookies ?? []), asking.over],
              };
            },
          },
        },
      ],
    ]),
    firstPage: (visit) => show(visit, HOME),
    start: (next) => startAt(next, {}),
    // The page asks for a passkey whoever is signed in.
    startAsAnother: (next) => startAt(next, { [ASK_WHO_FIELD]: "1" }),
  };
}
