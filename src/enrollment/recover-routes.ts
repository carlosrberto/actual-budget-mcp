// From a recovery code to a new passkey, for someone who can't use theirs. A
// code lets its person create one passkey and nothing else: it signs nobody in
// by itself, and is used up only in the transaction that keeps the passkey.
// Their other codes, their budgets and their apps stay.
//
// A wrong code is never counted against anyone: a code says nothing of whose it
// is, so a count would stop everyone at once, which any stranger could do. What
// holds a stranger back is the length of a code and how few are checked at once
// (../passkeys/codes.ts).

import { SESSION_COOKIE, setCookie } from "../cookies.js";
import type { Line } from "../limits.js";
import type { Log } from "../log/index.js";
import type { Account } from "../passkeys/accounts.js";
import type { KeptPasskeys } from "../passkeys/kept.js";
import type { AccountHolders } from "./account-holders.js";
import { accountNote } from "./account-log.js";
import { allOrNothing, NotKept } from "./all-or-nothing.js";
import { type Links, PATHS } from "./links.js";
import { ASKING_FIELDS, type Asking } from "./passkey-asking.js";
import type { PasskeyChecks } from "./passkey-checks.js";
import type { RefusalCode } from "./refusals.js";
import type { Form } from "./request-checks.js";
import type { Reply, Route, Visit } from "./router.js";
import type { Sessions } from "./sessions.js";
import { type SignInDone, someoneElse } from "./sign-in.js";
import { recoverPage, replacePasskeyPage } from "./views/recover.js";

export interface RecoverRoutesDeps {
  readonly links: Links;
  readonly kept: Pick<KeptPasskeys, "accounts" | "codes" | "database">;
  readonly asking: Asking;
  readonly passkeys: Pick<PasskeyChecks, "made">;
  /** Where codes wait to be checked: one of their own. */
  readonly codesLine: Line;
  readonly holders: Pick<AccountHolders, "isDisabled" | "visitorOf">;
  readonly sessions: Pick<Sessions, "endAllOf">;
  readonly done: Pick<SignInDone, "begin">;
  readonly log: Log;
}

export function recoverRoutes(deps: RecoverRoutesDeps): Map<string, Route> {
  const { links, asking, holders } = deps;
  const { accounts, codes, database } = deps.kept;
  const note = accountNote(deps.log);

  const showAsk = (problem?: RefusalCode): Reply => ({
    kind: "page",
    page: recoverPage(links, { problem }),
    problem,
  });

  /** Whose code it is, as things stand now; or why it lets nobody in. */
  const ownerOf = (hash: string | null): Account | RefusalCode => {
    const id = hash === null ? null : codes.find(hash);
    const account = id === null ? null : accounts.byId(id);
    if (account === null) return "recovery-code-refused";
    // It stays, for when they are let in again.
    return holders.isDisabled(account.personId) ? "person-disabled" : account;
  };

  const showCreate = async (
    visit: Visit,
    hash: string,
    { name, handle, personId }: Account,
    before?: { readonly problem: RefusalCode; readonly form: Form },
  ): Promise<Reply> => {
    const problem = before?.problem;
    const { ask, cookie } = await asking.toCreate(
      visit,
      { kind: "recover", hash },
      // None to leave out: a device they lost may be the one they have again.
      { name, handle, have: [] },
    );
    return {
      kind: "page",
      page: replacePasskeyPage(links, {
        ask,
        problem,
        removesOld: before === undefined || before.form.remove !== undefined,
        codesLeft: codes.countOf(personId) - 1,
        signedInAs: someoneElse(visit, personId),
      }),
      problem,
      cookies: [cookie],
    };
  };

  const create = async (visit: Visit, form: Form): Promise<Reply> => {
    const answered = asking.answered(visit, form, "recover");
    if (answered === null) {
      return { kind: "refused", code: "passkey-not-asked" };
    }
    const { hash } = answered.purpose;
    const found = ownerOf(hash);
    if (typeof found === "string") return showAsk(found);
    const again = (problem: RefusalCode) =>
      showCreate(visit, hash, found, { problem, form });
    if (answered.answer === null) return again("sign-in-not-started");
    const made = await deps.passkeys.made(visit, answered);
    if (typeof made === "string") return again(made);
    const account = allOrNothing(database, () => {
      const owner = ownerOf(hash);
      if (typeof owner === "string") throw new NotKept(owner);
      if (!codes.spend(hash)) throw new NotKept("recovery-code-refused");
      const { personId } = owner;
      if (form.remove !== undefined) accounts.removePasskeys(personId);
      if (!accounts.addPasskey({ ...made, personId })) {
        throw new NotKept("passkey-not-kept");
      }
      return owner;
    });
    if (typeof account === "string") return showAsk(account);
    note("code-used", { principal: account.personId });
    // Whoever has a device of theirs is out.
    deps.sessions.endAllOf(account.personId);
    const session = await deps.done.begin(visit, holders.visitorOf(account));
    return {
      kind: "go",
      to: links.signInOptions,
      cookies: [setCookie(SESSION_COOKIE, session), asking.over],
    };
  };

  return new Map<string, Route>([
    [
      PATHS.recover,
      {
        get: { run: () => showAsk() },
        openPost: {
          fields: ["code"],
          async run(visit, form) {
            const checked = await deps.codesLine.run(() =>
              codes.hashOf(form.code ?? ""),
            );
            if (checked === null) return showAsk("too-many-sign-ins");
            const hash = checked.done;
            const found = ownerOf(hash);
            return hash === null || typeof found === "string"
              ? showAsk(
                  typeof found === "string" ? found : "recovery-code-refused",
                )
              : showCreate(visit, hash, found);
          },
        },
      },
    ],
    [
      PATHS.replacePasskey,
      {
        openPost: { fields: ASKING_FIELDS, optional: ["remove"], run: create },
      },
    ],
  ]);
}
