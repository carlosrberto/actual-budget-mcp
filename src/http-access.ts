// Who an HTTP request is from, and what answers it: the auth mode turns
// its headers into a principal's id, the pool into that principal's
// budget source, or either refuses. Only then is there a handler, one
// per principal and kept, whose tools can reach that one source. So a
// request refused here has started no worker and asked Actual nothing.

import type { EditableSource } from "./actual/types.js";
import type { Authenticator, RequestHeaders } from "./auth/types.js";
import type { Principal } from "./principals/map.js";
import type { PrincipalPool } from "./principals/pool.js";
import type { Access, McpHttpHandler } from "./transport/http.js";

export interface AccessDeps {
  readonly authenticator: Authenticator;
  readonly pool: PrincipalPool;
  /** Makes a principal's handler, over their source only. */
  readonly makeHandler: (
    principal: Pick<Principal, "id" | "writes">,
    source: EditableSource,
  ) => McpHttpHandler;
}

export function createAccess(
  deps: AccessDeps,
): (headers: RequestHeaders) => Promise<Access> {
  const handlers = new Map<string, McpHttpHandler>();
  return async (headers) => {
    const who = await deps.authenticator.authenticate(headers);
    if (who.kind !== "person") return who;
    const answer = deps.pool.sourceFor(who.principalId);
    if (!answer.ok) {
      return { kind: "forbidden", code: `${answer.reason}-principal` };
    }
    const { id, writes } = answer.principal;
    let handler = handlers.get(id);
    if (handler === undefined) {
      handler = deps.makeHandler({ id, writes }, answer.source);
      handlers.set(id, handler);
    }
    return { kind: "allowed", handler };
  };
}
