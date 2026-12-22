// MCP over Streamable HTTP, stateless, on `node:http` (decision 0012).
// Knows HTTP and MCP, nothing about people: who may ask is `access`,
// passed in, which also gives the handler to answer them with.
//
// Each request passes these checks in order, and a refusal ends it
// before anything later runs. The body is read only after the last one,
// so nothing unauthenticated is parsed or kept:
//
// 1. Host: a name this server is reached by, else 403. A page whose
//    domain is rebound to this machine's address still sends its own.
// 2. Origin, when sent: the same names, or an origin allowed by itself
//    (decision 0017), else 403. The MCP specification (2025-11-25 and
//    2026-07-28, Transports, Security) requires this check and the 403.
// 3. Path: `/mcp`, a document the auth mode publishes, or `/health`,
//    else 404. So a client looking for OAuth metadata finds it only if
//    there is any.
// 4. Access: 401 with a `WWW-Authenticate` challenge for a missing or
//    bad token (Authorization, Error Handling), 403 for someone this
//    server doesn't serve, 503 when it can't tell.
// 5. The body's declared size, else 413.
//
// Every answer of 400 or more, whoever gives it, is one log line with a
// code, but the 404s.
//
// Read in @modelcontextprotocol/server 2.6.0 (dist/index.mjs,
// `createMcpHandler`) and @modelcontextprotocol/node 2.1.3
// (dist/index.mjs, `toNodeHandler`), and relied on here:
//
// - The handler checks no token, Host or Origin itself. It answers GET
//   and DELETE with 405, a POST that isn't JSON with 415, a bad
//   envelope with 400, and serves 2025-era clients one request at a
//   time with a server of their own from the same factory.
// - `toNodeHandler` reads the body up to `maxRequestBodySize`, then
//   answers 413: what stops a body of undeclared size. It aborts the
//   exchange when the client goes away.
// - The `Request` it builds carries every header, and reaches the
//   tools' context: the token is removed first, from every form Node
//   keeps the headers in.
// - `maxSubscriptions: 0` refuses every `subscriptions/listen`
//   (dist/listenRouter-*.mjs, `serve`), and each error the handler
//   reports also has an HTTP status of 400 or more.
// - `validateHostHeader` and `validateOriginHeader` compare hostnames,
//   whatever the port, and refuse what they can't parse, `null`
//   included. Their messages quote the header, so ours are used.

import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { toNodeHandler } from "@modelcontextprotocol/node";
import {
  createMcpHandler,
  localhostAllowedHostnames,
  type McpServer,
  validateHostHeader,
  validateOriginHeader,
} from "@modelcontextprotocol/server";
import type { RequestHeaders } from "../auth/types.js";
import type { Log } from "../log/index.js";
import { HEALTH_PATH } from "./health-path.js";
import { sdkLogger } from "./sdk-logger.js";

export const MCP_PATH = "/mcp";

/** The answer at HEALTH_PATH, to anyone. */
const HEALTHY = { status: "ok" };

/** Far above any call to these tools; the SDK's default is 4 MiB. */
export const MAX_BODY_BYTES = 256 * 1024;

export interface ReceiveLimits {
  /** How long a client may take to send its headers. */
  readonly headersTimeoutMs: number;
  /** And its whole request. Reads have their own limit (principals/). */
  readonly requestTimeoutMs: number;
  /** How often Node looks for connections past those limits. */
  readonly checkIntervalMs: number;
}

const DEFAULT_LIMITS: ReceiveLimits = {
  headersTimeoutMs: 10_000,
  requestTimeoutMs: 30_000,
  checkIntervalMs: 5000,
};

/** Above a proxy's usual 60 seconds, so the proxy is the one to close. */
const KEEP_ALIVE_MS = 65_000;

/**
 * Streams a client may keep open to hear of changes: none, as there is
 * nothing to announce. One would outlive the token that opened it.
 */
const MAX_SUBSCRIPTIONS = 0;

/** How much of a refused request's body is read, and for how long, so the answer arrives. */
export const DISCARD_BYTES = 1024 * 1024;
export const DISCARD_MS = 2000;

/** What the SDK's handler refuses a request for, by status, in the log. */
const HANDLER_CODES: Readonly<Record<number, string>> = {
  400: "bad-request",
  404: "unknown-method",
  405: "method-not-allowed",
  406: "not-acceptable",
  413: "body-too-large",
  415: "not-json",
};

export interface McpHttpHandler {
  handle(request: IncomingMessage, response: ServerResponse): Promise<void>;
  close(): Promise<void>;
}

/** The SDK's handler for one person's requests: a server from `factory` for each. */
export function createHttpHandler(
  factory: () => McpServer,
  log: Log,
): McpHttpHandler {
  const handler = createMcpHandler(factory, {
    maxRequestBodySize: MAX_BODY_BYTES,
    maxSubscriptions: MAX_SUBSCRIPTIONS,
    // Streamed, so a read waiting its turn sends a comment every 15
    // seconds and no proxy takes the silence for a dead server.
    responseMode: "sse",
    logger: sdkLogger(log),
  });
  const node = toNodeHandler(handler, { maxRequestBodySize: MAX_BODY_BYTES });
  return {
    // A request a server receives always has both (node:http docs); the
    // types also cover the response a client receives.
    async handle(request, response) {
      if (Number(request.headers["content-length"]) > MAX_BODY_BYTES) {
        // The SDK would refuse it too, but close on a client still sending.
        logRefusal(log, "body-too-large");
        refuse(request, response, 413, "The request's body is too large.");
        return;
      }
      response.once("finish", () => {
        if (response.statusCode >= 400) {
          logRefusal(log, HANDLER_CODES[response.statusCode] ?? "sdk-error");
        }
      });
      await node(
        request as IncomingMessage & { method: string; url: string },
        response,
      );
    },
    close: () => handler.close(),
  };
}

/** Whether a request may be served, and by what. */
export type Access =
  | { readonly kind: "allowed"; readonly handler: McpHttpHandler }
  | {
      readonly kind: "refused";
      readonly code: string;
      readonly challenge: string;
    }
  | {
      readonly kind: "forbidden";
      readonly code: string;
      readonly challenge?: string;
    }
  | { readonly kind: "unavailable"; readonly code: string };

export interface HttpDeps {
  readonly port: number;
  readonly address: string;
  /** Names the server is reached by, besides this machine's own. */
  readonly allowedHosts: readonly string[];
  /** Sites a request may name as its `Origin`, besides those names: scheme, host and port. */
  readonly allowedOrigins: readonly string[];
  /** Decides from the headers alone, before the body is read. */
  readonly access: (headers: RequestHeaders) => Promise<Access>;
  /** JSON documents anyone may read, by path: the auth mode's own. */
  readonly publicDocuments: ReadonlyMap<string, unknown>;
  readonly log: Log;
  readonly limits?: ReceiveLimits;
}

export interface HttpServerHandle {
  readonly port: number;
  /** Stops listening, and closes the connections no request is using. */
  close(): Promise<void>;
}

/** Listens, and resolves once it does; rejects when it can't. */
export function serveOverHttp(deps: HttpDeps): Promise<HttpServerHandle> {
  const answer = createListener(deps);
  const limits = deps.limits ?? DEFAULT_LIMITS;
  const server = createServer(
    {
      headersTimeout: limits.headersTimeoutMs,
      requestTimeout: limits.requestTimeoutMs,
      connectionsCheckingInterval: limits.checkIntervalMs,
      keepAliveTimeout: KEEP_ALIVE_MS,
    },
    (request, response) => {
      answer(request, response).catch(() => {
        deps.log.write({
          level: "error",
          event: "transport",
          message: "Answering a request failed unexpectedly.",
        });
        if (response.headersSent) response.destroy();
        else refuse(request, response, 500, "Internal server error.");
      });
    },
  );
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(deps.port, deps.address, () => {
      server.off("error", reject);
      const address = server.address();
      resolve({
        port:
          address === null || typeof address === "string"
            ? deps.port
            : address.port,
        close: () => new Promise((closed) => server.close(() => closed())),
      });
    });
  });
}

/**
 * A bare hostname or address, and perhaps a port. The SDK's check would
 * read `evil.example@localhost` as localhost, as a URL does.
 */
const HOST = /^(\[[0-9a-f:.]+\]|[a-z0-9._-]+)(:\d{1,5})?$/i;
/** The same after a web scheme; its check of an Origin reads a URL too. */
const ORIGIN = new RegExp(`^https?://${HOST.source.slice(1)}`, "i");

function createListener(deps: HttpDeps) {
  const hosts = [...localhostAllowedHostnames(), ...deps.allowedHosts];
  const originAllowed = (origin: string) =>
    deps.allowedOrigins.includes(origin) ||
    (ORIGIN.test(origin) && validateOriginHeader(origin, hosts).ok);
  return async (request: IncomingMessage, response: ServerResponse) => {
    const refused = (
      status: number,
      code: string,
      message: string,
      challenge?: string,
    ) => {
      logRefusal(deps.log, code);
      refuse(request, response, status, message, challenge);
    };
    const { host, origin } = request.headers;
    if (!HOST.test(host ?? "") || !validateHostHeader(host, hosts).ok) {
      return refused(403, "host-not-allowed", "This Host is not allowed.");
    }
    if (origin !== undefined && !originAllowed(origin)) {
      return refused(403, "origin-not-allowed", "This Origin is not allowed.");
    }
    const path = (request.url ?? "").split("?", 1)[0] ?? "";
    if (path !== MCP_PATH) {
      const document =
        path === HEALTH_PATH ? HEALTHY : deps.publicDocuments.get(path);
      if (document !== undefined && request.method === "GET") {
        return answerJson(request, response, 200, document);
      }
      // Not logged: clients look for OAuth metadata at every connection.
      return refuse(request, response, 404, "Not found.");
    }
    const access = await deps.access(request.headersDistinct);
    switch (access.kind) {
      case "refused":
        return refused(
          401,
          access.code,
          "A valid bearer token is required.",
          access.challenge,
        );
      case "forbidden":
        return refused(
          403,
          access.code,
          "This server doesn't serve you.",
          access.challenge,
        );
      case "unavailable":
        return refused(
          503,
          access.code,
          "The server can't check tokens now; the token may be fine.",
        );
      case "allowed":
        // The token goes no further than here.
        removeAuthorization(request);
        return access.handler.handle(request, response);
    }
  };
}

/** Takes the credential out of all three forms Node keeps the headers in. */
function removeAuthorization(request: IncomingMessage): void {
  delete request.headers.authorization;
  delete request.headersDistinct.authorization;
  const raw = request.rawHeaders;
  for (let at = raw.length - 2; at >= 0; at -= 2) {
    if (raw[at]?.toLowerCase() === "authorization") raw.splice(at, 2);
  }
}

function logRefusal(log: Log, code: string): void {
  log.write({ level: "warn", event: "request", outcome: "failed", code });
}

/** Answers with a JSON-RPC error that has no request id. */
function refuse(
  request: IncomingMessage,
  response: ServerResponse,
  status: number,
  message: string,
  challenge?: string,
): void {
  const error = { jsonrpc: "2.0", error: { code: -32_000, message }, id: null };
  answerJson(
    request,
    response,
    status,
    error,
    challenge === undefined ? {} : { "WWW-Authenticate": challenge },
  );
}

/**
 * Answers without using the body, and closes the connection: Node would
 * read the body to its end to reuse it. But closing it while the client
 * is still sending resets it, and the client may never see the answer.
 * So the whole answer is sent first, and what is left of the body is
 * read and thrown away, up to a limit, before the end.
 */
function answerJson(
  request: IncomingMessage,
  response: ServerResponse,
  status: number,
  value: unknown,
  headers: Record<string, string> = {},
): void {
  const text = JSON.stringify(value);
  response.writeHead(status, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(text),
    Connection: "close",
    ...headers,
  });
  response.write(text);
  discardBody(request, () => response.end());
}

/** Reads what is left of a body, within the limits, then calls `done` once. */
function discardBody(request: IncomingMessage, done: () => void): void {
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    done();
  };
  const timer = setTimeout(finish, DISCARD_MS);
  if (request.readableEnded || request.destroyed) {
    finish();
    return;
  }
  let discarded = 0;
  request.on("data", (chunk: Buffer) => {
    discarded += chunk.length;
    if (discarded > DISCARD_BYTES) finish();
  });
  // Comes after the body's end as well as after a client gone.
  request.once("close", finish);
  request.once("error", finish);
}
