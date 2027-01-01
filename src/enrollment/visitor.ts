// Someone who signed in to the page: what the provider's rule or their account
// says of them (rule.ts, account-holders.ts), and what only their session knows.

import type { Who } from "./people.js";
import type { RulesVisitor } from "./rule.js";

export interface Visitor extends RulesVisitor {
  /**
   * `mayEnroll` is what a provider said some time ago, and not now: it lets
   * them do no more, and ends nothing.
   */
  readonly isOfBefore?: true;
  /**
   * Who they are at the provider, and whether it makes them an admin, where the
   * session began there and who they are here is an account.
   */
  readonly cameAs?: { readonly who: Who; readonly isAdmin: boolean };
  /** They have no account, where people do: all that is known is `who`. */
  readonly isGuest?: true;
}

/** Whether the provider said just now that the rule doesn't let them in. */
export const isRefusedNow = ({
  mayEnroll,
  isOfBefore,
}: Pick<Visitor, "mayEnroll" | "isOfBefore">): boolean =>
  !mayEnroll && isOfBefore !== true;
