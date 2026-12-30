// A request to the page, through its checks, to the route that answers it
// (decision 0022). A route is reached only by a request that passed all of
// them, and says itself who else it isn't for. Everything the page sends
// goes out through here, with the headers every answer has.

import type { Log } from "../log/index.js";
import type { PageAnswer, PageRequest } from "../transport/pages.js";
import { cookieOf, SESSION_COOKIE } from "./cookies.js";
import type { Html } from "./html.js";
import type { Links } from "./links.js";
import { type RefusalCode, refusalFor } from "./refusals.js";
import {
  checkHost,
  checkOwnForm,
  type Form,
  formOf,
  MAX_FORM_BYTES,
} from "./request-checks.js";
import { isFormTokenOf, type Session, type Sessions } from "./sessions.js";
import type { Layout, MenuPage } from "./views/layout.js";
import { refusalPage } from "./views/pages.js";

/** What a route answers with. */
export type Reply = {
  /** `Set-Cookie`, one each. */
  readonly cookies?: readonly string[];
} & (
  | { readonly kind: "page"; readonly status?: number; readonly page: Html }
  | { readonly kind: "style" | "script" | "icon"; readonly text: string }
  /** Always a 303, so that what follows is a GET. */
  | { readonly kind: "go"; readonly to: string }
  | { readonly kind: "refused"; readonly code: RefusalCode }
);

export interface Visit {
  readonly request: PageRequest;
  readonly session: Session | null;
}

export interface SignedInVisit extends Visit {
  readonly session: Session;
}

export interface GetRoute {
  run(visit: Visit): Promise<Reply> | Reply;
}

export interface PostRoute {
  /** The form's fields, besides its token; each must be there, once. */
  readonly fields: readonly string[];
  /**
   * Why this isn't for them, asked before the form is read and again after;
   * null if it is.
   */
  notFor?(session: Session): RefusalCode | null;
  run(visit: SignedInVisit, form: Form): Promise<Reply> | Reply;
}

export interface Route {
  readonly get?: GetRoute;
  readonly post?: PostRoute;
}

export interface RouterDeps {
  readonly publicUrl: string;
  readonly links: Links;
  /** By the path this server sees. */
  readonly routes: ReadonlyMap<string, Route>;
  readonly sessions: Pick<Sessions, "find" | "isOn">;
  readonly log: Log;
}

/**
 * No script but the page's own file (decision 0044), no picture but its own logo, no frame around it, and
 * nothing kept. `same-origin`, as a browser told `no-referrer` sends a form's
 * `Origin` as `null`.
 */
const HEADERS = {
  "Cache-Control": "no-store",
  "Content-Security-Policy":
    "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Referrer-Policy": "same-origin",
  "X-Content-Type-Options": "nosniff",
  // For a browser that doesn't know `frame-ancestors`.
  "X-Frame-Options": "DENY",
};
const HTML_TYPE = "text/html; charset=utf-8";
const CSS_TYPE = "text/css; charset=utf-8";

const SVG_TYPE = "image/svg+xml; charset=utf-8";
const SCRIPT_TYPE = "text/javascript; charset=utf-8";

const TOKEN_FIELD = "form_token";

/**
 * `more`: the pages of the menu that depend on how they stand. A refusal is
 * shown without them: it may be about the database that says so.
 */
export function layoutOf(
  links: Links,
  session: Session | null,
  more: readonly MenuPage[] = [],
): Layout {
  if (session === null) return { links };
  const { visitor, formToken } = session;
  const { label, isAdmin } = visitor;
  const menu: readonly MenuPage[] = [
    "home",
    ...more,
    ...(isAdmin ? (["admin"] as const) : []),
  ];
  return { links, signedIn: { label, formToken, isAdmin, menu } };
}

export function createRouter(
  deps: RouterDeps,
): (request: PageRequest) => Promise<PageAnswer> {
  const { links, log, routes, sessions } = deps;
  const publicUrl = new URL(deps.publicUrl);

  const reply = async (
    request: PageRequest,
    route: Route,
    session: Session | null,
  ): Promise<Reply> => {
    if (request.method === "GET" && route.get !== undefined) {
      return route.get.run({ request, session });
    }
    if (request.method !== "POST" || route.post === undefined) {
      return { kind: "refused", code: "method-not-allowed" };
    }
    const { fields, notFor, run } = route.post;
    const foreign = checkOwnForm(request.headers, publicUrl);
    if (foreign !== null) return { kind: "refused", code: foreign };
    if (session === null) return { kind: "go", to: links.home };
    // First of all, so that nobody has the server wait for a form that
    // isn't for them.
    const before = notFor?.(session) ?? null;
    if (before !== null) return { kind: "refused", code: before };
    const body = await request.readBody(MAX_FORM_BYTES);
    // Whoever sends it decides how long that took: they may have signed out
    // meanwhile, or been stopped.
    if (!sessions.isOn(session)) return { kind: "go", to: links.home };
    const after = notFor?.(session) ?? null;
    if (after !== null) return { kind: "refused", code: after };
    if (body === null) return { kind: "refused", code: "body-too-large" };
    const form = formOf(body, [TOKEN_FIELD, ...fields]);
    if (form === null) return { kind: "refused", code: "unexpected-field" };
    if (!isFormTokenOf(session, form[TOKEN_FIELD] ?? "")) {
      return { kind: "refused", code: "bad-form-token" };
    }
    return run({ request, session }, form);
  };

  const answerOf = (reply: Reply, session: Session | null): PageAnswer => {
    const cookies = reply.cookies ?? [];
    const answer = (
      status: number,
      body: string,
      more: Record<string, string>,
    ): PageAnswer => ({
      status,
      body,
      headers: {
        ...HEADERS,
        ...more,
        ...(cookies.length === 0 ? {} : { "Set-Cookie": cookies }),
      },
    });
    switch (reply.kind) {
      case "go":
        return answer(303, "", { Location: reply.to });
      case "style":
        return answer(200, reply.text, { "Content-Type": CSS_TYPE });
      case "icon":
        return answer(200, reply.text, { "Content-Type": SVG_TYPE });
      case "script":
        return answer(200, reply.text, { "Content-Type": SCRIPT_TYPE });
      case "page":
        return answer(reply.status ?? 200, reply.page.text, {
          "Content-Type": HTML_TYPE,
        });
      case "refused": {
        const { code } = reply;
        const refusal = refusalFor(code);
        log.write({
          level: code === "page-failed" ? "error" : "warn",
          event: "enroll",
          outcome: "failed",
          code,
          ...(session === null ? {} : { principal: session.personId }),
        });
        const { text } = refusalPage(layoutOf(links, session), refusal);
        return answer(refusal.status, text, { "Content-Type": HTML_TYPE });
      }
    }
  };

  return async (request) => {
    let session: Session | null = null;
    try {
      const elsewhere = checkHost(request.headers, publicUrl);
      if (elsewhere !== null) {
        return answerOf({ kind: "refused", code: elsewhere }, null);
      }
      const route = routes.get(request.path);
      // As anywhere else on this server: not logged, no page of its own.
      if (route === undefined) {
        const headers = { ...HEADERS, "Content-Type": "text/plain" };
        return { status: 404, headers, body: "Not found." };
      }
      const cookie = cookieOf(request.headers, SESSION_COOKIE);
      session = cookie === null ? null : sessions.find(cookie);
      return answerOf(await reply(request, route, session), session);
    } catch (thrown) {
      const code = isOfSqlite(thrown) ? "enrollment-unreadable" : "page-failed";
      return answerOf({ kind: "refused", code }, session);
    }
  };
}

/** What `node:sqlite` throws, by the code its errors have. */
function isOfSqlite(thrown: unknown): boolean {
  const { code } = (thrown ?? {}) as { code?: unknown };
  return code === "ERR_SQLITE_ERROR" || code === "ERR_INVALID_STATE";
}
