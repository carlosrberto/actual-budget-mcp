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
// 2. Origin, when sent: the same names, else 403. The MCP specification
//    (2025-11-25 and 2026-07-28, Transports, Security) requires this
//    check and the 403.
// 3. Path: `/mcp`, else 404. So a client looking for OAuth metadata
//    finds there is none.
// 4. Access: 401 with a `WWW-Authenticate` challenge for a missing or
//    bad token (Authorization, Error Handling), 403 for someone this
//    server doesn't serve, 503 when it can't tell.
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
//   answers 413. It aborts the exchange when the client goes away.
// - The `Request` it builds carries every header, and reaches the
//   tools' context: the token is removed first.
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
import { sdkLogger } from "./sdk-logger.js";

export const MCP_PATH = "/mcp";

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
 * Streams a client may keep open to hear of changes. The server never
 * announces any, so this only bounds what one person can hold open.
 */
const MAX_SUBSCRIPTIONS = 16;

export interface McpHttpHandler {
  handle(request: IncomingMessage, response: ServerResponse): Promise<void>;
  close(): Promise<void>;
}

/** The SDK's handler for one person's requests: a server from `factory` for each. */
export function createHttpHandler(
  factory: () => McpServer,
  log: Log,
): McpHttpHandler {
  const onerror = () =>
    log.write({
      level: "warn",
      event: "transport",
      message: "The MCP handler refused or failed a request.",
    });
  const handler = createMcpHandler(factory, {
    maxRequestBodySize: MAX_BODY_BYTES,
    maxSubscriptions: MAX_SUBSCRIPTIONS,
    // Streamed, so a read waiting its turn sends a comment every 15
    // seconds and no proxy takes the silence for a dead server.
    responseMode: "sse",
    logger: sdkLogger(log),
    onerror,
  });
  const node = toNodeHandler(handler, {
    maxRequestBodySize: MAX_BODY_BYTES,
    onerror,
  });
  return {
    // A request a server receives always has both (node:http docs); the
    // types also cover the response a client receives.
    handle: (request, response) =>
      node(
        request as IncomingMessage & { method: string; url: string },
        response,
      ),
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
  | { readonly kind: "forbidden"; readonly code: string }
  | { readonly kind: "unavailable"; readonly code: string };

export interface HttpDeps {
  readonly port: number;
  readonly address: string;
  /** Names the server is reached by, besides this machine's own. */
  readonly allowedHosts: readonly string[];
  /** Decides from the headers alone, before the body is read. */
  readonly access: (headers: RequestHeaders) => Promise<Access>;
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
        else refuse(response, 500, "Internal server error.");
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

function createListener(deps: HttpDeps) {
  const hosts = [...localhostAllowedHostnames(), ...deps.allowedHosts];
  return async (request: IncomingMessage, response: ServerResponse) => {
    const refused = (
      status: number,
      code: string,
      message: string,
      headers: Record<string, string> = {},
    ) => {
      deps.log.write({
        level: "warn",
        event: "request",
        outcome: "failed",
        code,
      });
      refuse(response, status, message, headers);
    };
    if (!validateHostHeader(request.headers.host, hosts).ok) {
      return refused(403, "host-not-allowed", "This Host is not allowed.");
    }
    if (!validateOriginHeader(request.headers.origin, hosts).ok) {
      return refused(403, "origin-not-allowed", "This Origin is not allowed.");
    }
    // Not logged: clients look for OAuth metadata at every connection.
    if ((request.url ?? "").split("?", 1)[0] !== MCP_PATH) {
      return refuse(response, 404, "Not found.");
    }
    const access = await deps.access(request.headersDistinct);
    switch (access.kind) {
      case "refused":
        return refused(401, access.code, "A valid bearer token is required.", {
          "WWW-Authenticate": access.challenge,
        });
      case "forbidden":
        return refused(403, access.code, "This server doesn't serve you.");
      case "unavailable":
        return refused(
          503,
          access.code,
          "The server can't check tokens now; the token may be fine.",
        );
      case "allowed":
        // The token goes no further than here.
        delete request.headers.authorization;
        return access.handler.handle(request, response);
    }
  };
}

/** Answers with a JSON-RPC error that has no request id, unread body and all. */
function refuse(
  response: ServerResponse,
  status: number,
  message: string,
  headers: Record<string, string> = {},
): void {
  response.writeHead(status, {
    "Content-Type": "application/json",
    // The body was not read: Node would read it to its end to reuse the
    // connection.
    Connection: "close",
    ...headers,
  });
  response.end(
    JSON.stringify({
      jsonrpc: "2.0",
      error: { code: -32_000, message },
      id: null,
    }),
  );
}
