// Requests that someone else answers whole, as `node:http` has them: the
// maker of tokens, whose library reads the body and writes the answer
// itself. The `Host` check of http.ts comes before; what else there is to
// check, and the log's line for a refusal, are theirs.

import type { IncomingMessage, ServerResponse } from "node:http";

export interface HandedOver {
  /** Whether a request is theirs; null, and it goes on as any other. */
  takes(
    method: string,
    path: string,
  ): {
    /**
     * Whether any site's page may ask: only where no cookie counts, so that
     * a page has nothing here that it didn't have before.
     */
    readonly anyOrigin: boolean;
  } | null;
  handle(request: IncomingMessage, response: ServerResponse): Promise<void>;
}
