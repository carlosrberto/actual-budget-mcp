// Who an HTTP request is from, and what answers it: the auth mode turns
// its headers into a person's id, the pool into the sources of that
// person's budgets as they are now, or either refuses. Only then is there a
// handler, one per person and kept while their budgets stay as they are,
// whose tools can reach those sources alone. So a request refused here has started no worker and asked Actual
// nothing, and a person who changed gets a handler made for what they are
// now.

import type { Authenticator, RequestHeaders } from "./auth/types.js";
import type { PrincipalPool, ServedBudget } from "./principals/pool.js";
import type { Access, McpHttpHandler } from "./transport/http.js";

export interface AccessDeps {
  readonly authenticator: Authenticator;
  readonly pool: Pick<PrincipalPool, "sourcesFor">;
  /** Makes a person's handler, over their own budgets only. */
  readonly makeHandler: (
    personId: string,
    budgets: readonly ServedBudget[],
  ) => McpHttpHandler;
}

export function createAccess(
  deps: AccessDeps,
): (headers: RequestHeaders) => Promise<Access> {
  // By the pool's list of their budgets, which is another once any of them
  // is; gone when the pool lets the list go. Not closed then: that would
  // cut the answer of a call whose worker was stopped, which says so by
  // itself, and of one in a budget that is still theirs.
  const handlers = new WeakMap<readonly ServedBudget[], McpHttpHandler>();
  return async (headers) => {
    const who = await deps.authenticator.authenticate(headers);
    if (who.kind !== "person") return who;
    const answer = deps.pool.sourcesFor(who.principalId);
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
    let handler = handlers.get(answer.budgets);
    if (handler === undefined) {
      handler = deps.makeHandler(answer.person.id, answer.budgets);
      handlers.set(answer.budgets, handler);
    }
    return { kind: "allowed", handler };
  };
}
