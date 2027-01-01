// The page's cookies. `__Host-` in a name has the browser refuse one that
// isn't `Secure`, has a `Domain`, or a `Path` other than `/`: so nothing on
// a sibling name can plant one here.

import type { RequestHeaders } from "./auth/types.js";

export const SESSION_COOKIE = "__Host-abm-session";
export const SIGN_IN_COOKIE = "__Host-abm-sign-in";
/**
 * The apps' requests that wait in this browser, sealed
 * (connections/waiting-requests.ts). So each is only ever allowed in the
 * browser that brought it: someone who started a request of their own could
 * otherwise send its link to another person, whose "Allow" would then give
 * the sender that person's budgets.
 */
export const BROWSER_COOKIE = "__Host-abm-connect";

/**
 * What binds a question for a passkey to the browser that was asked
 * (passkeys/asked.ts): random, and nobody's name.
 */
export const PASSKEY_COOKIE = "__Host-abm-passkey";

const ATTRIBUTES = "Path=/; Secure; HttpOnly; SameSite=Lax";

/** One that goes when the browser closes, or after `maxAgeMs`. */
export function setCookie(
  name: string,
  value: string,
  maxAgeMs?: number,
): string {
  const age =
    maxAgeMs === undefined ? "" : `; Max-Age=${Math.floor(maxAgeMs / 1000)}`;
  return `${name}=${value}; ${ATTRIBUTES}${age}`;
}

export function clearCookie(name: string): string {
  return setCookie(name, "", 0);
}

/** The cookie's value; null when there is none, or more than one. */
export function cookieOf(headers: RequestHeaders, name: string): string | null {
  const values = (headers.cookie ?? [])
    .flatMap((header) => header.split(";"))
    .map((pair) => pair.trim())
    .filter((pair) => pair.startsWith(`${name}=`))
    .map((pair) => pair.slice(name.length + 1));
  const [value] = values;
  return values.length === 1 && value ? value : null;
}
