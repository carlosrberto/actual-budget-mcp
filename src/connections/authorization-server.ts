// The maker of this server's tokens: oidc-provider behind one module, the
// only one that imports it (decision 0054; a lint rule keeps it so). It
// checks each request, makes codes and tokens, and decides what is a good
// one. Around it is what keeps people connected, and what it doesn't know:
//
// - what a request to `/token` writes is kept together before the answer, or
//   not at all (held-writes.ts), and whatever can't be told now is a 503
//   (RFC 6749, section 5.2, has no error that says "later"), so that no app
//   throws its tokens away for an outage;
// - a person signs in and allows an app on our pages, never the library's:
//   `requestOf`, `allow` and `refuse` are all that those pages use;
// - its own session isn't used: the page's is the only one.
//
// Read in oidc-provider 9.16.4, and relied on here:
// - lib/provider.js, `use`: a middleware of ours runs around all of its own;
//   its answer is sent after that ends, by Koa;
// - lib/shared/error_handler.js: an error that isn't OAuth's is a 500 and the
//   `server_error` event, with the error itself;
// - lib/helpers/oidc_context.js, `urlFor`: its addresses are made from the
//   request, so each request says our public address (`proxy`), and the path
//   before ours is from `originalUrl`;
// - lib/actions/authorization/resume.js: after our page, the browser goes to
//   `/authorize/<id>`, and has to have the cookie it was given there. Of the
//   request it uses its id, `params`, `trusted` and `result`;
// - lib/actions/authorization/interactions.js saves the request, and then asks
//   `url` where the page is, with the request itself: that is where it goes
//   into the browser's cookie (waiting-requests.ts), and not into `storage`;
// - lib/helpers/interaction.js writes `result` on the request and sends the
//   browser to its `returnTo`, as `finish` does here;
// - lib/shared/authorization_error_handler.js: an error found once the return
//   address is known to be the app's is a redirect there, with no page;
// - lib/helpers/defaults.js: a default that is called says so on the console.
//   Each that is reached is given here, which a test checks.

import type { EventEmitter } from "node:events";
import type { IncomingMessage, ServerResponse } from "node:http";
import {
  type ClientAuthMethod,
  errors,
  type InteractionResults,
  interactionPolicy,
  type KoaContextWithOIDC,
  Provider,
} from "oidc-provider";
import { BROWSER_COOKIE, cookieOf, setCookie } from "../enrollment/cookies.js";
import type { RandomBytes } from "../enrollment/key-file.js";
import type { Log } from "../log/index.js";
import {
  type Addresses,
  AUTHORIZE_PATH,
  REVOKE_PATH,
  TOKEN_PATH,
  takes,
} from "./addresses.js";
import type { AppFinder } from "./app-finder.js";
import {
  AppNotAllowedError,
  AppUnreadableError,
  documentHost,
  isKnownHost,
  isThisComputer,
  returnHostOf,
} from "./apps.js";
import { authorizationQuery } from "./authorization-query.js";
import {
  type Connection,
  ConnectionGoneError,
  type Connections,
  hashOf,
  TokenSpentError,
} from "./connections.js";
import type { HeldWrites } from "./held-writes.js";
import { CLIENT_AUTH_METHODS } from "./metadata.js";
import { SIGNING_ALGORITHM, type SigningKey } from "./signing-key.js";
import { CodeUsedTwiceError, connectionFor, createStorage } from "./storage.js";
import {
  CODE_S,
  CONNECTION_CLAIM,
  IDLE_S,
  type Lifetimes,
  RENEWAL_SCOPE,
  REQUEST_S,
  SCOPE,
} from "./terms.js";
import {
  createWaitingRequests,
  type WaitingRequest,
} from "./waiting-requests.js";

/** What the page that asks shows: all of it checked, but the app's name. */
export interface ConnectRequest {
  readonly id: string;
  /** What the app calls itself, or what an admin called it. */
  readonly appName: string;
  /** The host of its document; null for one that an admin added. */
  readonly documentHost: string | null;
  /** Whether that is a maker this server knows, sent back to itself. */
  readonly isKnown: boolean;
  /** One of the app's own, exactly, but for the port on this computer. */
  readonly returnAddress: string;
  readonly returnHost: string;
}

/** Someone who signed in, and who they are at the provider (holder.ts). */
export interface Allower {
  readonly id: string;
  readonly identity: string;
}

/** Why a browser is shown a page of ours and isn't sent back to the app. */
export type PageRefusal =
  | "app-unknown"
  | "app-unreadable"
  | "app-not-allowed"
  | "return-address-refused"
  | "request-malformed"
  /** It was answered already, or it took too long. */
  | "request-over"
  | "unavailable";

export interface RefusalPage {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
}

export interface AuthorizationServer {
  /** Answers what `takes` says is its own, and nothing else. */
  handle(request: IncomingMessage, response: ServerResponse): Promise<void>;
  /**
   * A request that waits, if this is the browser that brought it: `browser`
   * is its cookie.
   */
  requestOf(id: string, browser: string | null): Promise<ConnectRequest | null>;
  /**
   * The person let the app in. Nothing waits in between: who was found able
   * to allow it is, when it counts. Where to send the browser; null when the
   * request is over, or is another browser's.
   */
  allow(
    id: string,
    browser: string | null,
    person: Allower,
  ): Promise<string | null>;
  /** They didn't: the app is told `access_denied`. */
  refuse(id: string, browser: string | null): Promise<string | null>;
  /**
   * Someone may do no more: what they allowed, and no app has come for, is
   * over. Their connections are in the database, and end there.
   */
  forget(personId: string): void;
}

export interface AuthorizationServerDeps {
  readonly addresses: Addresses;
  readonly key: SigningKey;
  readonly connections: Connections;
  readonly apps: AppFinder;
  readonly held: HeldWrites;
  readonly lifetimes: Lifetimes;
  /** Whether its person still is who allowed it; throws when it can't tell. */
  readonly isHere: (connection: Connection) => boolean;
  /** The page that asks, for a request by its id. */
  readonly askAt: (requestId: string) => string;
  readonly refusalPage: (code: PageRefusal) => RefusalPage;
  readonly log: Log;
  readonly now: () => Date;
  readonly random: RandomBytes;
}

const LIBRARY_COOKIES = {
  session: "abm-oauth-session",
  interaction: "abm-oauth-ask",
  resume: "abm-oauth-resume",
};

/**
 * What every request that waits has asked, besides the address of this server:
 * anything else was refused before (`authorizationQuery`, and the library). Of
 * `response_mode` too: an app has only `query` (storage.ts), as without one.
 */
const ALWAYS = {
  response_type: "code",
  code_challenge_method: "S256",
  scope: `${SCOPE} ${RENEWAL_SCOPE}`,
  prompt: "consent",
};

/** What an app is told when its person presses "Don't allow". */
const DECLINED = "The person did not allow it.";

const isForApp = (path: string) => path === TOKEN_PATH || path === REVOKE_PATH;

const RETRY_AFTER_S = 5;
const ID_BYTES = 32;

/** The library's own words for why, as this log says it. */
const WHY: Readonly<Record<string, string>> = {
  "refresh token already used": "replaced-token-used",
  "authorization code already consumed": "code-used-twice",
  "refresh token not found": "unknown-refresh-token",
  "refresh token is expired": "refresh-token-expired",
  "authorization code not found": "unknown-code",
  "authorization code is expired": "code-expired",
};

export function createAuthorizationServer(
  deps: AuthorizationServerDeps,
): AuthorizationServer {
  const { addresses, apps, held, lifetimes, log, now, random } = deps;
  const { resource } = addresses;
  const newId = () => random(ID_BYTES).toString("base64url");
  const failed = (code: string) =>
    log.write({ level: "warn", event: "connect", outcome: "failed", code });

  const storage = createStorage({
    connections: deps.connections,
    apps,
    held,
    lifetimes,
    now,
    told: (code, principal) =>
      log.write({
        level: "info",
        event: "connect",
        outcome: "ok",
        code,
        principal,
      }),
  });
  const requests = createWaitingRequests({ random, now });
  /** What went wrong in a request, by what the library calls with. */
  const causes = new WeakMap<object, Error>();

  const show = (
    ctx: Pick<KoaContextWithOIDC, "status" | "set" | "body">,
    code: PageRefusal,
  ) => {
    const page = deps.refusalPage(code);
    ctx.status = page.status;
    ctx.set({ ...page.headers });
    ctx.body = page.body;
  };

  const provider = new Provider(addresses.issuer, {
    // Its types want each method to take whatever its own models have.
    adapter: (model: string) => storage.storeOf(model) as never,
    jwks: {
      keys: [
        {
          ...deps.key.privateKey.export({ format: "jwk" }),
          alg: SIGNING_ALGORITHM,
          use: "sig",
        } as never,
      ],
    },
    cookies: {
      // For as long as it runs: what they are of is in memory too.
      keys: [newId()],
      names: LIBRARY_COOKIES,
    },
    routes: {
      authorization: AUTHORIZE_PATH,
      token: TOKEN_PATH,
      revocation: REVOKE_PATH,
    },
    scopes: [RENEWAL_SCOPE],
    claims: {},
    responseTypes: ["code"],
    clientAuthMethods: [...CLIENT_AUTH_METHODS] as ClientAuthMethod[],
    clientDefaults: { id_token_signed_response_alg: SIGNING_ALGORITHM },
    enabledJWA: { idTokenSigningAlgValues: [SIGNING_ALGORITHM] },
    pkce: { required: () => true },
    // No cookie of ours counts at `/token` and `/revoke`, so a page of any
    // site may ask there: it has to have a code or a token already.
    clientBasedCORS: () => true,
    features: {
      devInteractions: { enabled: false },
      userinfo: { enabled: false },
      rpInitiatedLogout: { enabled: false },
      dPoP: { enabled: false },
      pushedAuthorizationRequests: { enabled: false },
      // document.ts reads them.
      clientIdMetadataDocument: { enabled: false },
      revocation: {
        enabled: true,
        allowedPolicy: (_ctx, client, token) =>
          token.clientId === client.clientId,
      },
      resourceIndicators: {
        enabled: true,
        defaultResource: () => resource,
        useGrantedResource: () => true,
        getResourceServerInfo(_ctx, asked) {
          if (asked !== resource) throw new errors.InvalidTarget();
          return {
            scope: SCOPE,
            audience: resource,
            accessTokenFormat: "jwt",
            accessTokenTTL: lifetimes.accessTokenS,
            jwt: { sign: { alg: SIGNING_ALGORITHM } },
          };
        },
      },
    },
    interactions: {
      policy: [alwaysAsk()],
      url(ctx, { uid, params, exp }) {
        const cookie = requests.add(browserOf(ctx.req), {
          id: uid,
          params,
          expiresAt: exp,
        });
        if (cookie === null) {
          throw new errors.InvalidRequest("the request is too long");
        }
        ctx.append(
          "Set-Cookie",
          setCookie(BROWSER_COOKIE, cookie, REQUEST_S * 1000),
        );
        return deps.askAt(uid);
      },
    },
    // Only ever the one that was just allowed.
    loadExistingGrant(ctx) {
      const id = ctx.oidc.result?.consent?.grantId;
      return id === undefined ? undefined : ctx.oidc.provider.Grant.find(id);
    },
    findAccount(_ctx, id, token) {
      // While a code is made there is no token, and they have just allowed it.
      if (token !== undefined) {
        const connection = storage.connectionOf(String(token.grantId));
        if (connection === null || !deps.isHere(connection)) return undefined;
      }
      return { accountId: id, claims: () => ({ sub: id }) };
    },
    issueRefreshToken: () => true,
    rotateRefreshToken: () => true,
    expiresWithSession: () => false,
    extraTokenClaims: (_ctx, token) =>
      "grantId" in token ? { [CONNECTION_CLAIM]: token.grantId } : undefined,
    ttl: {
      AccessToken: lifetimes.accessTokenS,
      AuthorizationCode: CODE_S,
      Grant: lifetimes.connectionS,
      Interaction: REQUEST_S,
      // Connections say when one really is over (connections.ts).
      RefreshToken: IDLE_S,
      Session: REQUEST_S,
    },
    renderError(ctx, _out, error) {
      show(ctx, pageRefusalOf(error));
    },
  });
  provider.proxy = true;
  // A secret is kept as its hash, and what comes is hashed to be compared.
  provider.Client.prototype.compareClientSecret = function (
    this: { clientSecret?: string },
    sent: string,
  ) {
    return (
      this.clientSecret !== undefined && hashOf(sent) === this.clientSecret
    );
  };
  // Koa would print what no one listens for.
  (provider as EventEmitter).on("error", () => failed("unexpected"));
  provider.on("server_error", (ctx, error) => {
    causes.set(ctx, error);
    // At the addresses an app asks at, `over` says it, with what it answers.
    if (isForApp(ctx.path)) return;
    failed(
      error instanceof AppUnreadableError ? error.code : pageRefusalOf(error),
    );
  });
  const refused = (_ctx: unknown, error: Error) => failed(whyOf(error));
  provider.on("grant.error", refused);
  provider.on("revocation.error", refused);
  provider.on("authorization.error", (ctx, error) => {
    causes.set(ctx, error);
    if (!(error instanceof errors.AccessDenied)) failed(pageRefusalOf(error));
    // Else someone was asked. The page says who pressed "Don't allow", and
    // without that it is that what they allowed is over (`forget`).
    else if (error.error_description !== DECLINED) failed("connection-ended");
  });

  provider.use(async (ctx, next) => {
    if (!isForApp(ctx.path)) {
      await next();
      // Its session cookie says nothing, and isn't wanted back.
      const cookies = [ctx.response.headers["set-cookie"] ?? []].flat();
      const ours = cookies.filter(
        (cookie) => !String(cookie).startsWith(LIBRARY_COOKIES.session),
      );
      if (ours.length < cookies.length) ctx.set("Set-Cookie", ours.map(String));
      // Nobody was asked yet. Anyone can have an app with a document, and a
      // link to this server must not be one to wherever they like.
      const cause = causes.get(ctx);
      if (
        ctx.path === AUTHORIZE_PATH &&
        cause !== undefined &&
        ctx.response.get("Location") !== "" &&
        !apps.isTrusted(String(ctx.query.client_id))
      ) {
        ctx.remove("Location");
        show(ctx, pageRefusalOf(cause));
      }
      return;
    }
    await held.hold(async ({ keep, drop }) => {
      const answer = (status: number, error: string) => {
        ctx.status = status;
        ctx.body = { error };
      };
      const over = (cause: unknown) => {
        if (cause instanceof ConnectionGoneError) {
          failed("connection-ended");
          answer(400, "invalid_grant");
          return;
        }
        failed(
          cause instanceof AppUnreadableError
            ? cause.code
            : "connections-unavailable",
        );
        ctx.set("Retry-After", String(RETRY_AFTER_S));
        answer(503, "temporarily_unavailable");
      };
      try {
        await next();
        const cause = causes.get(ctx);
        if (cause instanceof CodeUsedTwiceError) {
          // What ends the connection is kept.
          keep();
          failed("code-used-twice");
          answer(400, "invalid_grant");
        } else if (ctx.status >= 500) {
          drop();
          over(cause);
        } else {
          keep();
        }
      } catch (thrown) {
        drop();
        if (!(thrown instanceof TokenSpentError)) {
          over(thrown);
          return;
        }
        // Seen only as it was written: another request came first.
        try {
          storage.end(thrown.connectionId);
          keep();
          failed("replaced-token-used");
          answer(400, "invalid_grant");
        } catch (worse) {
          drop();
          over(worse);
        }
      }
    });
  });
  const answer = provider.callback();

  /** From here on it is kept here, until its browser comes back for it. */
  const finish = (request: WaitingRequest, result: InteractionResults) => {
    const params = { ...request.params, ...ALWAYS, resource };
    storage.answer({ ...request, params }, { ...result });
    return `${addresses.authorize}/${request.id}`;
  };

  const clientIdOf = ({ params }: WaitingRequest) => String(params.client_id);

  return {
    async handle(request, response) {
      const [path = "", query = ""] = (request.url ?? "").split(/\?(.*)/s);
      const forBrowser =
        path === AUTHORIZE_PATH || path.startsWith(`${AUTHORIZE_PATH}/`);
      const { browserHost } = addresses;
      // The library answers at more addresses than this server has; and what
      // is the browser's is only at its own address, when it has one.
      if (
        takes(request.method ?? "", path) === null ||
        (forBrowser &&
          browserHost !== null &&
          request.headers.host?.toLowerCase() !== browserHost)
      ) {
        response.writeHead(404).end();
        return;
      }
      const base = new URL(
        forBrowser ? addresses.browserBase : addresses.issuer,
      );
      // Ours alone: whatever a proxy, or anyone, said of itself goes.
      request.headers["x-forwarded-proto"] = base.protocol.slice(0, -1);
      request.headers["x-forwarded-host"] = base.host;
      if (path === AUTHORIZE_PATH) {
        request.url = `${path}?${authorizationQuery(query)}`;
      }
      if (forBrowser) {
        request.headers.accept = "text/html";
        dropCookie(request, LIBRARY_COOKIES.session);
        // The library's answers here are redirects, or a page of ours, which
        // says more. An app that opened a window keeps hold of it.
        response.setHeader("Cache-Control", "no-store");
        response.setHeader("Referrer-Policy", "no-referrer");
        response.setHeader("Cross-Origin-Opener-Policy", "unsafe-none");
        response.setHeader("Content-Security-Policy", "default-src 'none'");
      } else {
        // An error is JSON for an app, whatever it says it takes.
        request.headers.accept = "application/json";
      }
      const prefix = base.pathname === "/" ? "" : base.pathname;
      Object.assign(request, { originalUrl: `${prefix}${request.url}` });
      await answer(request, response);
    },

    async requestOf(id, browser) {
      const asked = requests.find(browser, id);
      if (asked === null) return null;
      const app = await apps.toConnect(clientIdOf(asked));
      if (app === null) return null;
      const returnAddress = String(asked.params.redirect_uri);
      const host = documentHost(app.id);
      const returnHost = returnHostOf(returnAddress);
      return {
        id,
        appName: app.name,
        documentHost: host,
        isKnown:
          host !== null &&
          isKnownHost(host) &&
          (returnHost === host || isThisComputer(returnHost)),
        returnAddress,
        returnHost,
      };
    },

    async allow(id, browser, person) {
      const asked = requests.find(browser, id);
      if (asked === null) return null;
      const app = apps.letIn(clientIdOf(asked));
      if (app === null || !requests.answer(id)) return null;
      const connection = connectionFor({
        id: newId(),
        person,
        app,
        returnAddress: String(asked.params.redirect_uri),
        resource,
        at: now(),
      });
      storage.allow(connection);
      return finish(asked, {
        login: { accountId: person.id, remember: false },
        consent: { grantId: connection.id },
      });
    },

    async refuse(id, browser) {
      const asked = requests.find(browser, id);
      return asked === null || !requests.answer(id)
        ? null
        : finish(asked, {
            error: "access_denied",
            error_description: DECLINED,
          });
    },

    forget: storage.forget,
  };
}

/** One question, always: our page has them sign in, and allow the app. */
function alwaysAsk(): interactionPolicy.Prompt {
  const { Check, Prompt } = interactionPolicy;
  return new Prompt(
    { name: "consent", requestable: true },
    new Check("always", "the person has to allow the app", (ctx) =>
      ctx.oidc.result?.consent === undefined
        ? Check.REQUEST_PROMPT
        : Check.NO_NEED_TO_PROMPT,
    ),
  );
}

const browserOf = (request: IncomingMessage) =>
  cookieOf(request.headersDistinct, BROWSER_COOKIE);

/** The fixed words the library gives with an error; never what was sent. */
function whyOf(error: Error): string {
  const { error_detail } = error as { error_detail?: unknown };
  return WHY[String(error_detail)] ?? "app-refused";
}

function pageRefusalOf(error: Error): PageRefusal {
  if (error instanceof AppUnreadableError) return "app-unreadable";
  if (error instanceof AppNotAllowedError) return "app-not-allowed";
  if (error instanceof errors.InvalidRedirectUri) {
    return "return-address-refused";
  }
  if (error instanceof errors.InvalidClient) return "app-unknown";
  if (error instanceof errors.SessionNotFound) return "request-over";
  return error instanceof errors.OIDCProviderError
    ? "request-malformed"
    : "unavailable";
}

/** Takes a cookie out of what the library reads, its signature too. */
function dropCookie(request: IncomingMessage, name: string): void {
  const { cookie } = request.headers;
  if (cookie === undefined) return;
  request.headers.cookie = cookie
    .split(";")
    .filter((pair) => !pair.trim().startsWith(name))
    .join(";");
}
