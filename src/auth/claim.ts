// Who a verified token is of: the value of one claim, which the
// configuration names. Whose value that is here, the directory says
// (src/principals/directory.ts).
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

/** A path as one text, the same however it was typed: a name, or a pointer. */
export function claimName(path: ClaimPath): string {
  const [name] = path;
  if (path.length === 1 && name !== undefined && !name.startsWith("/")) {
    return name;
  }
  return path
    .map((part) => `/${part.replaceAll("~", "~0").replaceAll("/", "~1")}`)
    .join("");
}

export type ClaimValue =
  | {
      readonly kind: "value";
      /** A list stays one, even of one value: it isn't one person's. */
      readonly value: string | readonly string[];
    }
  | {
      readonly kind: "forbidden";
      readonly code: "claim-missing" | "email-not-verified";
    };

/** What a claim says of who the token is of, or why it can't be used. */
export function claimValueOf(
  claims: Readonly<Record<string, unknown>>,
  path: ClaimPath,
): ClaimValue {
  const value = textOrTexts(claimAt(claims, path), path);
  if (value === null) return { kind: "forbidden", code: "claim-missing" };
  // At a provider where people sign up by themselves, anyone can type
  // anyone's address; `email_verified`, next to it, is its word that it
  // checked (OpenID Connect Core 1.0, section 5.1).
  const verified = [...path.slice(0, -1), "email_verified"];
  if (path.at(-1) === "email" && claimAt(claims, verified) !== true) {
    return { kind: "forbidden", code: "email-not-verified" };
  }
  return { kind: "value", value };
}

/** What is at a path, or undefined. */
function claimAt(
  claims: Readonly<Record<string, unknown>>,
  path: ClaimPath,
): unknown {
  let value: unknown = claims;
  for (const name of path) {
    if (
      typeof value !== "object" ||
      value === null ||
      Array.isArray(value) ||
      !Object.hasOwn(value, name)
    ) {
      return undefined;
    }
    value = (value as Record<string, unknown>)[name];
  }
  return value;
}

/** One person's by definition (OpenID Connect Core 1.0, section 5.1): never a list. */
const NEVER_A_LIST = new Set(["sub", "email"]);

/** A claim's text, or a list's texts; null when it is anything else, or not there. */
function textOrTexts(
  value: unknown,
  path: ClaimPath,
): string | readonly string[] | null {
  if (typeof value === "string") return value;
  if (!Array.isArray(value) || NEVER_A_LIST.has(path.at(-1) ?? "")) return null;
  return value.every((text) => typeof text === "string") ? value : null;
}
