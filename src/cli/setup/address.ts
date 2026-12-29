// Finds the Actual server at the address the user typed, before any key is
// asked for or sent.
//
// Read in sync-server 26.12.0 (src/app.ts): `GET /info` needs no session and
// answers `{ "build": { "name": "@actual-app/sync-server", "version" } }`,
// without the name and the version when it can't find its package.json.

import {
  normalizedServerUrl,
  serverUrlProblem,
} from "../../actual/connection.js";

const PACKAGE = "@actual-app/sync-server";
const TIMEOUT_MS = 10_000;
/** The first with API keys. */
const FIRST = { major: 26, minor: 12 };

export type FoundActual =
  | {
      readonly ok: true;
      readonly serverUrl: string;
      /** Null when the server doesn't say. */
      readonly version: string | null;
    }
  | { readonly ok: false; readonly problem: string };

export type Fetch = (
  url: string,
  init: { readonly redirect: "manual"; readonly signal: AbortSignal },
) => Promise<Response>;

/** What was typed, without what a page's address has after its path. */
const withoutQuery = (typed: string) => typed.trim().replace(/[?#].*$/, "");

/** What is wrong with an address before asking anything of it. */
export function addressProblem(typed: string): string | undefined {
  return serverUrlProblem(withoutQuery(typed)) ?? undefined;
}

/**
 * The Actual server there. The address is likely copied from the browser,
 * with the page that was open (`/budget`): if Actual isn't at that path, it
 * is looked for at the top.
 */
export async function findActual(
  typed: string,
  fetch: Fetch,
): Promise<FoundActual> {
  const problem = addressProblem(typed);
  if (problem !== undefined) return no(problem);
  const asTyped = normalizedServerUrl(withoutQuery(typed));
  const top = new URL(asTyped).origin;
  const found = await ask(asTyped, fetch);
  return found.ok || top === asTyped ? found : ask(top, fetch);
}

const no = (problem: string): FoundActual => ({ ok: false, problem });

const NOT_ACTUAL =
  "Something answers there, but it isn't an Actual server. Use the address you open Actual at in your browser.";

async function ask(
  serverUrl: string,
  fetch: Fetch,
  redirected = false,
): Promise<FoundActual> {
  let answer: Response;
  let body: unknown;
  try {
    answer = await fetch(`${serverUrl}/info`, {
      // Not followed: the key would go wherever it leads.
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    body = answer.status === 200 ? await answer.json() : null;
  } catch (thrown) {
    return no(
      thrown instanceof SyntaxError ? NOT_ACTUAL : whyUnreachable(thrown),
    );
  }
  if (answer.status >= 300 && answer.status < 400) {
    const to = destination(answer, serverUrl);
    if (to === null) return no(NOT_ACTUAL);
    const secure = sameButSecure(serverUrl, to);
    if (secure !== null && !redirected) return ask(secure, fetch, true);
    return no(
      `That address leads to ${to.origin}. If Actual is there, use that address. If it is a sign-in page in front of Actual, this program can't get past it.`,
    );
  }
  if (answer.status === 429) {
    return no(
      "Actual is refusing requests from this address for now: too many in a short time. Wait a minute, and try again.",
    );
  }
  return readInfo(serverUrl, body);
}

function destination(answer: Response, from: string): URL | null {
  return URL.parse(answer.headers.get("location") ?? "", `${from}/info`);
}

/** The same server over HTTPS, when that is all a redirect changes. */
function sameButSecure(from: string, to: URL): string | null {
  const was = new URL(`${from}/info`);
  return was.protocol === "http:" &&
    to.protocol === "https:" &&
    to.hostname === was.hostname &&
    to.pathname === was.pathname
    ? `${to.origin}${to.pathname.slice(0, -"/info".length)}`
    : null;
}

/** Node's and OpenSSL's codes for a certificate it won't trust. */
const CERTIFICATE = /CERT|SELF_SIGNED|UNABLE_TO_(GET|VERIFY)/;

function whyUnreachable(thrown: unknown): string {
  // `fetch` throws a TypeError whose cause has the system's code.
  const code = (thrown as { cause?: { code?: unknown } }).cause?.code;
  return typeof code === "string" && CERTIFICATE.test(code)
    ? "Node doesn't trust the certificate there. If you made it yourself, set NODE_EXTRA_CA_CERTS to the file of your certificate authority, and run setup again."
    : "Nothing answers there. Check the address, and that this computer can open it in a browser.";
}

function readInfo(serverUrl: string, body: unknown): FoundActual {
  const build = (body as { build?: unknown } | null)?.build;
  if (typeof build !== "object" || build === null) return no(NOT_ACTUAL);
  const { name, version } = build as { name?: unknown; version?: unknown };
  if (name !== undefined && name !== PACKAGE) return no(NOT_ACTUAL);
  const numbers =
    typeof version === "string"
      ? /^(\d{1,4})\.(\d{1,4})(\.\d{1,4})?/.exec(version)
      : null;
  if (numbers === null) return { ok: true, serverUrl, version: null };
  const [text, major, minor] = numbers;
  const isOld =
    Number(major) < FIRST.major ||
    (Number(major) === FIRST.major && Number(minor) < FIRST.minor);
  return isOld
    ? no(
        `That is Actual ${text}, which has no API keys. Update it to ${FIRST.major}.${FIRST.minor} or later, and try again.`,
      )
    : { ok: true, serverUrl, version: text };
}
