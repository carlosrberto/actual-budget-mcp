// When someone last signed in at the provider, by its ID token. A provider may
// bring back whoever it remembers, without asking them anything, so that they
// came back says nothing of who is at the keyboard now. `auth_time` does
// (OpenID Connect Core 1.0, section 2). It must be there when `max_age` was
// asked for (section 3.1.2.1), and may be left out otherwise.

import { CLOCK_SKEW_SECONDS } from "./access-token.js";

/** In milliseconds, never after now; null when it doesn't say, or can't be. */
export function signedInAt(
  claims: Readonly<Record<string, unknown>>,
  now: Date,
): number | null {
  const { auth_time: seconds } = claims;
  if (typeof seconds !== "number" || !Number.isFinite(seconds)) return null;
  const at = seconds * 1000;
  if (at < 0 || at > now.getTime() + CLOCK_SKEW_SECONDS * 1000) return null;
  return Math.min(at, now.getTime());
}
