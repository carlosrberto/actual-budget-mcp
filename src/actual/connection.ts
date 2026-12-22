// Whether a connection is well formed, before anything reaches Actual:
// a plain function, without the library, so configuration can say which
// variable is wrong and the adapter can refuse the same things again.
// A reason names what is wrong and how to fix it, never the value.
//
// The shapes are the server's own (sync-server 26.12.0):
// - an API key: `src/util/validate-budget-session.ts`, `actual_` and
//   43 base64url characters;
// - a sync id (a file's `groupId`): `src/util/paths.ts`, `ID_REGEX`,
//   letters, digits, `_` and `-`. New ones are UUID v4
//   (`generateGroupId` in `src/app-sync.ts`), but the server accepts
//   any id of that shape, so this does too.

import type { ActualConnection, KeyConnection } from "./types.js";

const API_KEY = /^actual_[A-Za-z0-9_-]{43}$/;
const SYNC_ID = /^[a-zA-Z0-9_-]+$/;

/** Which part of a connection a problem is about. */
export type ConnectionField = "serverUrl" | "credential" | "syncId";

export interface ConnectionProblem {
  readonly field: ConnectionField;
  /** A fixed sentence: what is wrong and what to do; never the value. */
  readonly reason: string;
}

/** The first problem with a connection, or null when it is well formed. */
export function connectionProblem(
  connection: ActualConnection,
): ConnectionProblem | null {
  const problem = keyConnectionProblem(connection);
  if (problem !== null) return problem;
  const syncProblem = syncIdProblem(connection.syncId);
  return syncProblem === null ? null : { field: "syncId", reason: syncProblem };
}

/** The same for a server and a credential, with no budget chosen yet. */
export function keyConnectionProblem(
  connection: KeyConnection,
): ConnectionProblem | null {
  const urlProblem = serverUrlProblem(connection.serverUrl);
  if (urlProblem !== null) return { field: "serverUrl", reason: urlProblem };
  // The type allows API keys only; this is for configuration that
  // reaches here untyped.
  const credential = connection.credential as { kind?: unknown; key?: unknown };
  if (credential.kind !== "api-key") {
    return {
      field: "credential",
      reason:
        "Only an Actual API key is accepted: a server password opens every budget on the server, not one person's. Make an API key for this person's budget while signed in as them.",
    };
  }
  if (typeof credential.key !== "string" || !API_KEY.test(credential.key)) {
    return {
      field: "credential",
      reason:
        "It is not an Actual API key, which is actual_ followed by 43 letters, digits, - or _. A server password is not accepted: make an API key in Actual (Settings, General, Security, API keys).",
    };
  }
  return null;
}

/** What is wrong with a sync id, or null: for configuration that has no key yet. */
export function syncIdProblem(syncId: string): string | null {
  return SYNC_ID.test(syncId)
    ? null
    : "It is not a sync id, which has only letters, digits, - and _. Copy the Sync ID from Actual (Settings, Advanced).";
}

/** What is wrong with a server URL, or null: for configuration that has no key yet. */
export function serverUrlProblem(serverUrl: string): string | null {
  let url: URL;
  try {
    url = new URL(serverUrl);
  } catch {
    return "It is not a URL. Write it in full, with http:// or https://, as you open Actual in a browser.";
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return "It must start with http:// or https://.";
  }
  if (url.username !== "" || url.password !== "") {
    return "It must not carry a user or password.";
  }
  if (url.search !== "" || url.hash !== "") {
    return "It must not have a query (?) or a fragment (#).";
  }
  return null;
}

/** The server URL as the library takes it: parsed, no trailing slash. */
export function normalizedServerUrl(serverUrl: string): string {
  return new URL(serverUrl).href.replace(/\/+$/, "");
}
