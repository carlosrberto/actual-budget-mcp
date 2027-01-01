// What an app is here, and where it may be sent back to. An app says who it
// is by a document at an address of its maker (document.ts), or an admin
// added it (app-rows.ts); the rest of this layer doesn't mind which.

/** An app that may ask someone for their budgets. */
export interface App {
  /** Its client ID. Not a secret: it says which app asks, and proves nothing. */
  readonly id: string;
  readonly name: string;
  readonly returnAddresses: readonly string[];
  /** SHA-256 of its secret, for one that was given one. */
  readonly secretHash: string | null;
}

/** An app's document can't be read now: nothing is known of the app. */
export class AppUnreadableError extends Error {
  override readonly name = "AppUnreadableError";
  /** `code` is for the log: fixed text, never the address. */
  constructor(readonly code: string) {
    super(`The app's document can't be read: ${code}.`);
  }
}

/** Whoever runs the server lets only some apps ask, and this isn't one. */
export class AppNotAllowedError extends Error {
  override readonly name = "AppNotAllowedError";
}

/** Hosts whose apps the page asks about without a warning. */
const KNOWN_HOSTS: ReadonlySet<string> = new Set(["claude.ai", "chatgpt.com"]);

/**
 * The documents of the apps people use the most (docs/clients/). That they
 * can be read is never up to how many others a stranger has this server read.
 */
const KNOWN_DOCUMENTS: ReadonlySet<string> = new Set([
  "https://claude.ai/oauth/mcp-oauth-client-metadata",
  "https://claude.ai/oauth/claude-code-client-metadata",
  "https://chatgpt.com/oauth/client.json",
]);

export const isKnownDocument = (address: string): boolean =>
  KNOWN_DOCUMENTS.has(address);

/** The host of an app's document; null for one that an admin added. */
export function documentHost(appId: string): string | null {
  const url = URL.parse(appId);
  return url?.protocol === "https:" ? url.hostname : null;
}

export const isKnownHost = (host: string): boolean => KNOWN_HOSTS.has(host);

/**
 * This computer's own, by the two names an app on it uses. Only there may
 * the port differ from the app's own address, as the system picks one each
 * time (RFC 8252, section 7.3); the library does that comparison
 * (oidc-provider 9.16.4, lib/models/client.js, `stripLoopbackPort`).
 */
const THIS_COMPUTER: ReadonlySet<string> = new Set(["localhost", "127.0.0.1"]);

/**
 * This computer's by another name, which no app here may use. The library
 * refuses a whole app for one `https` address with it (oidc-provider 9.16.4,
 * lib/helpers/client_schema.js, `redirectUris`), and a page's policy has no
 * way to say it, so that no form could lead there.
 */
const NOT_A_HOST_HERE = "[::1]";

/** Whether an app's answer stays on the computer of whoever allowed it. */
export const isThisComputer = (host: string): boolean =>
  THIS_COMPUTER.has(host);

/** What a browser would run or show, rather than open an app with. */
const NEVER_A_WAY_BACK = new Set([
  "about:",
  "blob:",
  "data:",
  "file:",
  "filesystem:",
  "ftp:",
  "javascript:",
  "vbscript:",
  "view-source:",
  "ws:",
  "wss:",
]);

const MAX_ADDRESS = 2000;

/**
 * Whether an app may be sent back to an address: `https`, or `http` on the
 * person's own computer. With `ownScheme`, also one that opens an app there,
 * such as `cursor://…`: any app on it can claim the same, so it is only for
 * one that an admin added.
 */
export function isReturnAddress(
  text: string,
  { ownScheme = false }: { readonly ownScheme?: boolean } = {},
): boolean {
  const url = URL.parse(text);
  if (
    url === null ||
    text.length > MAX_ADDRESS ||
    /[\s\p{C}#\\]/u.test(text) ||
    url.username !== "" ||
    url.password !== "" ||
    url.hostname === NOT_A_HOST_HERE
  ) {
    return false;
  }
  if (url.protocol === "https:") return !isThisComputer(url.hostname);
  if (url.protocol === "http:") return isThisComputer(url.hostname);
  return (
    ownScheme &&
    !NEVER_A_WAY_BACK.has(url.protocol) &&
    /^[a-z][a-z0-9+.-]*:\/\/[^/]/.test(text)
  );
}

/** What to call the place an app is sent back to: its host, or its scheme. */
export function returnHostOf(address: string): string {
  const { protocol, hostname } = new URL(address);
  return protocol === "https:" || protocol === "http:"
    ? hostname
    : `${protocol}//`;
}

const MAX_NAME = 60;

/** A name as one short line of what can be seen; empty when there is none. */
export function appNameFrom(text: string): string {
  // \p{C} has the marks that turn text around, too.
  const seen = text.replace(/[\p{C}\p{Z}]+/gu, " ").trim();
  return [...seen].slice(0, MAX_NAME).join("").trim();
}
