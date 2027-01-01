// What an ID token's claims say of someone, by the rule whoever runs the
// server set (decision 0023): who they are, what to call them, whether they
// may enroll, and whether they are an admin.

import { type ClaimPath, claimName, claimValueOf } from "../auth/claim.js";
import type { Provider } from "../passkeys/provider-links.js";
import { isIdentity } from "../principals/map.js";
import type { RuleConfig } from "./config.js";
import type { Who } from "./people.js";

/** What the rule says of someone; of a visitor of the page, among the rest. */
export interface RulesVisitor {
  readonly who: Who;
  /** What to call them; never compared with anything. */
  readonly label: string;
  readonly mayEnroll: boolean;
  readonly isAdmin: boolean;
}

export type Judged =
  | { readonly kind: "visitor"; readonly visitor: RulesVisitor }
  | { readonly kind: "refused"; readonly code: JudgedRefusal };

export type JudgedRefusal =
  | "claim-missing"
  | "email-not-verified"
  /** The claim that says who they are is a list: a group's, not a person's. */
  | "identity-is-a-list"
  /** Not one line of printable text, or too long, to keep as it is. */
  | "identity-not-plain-text";

type Claims = Readonly<Record<string, unknown>>;

/** The provider as who someone is there has it. */
export const providerIn = ({
  issuer,
  claim,
}: {
  readonly issuer: string;
  readonly claim: ClaimPath;
}): Provider => ({ issuer, claim: claimName(claim) });

/** `identity` is the `oidc` mode's: the same person as at `/mcp`. */
export function judge(
  claims: Claims,
  identity: { readonly issuer: string; readonly claim: ClaimPath },
  rule: RuleConfig,
): Judged {
  const said = claimValueOf(claims, identity.claim);
  if (said.kind === "forbidden") return { kind: "refused", code: said.code };
  if (typeof said.value !== "string") {
    return { kind: "refused", code: "identity-is-a-list" };
  }
  if (said.value === "") return { kind: "refused", code: "claim-missing" };
  if (!isIdentity(said.value)) {
    return { kind: "refused", code: "identity-not-plain-text" };
  }
  const values = valuesOf(claims, rule.claim);
  return {
    kind: "visitor",
    visitor: {
      who: { ...providerIn(identity), identity: said.value },
      label: labelOf(claims),
      mayEnroll: rule.allowed.some((value) => values.includes(value)),
      isAdmin: rule.admins.some((value) => values.includes(value)),
    },
  };
}

/** The values the rule is about; none when the claim can't be used. */
function valuesOf(claims: Claims, claim: ClaimPath): readonly string[] {
  const said = claimValueOf(claims, claim);
  if (said.kind === "forbidden") return [];
  return typeof said.value === "string" ? [said.value] : said.value;
}

const MAX_LABEL = 100;

const labelOf = (claims: Claims) =>
  firstOf(claims, ["name", "preferred_username", "email"]);

/** What tells their account there from another of theirs. */
export const accountLabelOf = (claims: Claims, { identity }: Who): string =>
  firstOf(claims, ["email", "preferred_username", "name"]) ||
  shownName(identity);

/** The first there is, as one short line of what can be seen. */
function firstOf(claims: Claims, names: readonly string[]): string {
  for (const name of names) {
    const value = claims[name];
    if (typeof value !== "string") continue;
    const seen = shownName(value);
    if (seen !== "") return seen;
  }
  return "";
}

/** A name as one short line of what can be seen; empty for none. */
export function shownName(name: string): string {
  // \p{C} has the marks that turn text around, too.
  const seen = name.replace(/[\p{C}\p{Zl}\p{Zp}]/gu, "").trim();
  return [...seen].slice(0, MAX_LABEL).join("");
}
