// Who an HTTP request is from, and what answers it: the auth mode turns
// its headers into a person's id, the pool into that person's budget
// source as they are now, or either refuses. Only then is there a handler,
// one per source and kept as long as it, whose tools can reach that one
// source. So a request refused here has started no worker and asked Actual
// nothing, and a person who changed gets a handler made for what they are
// now.

import type { EditableSource } from "./actual/types.js";
import type { Authenticator, RequestHeaders } from "./auth/types.js";
import type { Person } from "./principals/directory.js";
import type { PrincipalPool } from "./principals/pool.js";
import type { Access, McpHttpHandler } from "./transport/http.js";

export interface AccessDeps {
  readonly authenticator: Authenticator;
  readonly pool: Pick<PrincipalPool, "sourceFor">;
  /** Makes a person's handler, over their source only. */
  readonly makeHandler: (
    person: Pick<Person, "id" | "writes">,
    source: EditableSource,
  ) => McpHttpHandler;
}

export function createAccess(
  deps: AccessDeps,
): (headers: RequestHeaders) => Promise<Access> {
  // By source, which is by person and revision; gone when the pool lets
  // the source go. Not closed then: that would cut the answer of a call
  // whose worker was stopped, which says so by itself.
  const handlers = new WeakMap<EditableSource, McpHttpHandler>();
  return async (headers) => {
    const who = await deps.authenticator.authenticate(headers);
    if (who.kind !== "person") return who;
    const answer = deps.pool.sourceFor(who.principalId);
    if (!answer.ok) {
      switch (answer.reason) {
        case "unavailable":
          return { kind: "unavailable", code: answer.code };
        case "refused":
          return { kind: "forbidden", code: answer.code };
        default:
          return { kind: "forbidden", code: `${answer.reason}-principal` };
      }
    }
    const { id, writes } = answer.person;
    let handler = handlers.get(answer.source);
    if (handler === undefined) {
      handler = deps.makeHandler({ id, writes }, answer.source);
      handlers.set(answer.source, handler);
    }
    return { kind: "allowed", handler };
  };
}
