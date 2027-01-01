// Whether a browser's answer is good: whose passkey it is from, for signing in
// and for whoever has to show it is still them; or what to keep of a new one.
// Whatever is wrong with an answer, it is the same refusal.

import type { Gate } from "../limits.js";
import type { Account, Accounts } from "../passkeys/accounts.js";
import { browserName } from "../passkeys/browser-name.js";
import type { KeptPasskeys } from "../passkeys/kept.js";
import { keptIn } from "../passkeys/kept-in.js";
import type { Webauthn } from "../passkeys/webauthn.js";
import type { AccountHolders } from "./account-holders.js";
import type { Answered, Asking } from "./passkey-asking.js";
import type { RefusalCode } from "./refusals.js";
import type { Visit } from "./router.js";

export interface PasskeyChecks {
  /** Counts the answer, and the passkey, as used when it is good. */
  whoIs(
    answered: Answered<"sign-in"> | Answered<"confirm">,
  ): Promise<Account | RefusalCode>;
  /** Counts the answer as used when it is good; nothing is kept yet. */
  made(visit: Visit, answered: AnsweredNew): Promise<NewPasskey | RefusalCode>;
}

type AnsweredNew = Answered<"create"> | Answered<"add"> | Answered<"recover">;

/** All there is to keep of one, but whose it is. */
export type NewPasskey = Omit<
  Parameters<Accounts["addPasskey"]>[0],
  "personId"
>;

export function createPasskeyChecks(deps: {
  readonly kept: Pick<KeptPasskeys, "accounts" | "database">;
  readonly webauthn: Pick<Webauthn, "saidBy" | "used" | "made">;
  readonly asking: Pick<Asking, "use">;
  /** How many answers are checked at once. */
  readonly gate: Gate;
  readonly holders: Pick<AccountHolders, "isDisabled">;
}): PasskeyChecks {
  const { asking, holders, webauthn } = deps;
  const { accounts, database } = deps.kept;

  return {
    async whoIs(answered) {
      const { answer, challenge, purpose } = answered;
      const said = webauthn.saidBy(answer);
      const passkey = said === null ? null : accounts.passkey(said.id);
      if (said === null || passkey === null) return "passkey-refused";
      const checked = deps.gate.run(() =>
        webauthn.used(answer, challenge, passkey),
      );
      if (checked === null) return "too-many-sign-ins";
      const now = await checked;
      if (now === null) return "passkey-refused";
      if (!asking.use(answered)) return "sign-in-not-started";
      // Read again, as an admin may have changed it while it was checked.
      return database.transaction(() => {
        const owner = accounts.passkey(said.id)?.personId;
        const account = owner === undefined ? null : accounts.byId(owner);
        if (account === null) return "passkey-refused";
        // A device may leave it out only where it was told which passkeys to
        // use (WebAuthn Level 3, 7.2, step 6).
        const isTheirs =
          said.handle === account.handle ||
          (said.handle === null && purpose.kind === "confirm");
        if (!isTheirs) return "passkey-refused";
        if (holders.isDisabled(account.personId)) return "person-disabled";
        accounts.countUse(said.id, now);
        return account;
      });
    },

    async made({ request }, answered) {
      const checked = deps.gate.run(() =>
        webauthn.made(answered.answer, answered.challenge),
      );
      if (checked === null) return "too-many-sign-ins";
      const made = await checked;
      if (made === null || !asking.use(answered)) return "passkey-not-made";
      return {
        ...made,
        name: browserName(request.headers["user-agent"]?.[0]),
        keptIn: keptIn(made.aaguid),
      };
    },
  };
}
