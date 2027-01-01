// The checks a request to the page passes before anything is done for it
// (decision 0022), but for its session. Each gives a refusal's code, or
// null to go on.

import type { RequestHeaders } from "../auth/types.js";

export const MAX_FORM_BYTES = 8 * 1024;

export type CheckCode =
  | "host-not-public"
  | "cross-site"
  | "origin-not-ours"
  | "not-a-form"
  | "body-too-large"
  | "unexpected-field"
  | "bad-form-token";

/** The one value a header was sent with; null for none, or for several. */
const only = (headers: RequestHeaders, name: string): string | null => {
  const values = headers[name] ?? [];
  return values.length === 1 ? (values[0] ?? null) : null;
};

/** Whether a request names this host, and its port if it isn't the usual. */
export const isAskedBy = (headers: RequestHeaders, host: string): boolean =>
  only(headers, "host")?.toLowerCase() === host;

/**
 * Asked for by the page's own address: the page is not served under another
 * name, this machine's own included.
 */
export function checkHost(
  headers: RequestHeaders,
  page: URL,
): CheckCode | null {
  return isAskedBy(headers, page.host) ? null : "host-not-public";
}

/**
 * Sent by a page of ours: every browser says where a form comes from, and
 * none lets a page say it for another. So one that doesn't say is refused.
 */
export function checkOwnForm(
  headers: RequestHeaders,
  page: URL,
): CheckCode | null {
  const site = headers["sec-fetch-site"];
  if (site !== undefined && only(headers, "sec-fetch-site") !== "same-origin") {
    return "cross-site";
  }
  if (only(headers, "origin") !== page.origin) return "origin-not-ours";
  const type = only(headers, "content-type")?.split(";")[0]?.trim();
  return type?.toLowerCase() === "application/x-www-form-urlencoded"
    ? null
    : "not-a-form";
}

export type Form = Readonly<Record<string, string>>;

/**
 * The fields expected, each of them once, and no other; or null. A browser
 * leaves out a checkbox that isn't checked: such a one is in `optional`.
 */
export function formOf(
  body: string,
  fields: readonly string[],
  optional: readonly string[] = [],
): Form | null {
  const sent = [...new URLSearchParams(body)];
  const names = new Set(sent.map(([name]) => name));
  return names.size === sent.length &&
    fields.every((name) => names.has(name)) &&
    [...names].every((name) => fields.includes(name) || optional.includes(name))
    ? Object.fromEntries(sent)
    : null;
}
