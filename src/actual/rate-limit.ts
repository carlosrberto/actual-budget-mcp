// Whether the Actual server is refusing this address for its rate
// limit. Actual's library loses the status on the way: a 429 on
// `/account/validate` becomes an offline user (`getUser` in
// @actual-app/api 26.12.0, dist/index.js), and one on
// `/sync/list-user-files` a null file list (`listRemoteFiles`), which
// surface as `network-failure` or `budget-not-found`. So after a failed
// open the adapter asks the server itself.
//
// Read in sync-server 26.12.0 (src/app.ts): one `express-rate-limit`
// in front of every route, 500 requests a minute per address, with
// standard headers (`RateLimit-Policy: 500;w=60`, `Retry-After`).
// `/health` is behind it like every route, needs no credential, and
// answers 200 otherwise: this asks there and sends nothing else.

export interface RateLimited {
  /** The server's Retry-After, in whole seconds, when it gave one. */
  readonly retryAfterSeconds?: number;
}

/** Whether the server at `serverUrl` answers 429; never throws. */
export async function rateLimitOf(
  serverUrl: string,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = 3000,
): Promise<RateLimited | null> {
  try {
    const response = await fetchImpl(`${serverUrl}/health`, {
      signal: AbortSignal.timeout(timeoutMs),
    });
    await response.body?.cancel();
    if (response.status !== 429) return null;
    const retryAfter = response.headers.get("retry-after")?.trim() ?? "";
    return /^\d{1,6}$/.test(retryAfter)
      ? { retryAfterSeconds: Number(retryAfter) }
      : {};
  } catch {
    return null;
  }
}
