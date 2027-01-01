// Where each part of it is, for an app's servers and for a browser, which may
// have an address of their own (decision 0054). This server sees every path
// at the root, as it does `/mcp`; whoever asks, under whatever the public
// address has before it.

import { MCP_PATH } from "../transport/paths.js";

/** The paths as this server is asked for them. */
export const AUTHORIZE_PATH = "/authorize";
export const TOKEN_PATH = "/token";
export const REVOKE_PATH = "/revoke";

/**
 * Which requests the maker of tokens answers, and whether a page of any site
 * may make one: at `/token` and `/revoke` no cookie counts, so whoever asks
 * has to have a code or a token already.
 */
export function takes(
  method: string,
  path: string,
): { readonly anyOrigin: boolean } | null {
  if (path === TOKEN_PATH || path === REVOKE_PATH) {
    // OPTIONS is a browser's question before a page's POST.
    return method === "POST" || method === "OPTIONS"
      ? { anyOrigin: true }
      : null;
  }
  const isAuthorize =
    path === AUTHORIZE_PATH || path.startsWith(`${AUTHORIZE_PATH}/`);
  return isAuthorize && method === "GET" ? { anyOrigin: false } : null;
}

/** RFC 8414, section 3.1: it goes between an issuer's host and its path. */
const SERVER_METADATA = "/.well-known/oauth-authorization-server";

export interface Addresses {
  /** This server as a maker of tokens: its public address, without `/mcp`. */
  readonly issuer: string;
  /** The address the tokens are for, as users give it to their app. */
  readonly resource: string;
  /** What the public paths have before them; empty, as a rule. */
  readonly publicPrefix: string;
  /** Where a browser opens its pages, without a path after it. */
  readonly browserBase: string;
  /**
   * The host that alone has the browser's pages, when it isn't the public
   * one; null when both are the same.
   */
  readonly browserHost: string | null;
  readonly authorize: string;
  readonly token: string;
  readonly revoke: string;
  /** The path of the document that says all of this. */
  readonly metadataPath: string;
}

/** `browserUrl` is the browser's own address, when it has one. */
export function addressesOf(
  publicUrl: string,
  browserUrl: string | null,
): Addresses {
  const { origin, pathname, host } = new URL(publicUrl);
  const publicPrefix = pathname.slice(0, -MCP_PATH.length);
  const issuer = `${origin}${publicPrefix}`;
  const browserBase = browserUrl ?? issuer;
  const browserHost = new URL(browserBase).host;
  return {
    issuer,
    resource: publicUrl,
    publicPrefix,
    browserBase,
    browserHost: browserHost === host ? null : browserHost,
    authorize: `${browserBase}${AUTHORIZE_PATH}`,
    token: `${issuer}${TOKEN_PATH}`,
    revoke: `${issuer}${REVOKE_PATH}`,
    metadataPath: `${SERVER_METADATA}${publicPrefix}`,
  };
}
