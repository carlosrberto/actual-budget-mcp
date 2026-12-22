// The keys an OIDC provider signs with: found through its discovery
// document, kept, and read again when they may have changed.
//
// - Discovery: `<issuer>/.well-known/openid-configuration`, whose
//   `issuer` must be exactly the one configured (OpenID Connect Discovery
//   1.0, sections 4.1 and 4.3), names the key set (`jwks_uri`). Both are
//   read together each time, so a provider that moves its keys is
//   followed.
// - The keys are used for MAX_AGE_MS at most, so one the provider
//   withdrew stops working here. Without the provider, after that, no
//   token can be checked: an outage, never a pass.
// - A token that names a key we don't have may mean a rotation, so they
//   are read again. Anyone can send such a token, so not more often than
//   REREAD_PAUSE_MS; requests at the same time share one reading.
// - In between, a key first asked for since the last reading may be new,
//   and we say that we can't tell: a client told that its token is bad
//   would throw away a good one. One asked for before that reading, which
//   didn't bring it, isn't the provider's, and its token is bad. So any
//   reading settles every key asked for until then, whoever caused it:
//   made-up ones can't keep a withdrawn one waiting.
// - A reading that fails is tried again after FAILED_PAUSE_MS, however
//   many ask meanwhile. It leaves the keys we have in use.
//
// jose's own `createRemoteJWKSet` (6.3.1, dist/webapi/jwks/remote.js)
// reads the clock and the network itself, and doesn't do discovery; its
// `createLocalJWKSet` (jwks/local.js), used here, picks the key: by `kid`
// if the token has one, by the type its algorithm needs, never a secret
// one, and refuses to choose between two.

import {
  createLocalJWKSet,
  errors,
  type JSONWebKeySet,
  type JWTVerifyGetKey,
} from "jose";
import { limitedText, TooLargeError } from "./limited-text.js";
import { secureUrl } from "./secure-url.js";

export const MAX_AGE_MS = 10 * 60_000;
export const REREAD_PAUSE_MS = 30_000;
export const FAILED_PAUSE_MS = 5000;
/** For each of the two documents. */
const FETCH_TIMEOUT_MS = 5000;
/** For each too: far more than any provider's, and little to hold. */
export const MAX_DOCUMENT_BYTES = 1024 * 1024;

/**
 * How many keys we don't have are remembered as asked for; past it the
 * oldest is forgotten, and is a "can't tell" again until a reading. Anyone
 * can name one, so there is a limit.
 */
export const MAX_ASKED = 1000;

export type ProviderProblem =
  /** No answer, or not a 200. */
  | "provider-unreachable"
  /** It answered something else than the documents of this issuer. */
  | "provider-misconfigured"
  /** A key we don't have, too soon after a reading to look for it again. */
  | "key-not-known-yet";

/** The provider's keys can't be had now; says nothing of the token. */
export class ProviderError extends Error {
  override readonly name = "ProviderError";
  constructor(readonly code: ProviderProblem) {
    super(code);
  }
}

export interface ProviderDeps {
  readonly fetch: typeof globalThis.fetch;
  readonly now: () => Date;
}

export interface ProviderKeys {
  /**
   * Finds the key a token says it was signed with. Rejects with a
   * ProviderError when the keys can't be had, and with one of jose's
   * errors when they can and none fits.
   */
  readonly find: JWTVerifyGetKey;
  /** Has the keys, reading them if need be; why it can't, or null. */
  readonly check: () => Promise<ProviderProblem | null>;
}

export function createProviderKeys(
  issuer: string,
  deps: ProviderDeps,
): ProviderKeys {
  let held: { readonly find: JWTVerifyGetKey; readonly at: number } | null =
    null;
  let last: { readonly at: number; readonly failure: ProviderError | null } = {
    at: Number.NEGATIVE_INFINITY,
    failure: null,
  };
  let reading: Promise<void> | null = null;
  /** How many readings brought keys. */
  let readings = 0;
  /** Each key we didn't have, by `kid`, and `readings` when first asked for. */
  const asked = new Map<string | undefined, number>();
  const firstAsked = (kid: string | undefined, now: number) => {
    const first = asked.get(kid) ?? now;
    asked.set(kid, first);
    if (asked.size > MAX_ASKED) asked.delete(asked.keys().next().value);
    return first;
  };

  /** False too when the clock went back: then nothing is known. */
  const within = (at: number, lengthMs: number) => {
    const age = deps.now().getTime() - at;
    return age >= 0 && age < lengthMs;
  };
  const current = () =>
    held !== null && within(held.at, MAX_AGE_MS) ? held.find : null;

  const read = async () => {
    let failure: ProviderError | null = null;
    try {
      const find = await readKeys(issuer, deps.fetch);
      held = { find, at: deps.now().getTime() };
      readings += 1;
    } catch (thrown) {
      failure =
        thrown instanceof ProviderError
          ? thrown
          : new ProviderError("provider-misconfigured");
    }
    last = { at: deps.now().getTime(), failure };
  };
  /** Reads them again, or joins a reading under way; false if it is too soon. */
  const readAgain = async (): Promise<boolean> => {
    if (reading === null) {
      const pause = last.failure === null ? REREAD_PAUSE_MS : FAILED_PAUSE_MS;
      if (within(last.at, pause)) return false;
      reading = read().finally(() => {
        reading = null;
      });
    }
    await reading;
    return true;
  };

  const check = async () => {
    if (current() === null) await readAgain();
    if (current() !== null) return null;
    return last.failure?.code ?? "provider-unreachable";
  };

  const find: JWTVerifyGetKey = async (header, token) => {
    const justRead = current() === null && (await readAgain());
    const known = current();
    if (known === null) {
      throw last.failure ?? new ProviderError("provider-unreachable");
    }
    try {
      return await known(header, token);
    } catch (thrown) {
      if (!(thrown instanceof errors.JWKSNoMatchingKey)) throw thrown;
      // One just read for this very token was asked for before it.
      const first = firstAsked(header.kid, justRead ? readings - 1 : readings);
      if (justRead) throw thrown;
      await readAgain();
      // The key may be one we failed to hear of.
      if (last.failure !== null) throw last.failure;
      if (first === readings) throw new ProviderError("key-not-known-yet");
      return (current() ?? known)(header, token);
    }
  };

  return { find, check };
}

async function readKeys(
  issuer: string,
  fetch: typeof globalThis.fetch,
): Promise<JWTVerifyGetKey> {
  const discovery = await readJson(
    `${issuer.replace(/\/$/, "")}/.well-known/openid-configuration`,
    fetch,
  );
  const { issuer: named, jwks_uri: keysUrl } = discovery;
  if (
    named !== issuer ||
    typeof keysUrl !== "string" ||
    !mayHoldKeysOf(issuer, keysUrl)
  ) {
    throw new ProviderError("provider-misconfigured");
  }
  const keys = await readJson(keysUrl, fetch);
  // Throws when it isn't a key set.
  return createLocalJWKSet(keys as unknown as JSONWebKeySet);
}

/**
 * Plain http, which is only ever to this machine, only for a provider
 * that is on it too: another's document mustn't aim a request at us.
 */
function mayHoldKeysOf(issuer: string, keysUrl: string): boolean {
  const url = secureUrl(keysUrl);
  if (url === null) return false;
  return url.protocol === "https:" || issuer.startsWith("http:");
}

async function readJson(
  url: string,
  fetch: typeof globalThis.fetch,
): Promise<Record<string, unknown>> {
  let text: string;
  try {
    const response = await fetch(url, {
      headers: { Accept: "application/json" },
      // The address was checked; where it redirects to wasn't.
      redirect: "manual",
      // Of the body too, not only of its first byte.
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (response.status !== 200) {
      // Not waited for, whatever becomes of it: nothing more is read.
      response.body?.cancel().catch(() => undefined);
      throw new ProviderError("provider-unreachable");
    }
    text = await limitedText(response, MAX_DOCUMENT_BYTES);
  } catch (thrown) {
    throw new ProviderError(
      thrown instanceof TooLargeError
        ? "provider-misconfigured"
        : "provider-unreachable",
    );
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new ProviderError("provider-misconfigured");
  }
  if (typeof value !== "object" || value === null) {
    throw new ProviderError("provider-misconfigured");
  }
  return value as Record<string, unknown>;
}
