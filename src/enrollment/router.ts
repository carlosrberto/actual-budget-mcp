// A request to the page, through its checks, to the route that answers it
// (decision 0022). A route is reached only by a request that passed all of
// them, and says itself who else it isn't for. Everything the page sends
// goes out through here, with the headers every answer has.

import { cookieOf, SESSION_COOKIE } from "../cookies.js";
import type { Log } from "../log/index.js";
import type { PageAnswer, PageRequest } from "../transport/pages.js";
import type { Html } from "./html.js";
import { type RefusalCode, refusalFor } from "./refusals.js";
import {
  checkHost,
  checkOwnForm,
  type Form,
  formOf,
  isAskedBy,
  MAX_FORM_BYTES,
} from "./request-checks.js";
import { isFormTokenOf, type Session, type Sessions } from "./sessions.js";
import type { Layout, MenuPage, Site } from "./views/layout.js";
import { refusalPage } from "./views/pages.js";

/** What a route answers with. */
export type Reply = {
  /** `Set-Cookie`, one each. */
  readonly cookies?: readonly string[];
  /**
   * For an answer on the way to an app: one that opened a window for it and
   * waits would otherwise lose hold of the window, and wait for ever.
   */
  readonly keepsOpener?: true;
} & (
  | {
      readonly kind: "page";
      readonly status?: number;
      readonly page: Html;
      /**
       * What the page itself says went wrong, for the log's line. Without a
       * `status`, it is answered with the refusal's.
       */
      readonly problem?: RefusalCode | undefined;
      /** Where its form may end up besides here, as the policy says it. */
      readonly formGoesTo?: string;
    }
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

/**
 * A form that someone who isn't signed in sends. It has no session's token, so
 * whatever it does is for the form's own fields to allow, bound to this browser
 * (passkey-asking.ts) or a secret that only they have.
 */
export interface OpenPostRoute {
  /** Each must be there, once. */
  readonly fields: readonly string[];
  /** Those that may be left out. */
  readonly optional?: readonly string[];
  run(visit: Visit, form: Form): Promise<Reply> | Reply;
}

export interface Route {
  /**
   * Someone who connects an app may have to come by here first, to add a
   * budget: while they do, see `Reply.keepsOpener`.
   */
  readonly onTheWay?: true;
  readonly get?: GetRoute;
  /** One or the other. */
  readonly post?: PostRoute;
  readonly openPost?: OpenPostRoute;
}

export interface RouterDeps {
  /** Where a browser has the page: it is served at no other name. */
  readonly page: URL;
  /** The host apps have, where there is no page if a browser has another. */
  readonly publicHost: string;
  readonly site: Site;
  /** By the path this server sees. */
  readonly routes: ReadonlyMap<string, Route>;
  readonly sessions: Pick<Sessions, "find" | "isOn" | "waitingFor">;
  readonly log: Log;
}

/**
 * No script but the page's own file (decision 0044), no picture but its own logo, no frame around it, and
 * nothing kept. `same-origin`, as a browser told `no-referrer` sends a form's
 * `Origin` as `null`.
 */
const policy = (formGoesTo: string | null = null) =>
  `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; form-action 'self'${
    formGoesTo === null ? "" : ` ${formGoesTo}`
  }; base-uri 'none'; frame-ancestors 'none'`;
const HEADERS = {
  "Cache-Control": "no-store",
  "Content-Security-Policy": policy(),
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Referrer-Policy": "same-origin",
  "X-Content-Type-Options": "nosniff",
  // For a browser that doesn't know `frame-ancestors`.
  "X-Frame-Options": "DENY",
};
const OPENER_STAYS = { "Cross-Origin-Opener-Policy": "unsafe-none" };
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
  site: Site,
  session: Session | null,
  more: readonly MenuPage[] = [],
): Layout {
  if (session === null) return site;
  const { visitor, formToken } = session;
  const { label, isAdmin } = visitor;
  const all: readonly MenuPage[] = [
    "home",
    ...more,
    ...(site.hasAccounts ? (["signInOptions"] as const) : []),
    ...(isAdmin ? (["admin", "adminApps"] as const) : []),
  ];
  const menu = site.hasApps
    ? all
    : all.filter((page) => page !== "apps" && page !== "adminApps");
  return { ...site, signedIn: { label, formToken, isAdmin, menu } };
}

/**
 * A refusal on the way to an app, for what answers there before the page does:
 * the maker of tokens, which writes the log's line itself.
 */
export function refusalOnTheWay(
  site: Site,
  code: RefusalCode,
): {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
} {
  const refusal = refusalFor(code, site);
  return {
    status: refusal.status,
    headers: { ...HEADERS, ...OPENER_STAYS, "Content-Type": HTML_TYPE },
    body: refusalPage(site, refusal).text,
  };
}

export function createRouter(
  deps: RouterDeps,
): (request: PageRequest) => Promise<PageAnswer> {
  const { site, log, routes, sessions } = deps;
  const { links } = site;

  const openReply = async (
    visit: Visit,
    { fields, optional, run }: OpenPostRoute,
  ): Promise<Reply> => {
    const foreign = checkOwnForm(visit.request.headers, deps.page);
    if (foreign !== null) return { kind: "refused", code: foreign };
    const body = await visit.request.readBody(MAX_FORM_BYTES);
    if (body === null) return { kind: "refused", code: "body-too-large" };
    const form = formOf(body, fields, optional);
    return form === null
      ? { kind: "refused", code: "unexpected-field" }
      : run(visit, form);
  };

  const reply = async (
    request: PageRequest,
    route: Route,
    session: Session | null,
  ): Promise<Reply> => {
    if (request.method === "GET" && route.get !== undefined) {
      return route.get.run({ request, session });
    }
    if (request.method === "POST" && route.openPost !== undefined) {
      return openReply({ request, session }, route.openPost);
    }
    if (request.method !== "POST" || route.post === undefined) {
      return { kind: "refused", code: "method-not-allowed" };
    }
    const { fields, notFor, run } = route.post;
    const foreign = checkOwnForm(request.headers, deps.page);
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

  const noteRefusal = (code: RefusalCode, session: Session | null) =>
    log.write({
      level: code === "page-failed" ? "error" : "warn",
      event: "enroll",
      outcome: "failed",
      code,
      ...(session === null ? {} : { principal: session.personId }),
    });

  const answerOf = (
    reply: Reply,
    session: Session | null,
    route?: Route,
  ): PageAnswer => {
    const cookies = reply.cookies ?? [];
    const keepsOpener =
      reply.keepsOpener === true ||
      (route?.onTheWay === true &&
        session !== null &&
        sessions.waitingFor(session) !== null);
    const answer = (
      status: number,
      body: string,
      more: Record<string, string>,
    ): PageAnswer => ({
      status,
      body,
      headers: {
        ...HEADERS,
        ...(keepsOpener ? OPENER_STAYS : {}),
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
      case "page": {
        const { problem } = reply;
        if (problem !== undefined) noteRefusal(problem, session);
        const status = problem === undefined ? 200 : refusalFor(problem).status;
        return answer(reply.status ?? status, reply.page.text, {
          "Content-Type": HTML_TYPE,
          ...(reply.formGoesTo === undefined
            ? {}
            : { "Content-Security-Policy": policy(reply.formGoesTo) }),
        });
      }
      case "refused": {
        const { code } = reply;
        const refusal = refusalFor(code, site);
        noteRefusal(code, session);
        const { text } = refusalPage(layoutOf(site, session), refusal);
        return answer(refusal.status, text, { "Content-Type": HTML_TYPE });
      }
    }
  };

  return async (request) => {
    let session: Session | null = null;
    const route = routes.get(request.path);
    try {
      const elsewhere = checkHost(request.headers, deps.page);
      const isPublic =
        elsewhere !== null && isAskedBy(request.headers, deps.publicHost);
      if (elsewhere !== null && !isPublic) {
        return answerOf({ kind: "refused", code: elsewhere }, null);
      }
      // As anywhere else on this server: not logged, no page of its own.
      if (isPublic || route === undefined) {
        const headers = { ...HEADERS, "Content-Type": "text/plain" };
        return { status: 404, headers, body: "Not found." };
      }
      const cookie = cookieOf(request.headers, SESSION_COOKIE);
      session = cookie === null ? null : sessions.find(cookie);
      return answerOf(await reply(request, route, session), session, route);
    } catch (thrown) {
      const code = isOfSqlite(thrown) ? "enrollment-unreadable" : "page-failed";
      return answerOf({ kind: "refused", code }, session, route);
    }
  };
}

/** What `node:sqlite` throws, by the code its errors have. */
function isOfSqlite(thrown: unknown): boolean {
  const { code } = (thrown ?? {}) as { code?: unknown };
  return code === "ERR_SQLITE_ERROR" || code === "ERR_INVALID_STATE";
}
