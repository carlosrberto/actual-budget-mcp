// Who a verified token is for: the value of one claim, which the
// configuration names, matched with the people of the principals file.
//
// The claim is `sub` unless configured: with the issuer, the only one a
// provider promises never to change or give to someone else (OpenID
// Connect Core 1.0, section 5.7). Its value is compared as it is, however
// a provider builds it: nothing is decoded. Where that value is awkward to
// find or to keep, another claim is named instead.
//
// A claim is named by its name, or, when it is inside another, by a JSON
// Pointer (RFC 6901), which starts with `/`: `/federated_claims/user_id`.
// A name may have dots and slashes in it, as `https://…` ones do, so those
// mean nothing here.

/** Where a claim is: the names to follow, from the top. */
export type ClaimPath = readonly string[];

/** The path a configured claim means, or null when it is malformed. */
export function claimPath(text: string): ClaimPath | null {
  if (text === "" || text.trim() !== text) return null;
  if (!text.startsWith("/")) return [text];
  const parts = text.slice(1).split("/");
  // RFC 6901, section 3: `~` only as `~0` or `~1`.
  if (parts.some((part) => part === "" || /~(?![01])/.test(part))) return null;
  return parts.map((part) => part.replaceAll("~1", "/").replaceAll("~0", "~"));
}

export type Identified =
  | { readonly kind: "person"; readonly principalId: string }
  | {
      readonly kind: "forbidden";
      readonly code:
        | "claim-missing"
        | "email-not-verified"
        | "unknown-identity"
        | "ambiguous-identity";
    };

/** `people` has each person's identity at the provider, and their id here. */
export function personOf(
  claims: Readonly<Record<string, unknown>>,
  path: ClaimPath,
  people: ReadonlyMap<string, string>,
): Identified {
  const values = textsAt(claims, path);
  if (values === null) return { kind: "forbidden", code: "claim-missing" };
  // At a provider where people sign up by themselves, anyone can type
  // anyone's address; `email_verified` is its word that it checked
  // (OpenID Connect Core 1.0, section 5.1).
  if (isEmail(path) && claims.email_verified !== true) {
    return { kind: "forbidden", code: "email-not-verified" };
  }
  const found = new Set(
    values
      .map((value) => people.get(value))
      .filter((principalId) => principalId !== undefined),
  );
  const [principalId, ...others] = found;
  if (principalId === undefined) {
    return { kind: "forbidden", code: "unknown-identity" };
  }
  if (others.length > 0) {
    return { kind: "forbidden", code: "ambiguous-identity" };
  }
  return { kind: "person", principalId };
}

function isEmail(path: ClaimPath): boolean {
  return path.length === 1 && path[0] === "email";
}

/** A claim's text, or each of a list's; null when it is anything else, or not there. */
function textsAt(
  claims: Readonly<Record<string, unknown>>,
  path: ClaimPath,
): readonly string[] | null {
  let value: unknown = claims;
  for (const name of path) {
    if (
      typeof value !== "object" ||
      value === null ||
      Array.isArray(value) ||
      !Object.hasOwn(value, name)
    ) {
      return null;
    }
    value = (value as Record<string, unknown>)[name];
  }
  const values = Array.isArray(value) ? value : [value];
  return values.every((text) => typeof text === "string") ? values : null;
}
