// The HTTP transport over a real socket, with fake access: which
// requests are refused, how, and that nothing later runs. What an
// allowed request gets from the SDK's handler is tested with a server
// that has one tool.

import { type IncomingHttpHeaders, request } from "node:http";
import { connect } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import {
  CLIENT_CAPABILITIES_META_KEY,
  CLIENT_INFO_META_KEY,
  McpServer,
  PROTOCOL_VERSION_META_KEY,
} from "@modelcontextprotocol/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as z from "zod";
import type { RequestHeaders } from "../auth/types.js";
import { takes } from "../connections/addresses.js";
import { type LogEntry, silentLog } from "../log/index.js";
import { DISCARD_BYTES, DISCARD_MS } from "./answer.js";
import {
  type Access,
  createHttpHandler,
  type HttpDeps,
  type HttpServerHandle,
  MAX_BODY_BYTES,
  type McpHttpHandler,
  serveOverHttp,
} from "./http.js";
import { HEALTH_PATH } from "./paths.js";

const open: HttpServerHandle[] = [];
afterEach(async () => {
  await Promise.all(open.splice(0).map((handle) => handle.close()));
});

interface Answer {
  readonly status: number;
  readonly headers: IncomingHttpHeaders;
  readonly body: string;
}

async function setup(
  access: Access | (() => Promise<Access>),
  change: Partial<HttpDeps> = {},
) {
  const logged: LogEntry[] = [];
  const asked: RequestHeaders[] = [];
  const handle = await serveOverHttp({
    port: 0,
    address: "127.0.0.1",
    allowedHosts: ["mcp.example.com"],
    allowedOrigins: ["https://client.example"],
    access: async (headers) => {
      // As they were: the token is removed from the request afterwards.
      asked.push({ ...headers });
      return typeof access === "function" ? access() : access;
    },
    publicDocuments: new Map([["/.well-known/doc", { hello: "world" }]]),
    log: { write: (entry) => logged.push(entry) },
    ...change,
  });
  open.push(handle);
  const send = (
    options: {
      method?: string;
      path?: string;
      headers?: Record<string, string | string[]>;
      body?: string;
    } = {},
  ) =>
    new Promise<Answer>((resolve, reject) => {
      const outgoing = request(
        {
          host: "127.0.0.1",
          port: handle.port,
          method: options.method ?? "POST",
          path: options.path ?? "/mcp",
          agent: false,
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json, text/event-stream",
            ...options.headers,
          },
        },
        (incoming) => {
          let body = "";
          incoming.setEncoding("utf8");
          incoming.on("data", (chunk: string) => {
            body += chunk;
          });
          incoming.on("end", () =>
            resolve({
              status: incoming.statusCode ?? 0,
              headers: incoming.headers,
              body,
            }),
          );
        },
      );
      outgoing.on("error", reject);
      outgoing.end(options.body ?? "{}");
    });
  return { handle, send, logged, asked };
}

/** A handler that answers 200 and keeps the headers it was given. */
function fakeHandler() {
  const seen: IncomingHttpHeaders[] = [];
  const handler: McpHttpHandler = {
    async handle(incoming, response) {
      seen.push({ ...incoming.headers });
      response.end("handled");
    },
    close: async () => undefined,
  };
  return { seen, allowed: { kind: "allowed", handler } as const };
}

describe("Host", () => {
  it.each(["localhost", "127.0.0.1:1234", "[::1]:80", "MCP.example.com:443"])(
    "allows %s",
    async (host) => {
      const { send } = await setup(fakeHandler().allowed);
      expect((await send({ headers: { Host: host } })).status).toBe(200);
    },
  );

  it.each([
    "evil.example",
    "mcp.example.com.evil.example",
    "a b",
    "10.0.0.1",
    "evil.example@localhost",
    "localhost/x",
  ])(
    "refuses %s with a 403 before asking who it is, quoting nothing",
    async (host) => {
      const { send, asked, logged } = await setup(fakeHandler().allowed);
      const { status, body } = await send({ headers: { Host: host } });
      expect(status).toBe(403);
      expect(body).not.toContain(host);
      expect(asked).toEqual([]);
      expect(logged).toEqual([
        {
          level: "warn",
          event: "request",
          outcome: "failed",
          code: "host-not-allowed",
        },
      ]);
    },
  );
});

describe("Origin", () => {
  it.each([
    "http://localhost:3000",
    "https://mcp.example.com",
    "http://[::1]:3000",
    "https://client.example",
  ])("allows %s", async (origin) => {
    const { send } = await setup(fakeHandler().allowed);
    expect((await send({ headers: { Origin: origin } })).status).toBe(200);
  });

  it.each([
    "https://evil.example",
    "null",
    "nonsense",
    "http://evil.example@localhost",
    "http://localhost/x",
    "http://client.example",
    "https://client.example:8443",
    "https://www.client.example",
    "https://client.example.evil.example",
  ])("refuses %s with a 403 before asking who it is", async (origin) => {
    const { send, asked, logged } = await setup(fakeHandler().allowed);
    expect((await send({ headers: { Origin: origin } })).status).toBe(403);
    expect(asked).toEqual([]);
    expect(logged).toMatchObject([{ code: "origin-not-allowed" }]);
  });
});

it("doesn't take an allowed Origin for a Host", async () => {
  const { send, logged } = await setup(fakeHandler().allowed);
  const headers = { Host: "client.example" };
  expect((await send({ headers })).status).toBe(403);
  expect(logged).toMatchObject([{ code: "host-not-allowed" }]);
});

describe("the path", () => {
  it.each([
    "/",
    "/mcp/",
    "/.well-known/oauth-protected-resource/mcp",
    "/register",
  ])("answers 404 on %s, asking no one", async (path) => {
    const { send, asked } = await setup(fakeHandler().allowed);
    expect((await send({ path })).status).toBe(404);
    expect(asked).toEqual([]);
  });

  it("answers a document the auth mode publishes to anyone, on GET only", async () => {
    const { send, asked } = await setup(fakeHandler().allowed);
    const path = "/.well-known/doc";
    const { status, body } = await send({ path, method: "GET", body: "" });
    expect([status, body]).toEqual([200, '{"hello":"world"}']);
    expect((await send({ path })).status).toBe(404);
    expect(asked).toEqual([]);
  });

  it("answers a health check, asking no one and logging nothing", async () => {
    const { send, asked, logged } = await setup(fakeHandler().allowed);
    const get = { path: HEALTH_PATH, method: "GET", body: "" };
    const { status, body } = await send(get);
    expect([status, body]).toEqual([200, '{"status":"ok"}']);
    expect((await send({ path: HEALTH_PATH })).status).toBe(404);
    expect(asked).toEqual([]);
    expect(logged).toEqual([]);
    const foreign = { ...get, headers: { Host: "evil.example" } };
    expect((await send(foreign)).status).toBe(403);
  });

  it("never reads a token from the query", async () => {
    const { send, asked } = await setup(fakeHandler().allowed);
    expect((await send({ path: "/mcp?access_token=x" })).status).toBe(200);
    expect(JSON.stringify(asked)).not.toContain("access_token");
  });
});

describe("access", () => {
  it("answers a refusal with 401 and its challenge, keeping the reason to the log", async () => {
    const { send, logged } = await setup({
      kind: "refused",
      code: "unknown-token",
      challenge: 'Bearer realm="x"',
    });
    const answer = await send({ headers: { Authorization: "Bearer abm_x" } });
    expect(answer.status).toBe(401);
    expect(answer.headers["www-authenticate"]).toBe('Bearer realm="x"');
    expect(answer.body).not.toContain("unknown-token");
    expect(JSON.parse(answer.body)).toEqual({
      jsonrpc: "2.0",
      error: { code: -32_000, message: "A valid bearer token is required." },
      id: null,
    });
    expect(logged).toMatchObject([{ code: "unknown-token" }]);
    expect(JSON.stringify(logged)).not.toContain("abm_x");
  });

  it.each([
    ["forbidden", 403],
    ["unavailable", 503],
  ] as const)("answers %s with %i, and no challenge", async (kind, status) => {
    const { send, logged } = await setup({ kind, code: "why" });
    const answer = await send();
    expect(answer.status).toBe(status);
    expect(answer.headers["www-authenticate"]).toBeUndefined();
    expect(logged).toMatchObject([{ code: "why" }]);
  });

  it("answers forbidden with the auth mode's challenge, when it has one", async () => {
    const challenge = 'Bearer error="insufficient_scope"';
    const { send } = await setup({ kind: "forbidden", code: "x", challenge });
    const answer = await send();
    expect(answer.status).toBe(403);
    expect(answer.headers["www-authenticate"]).toBe(challenge);
  });

  it("closes the connection after a refusal, though asked to keep it", async () => {
    const { send } = await setup({ kind: "unavailable", code: "x" });
    const answer = await send({ headers: { Connection: "keep-alive" } });
    expect(answer.headers.connection).toBe("close");
  });

  it("hands over every Authorization header sent", async () => {
    const { send, asked } = await setup(fakeHandler().allowed);
    await send({ headers: { Authorization: ["Bearer a", "Bearer b"] } });
    expect(asked[0]?.authorization).toEqual(["Bearer a", "Bearer b"]);
  });

  it("answers 500, saying nothing of why, when something throws", async () => {
    const { send, logged } = await setup(() =>
      Promise.reject(new Error("a secret path")),
    );
    const { status, body } = await send();
    expect(status).toBe(500);
    expect(body + JSON.stringify(logged)).not.toContain("a secret path");
    expect(logged).toMatchObject([{ level: "error", event: "transport" }]);
  });
});

/** Everything reachable from a value, as text: what a tool could read. */
function everything(root: unknown): string {
  const seen = new Set<unknown>([globalThis]);
  const found: string[] = [];
  const queue = [root];
  while (queue.length > 0) {
    const value = queue.pop();
    if (value === null || typeof value !== "object") {
      if (typeof value !== "function") found.push(String(value));
      continue;
    }
    if (seen.has(value)) continue;
    seen.add(value);
    for (const key of Reflect.ownKeys(value)) {
      found.push(String(key));
      try {
        queue.push(Reflect.get(value, key));
      } catch {
        // A getter that refuses gives a tool nothing either.
      }
    }
    if (value instanceof Request) queue.push(value.url, value.headers);
    if (
      value instanceof Headers ||
      value instanceof Map ||
      value instanceof Set
    ) {
      queue.push(...value);
    }
  }
  return found.join("\n");
}

describe("requests that are handed over", () => {
  const handed = async () => {
    const taken: string[] = [];
    const one = await setup(
      { kind: "refused", code: "no-token", challenge: "Bearer" },
      {
        handedOver: {
          takes,
          async handle(incoming, response) {
            taken.push(`${incoming.method} ${incoming.url}`);
            response.end("theirs");
          },
        },
      },
    );
    return { ...one, taken };
  };
  const headers = { Host: "mcp.example.com" };

  it("are those of the maker of tokens, and nothing near them", async () => {
    const { send, taken, asked } = await handed();
    for (const [method, path] of [
      ["GET", "/authorize?a=b"],
      ["GET", "/authorize/an-id"],
      ["POST", "/token"],
      ["OPTIONS", "/token"],
      ["POST", "/revoke"],
    ] as const) {
      expect((await send({ method, path, headers, body: "" })).body).toBe(
        "theirs",
      );
    }
    expect(taken).toHaveLength(5);
    for (const [method, path] of [
      ["POST", "/authorize"],
      ["GET", "/token"],
      ["DELETE", "/token"],
      ["POST", "/token/more"],
      ["GET", "/authorized"],
      ["GET", "/jwks"],
      ["GET", "/.well-known/openid-configuration"],
    ] as const) {
      const { status } = await send({ method, path, headers, body: "" });
      expect([path, status]).toEqual([path, 404]);
    }
    expect(taken).toHaveLength(5);
    expect(asked).toEqual([]);
  });

  it("come from any site only where no cookie counts, and for our name alone", async () => {
    const { send, taken } = await handed();
    const evil = { ...headers, Origin: "https://evil.example.com" };
    expect((await send({ path: "/token", headers: evil })).status).toBe(200);
    const page = { method: "GET", path: "/authorize", headers: evil, body: "" };
    expect((await send(page)).status).toBe(403);
    const other = { Host: "evil.example.com" };
    expect((await send({ path: "/token", headers: other })).status).toBe(403);
    expect(taken).toEqual(["POST /token"]);
  });
});

describe("the MCP handler", () => {
  const VERSION = "2026-07-28";

  async function mcp() {
    let calls = 0;
    /** What the tool was given, call by call. */
    const given: unknown[] = [];
    const logged: LogEntry[] = [];
    const handler = createHttpHandler(
      (...context: unknown[]) => {
        const server = new McpServer({ name: "test", version: "0.0.0" });
        server.registerTool(
          "ping",
          { inputSchema: z.object({ pad: z.string().optional() }) },
          async (...received) => {
            calls += 1;
            given.push(received, context, server);
            return { content: [{ type: "text", text: "pong" }] };
          },
        );
        return server;
      },
      { write: (entry) => logged.push(entry) },
    );
    const { send } = await setup({ kind: "allowed", handler });
    return { send, calls: () => calls, given, logged };
  }

  const rpc = (method: string, params: object) =>
    JSON.stringify({ jsonrpc: "2.0", id: 1, method, params });
  const call = (pad = "") =>
    rpc("tools/call", { name: "ping", arguments: { pad } });
  /** The same request in the 2026-07-28 protocol: headers and envelope. */
  const modern = (method: string, params: object, name?: string) => ({
    headers: {
      "MCP-Protocol-Version": VERSION,
      "Mcp-Method": method,
      ...(name === undefined ? {} : { "Mcp-Name": name }),
    },
    body: rpc(method, {
      ...params,
      _meta: {
        [PROTOCOL_VERSION_META_KEY]: VERSION,
        [CLIENT_INFO_META_KEY]: { name: "test", version: "0.0.0" },
        [CLIENT_CAPABILITIES_META_KEY]: {},
      },
    }),
  });

  it("answers a 2025-era call with no session", async () => {
    const { send, logged } = await mcp();
    const answer = await send({ body: call() });
    expect(answer.status).toBe(200);
    expect(answer.body).toContain("pong");
    expect(answer.headers["mcp-session-id"]).toBeUndefined();
    expect(logged).toEqual([]);
  });

  it.each([
    ["2025", { headers: {}, body: call() }],
    [
      "2026",
      modern("tools/call", { name: "ping", arguments: { pad: "" } }, "ping"),
    ],
  ])(
    "gives a real tool nothing of the token, in the %s protocol",
    async (_era, { headers, body }) => {
      const { send, given } = await mcp();
      const answer = await send({
        headers: {
          ...headers,
          Authorization: "Bearer abm_x",
          "X-Custom": "seen",
        },
        body,
      });
      expect(answer.body).toContain("pong");
      const text = everything(given);
      // The walk does reach the request's headers.
      expect(text).toContain("seen");
      expect(text).not.toContain("abm_x");
    },
  );

  it("takes the token out of every form Node keeps the headers in", async () => {
    let found = "";
    const { send } = await setup({
      kind: "allowed",
      handler: {
        async handle(incoming, response) {
          found = JSON.stringify([
            incoming.headers,
            incoming.headersDistinct,
            incoming.rawHeaders,
          ]);
          response.end();
        },
        close: async () => undefined,
      },
    });
    await send({
      headers: { Authorization: "Bearer abm_x", "X-Custom": "seen" },
    });
    expect(found).toContain("seen");
    expect(found.toLowerCase()).not.toMatch(/abm_x|authorization/);
  });

  it("opens no stream to hear of changes: there are none to announce", async () => {
    const { send, logged } = await mcp();
    const { body } = await send(
      modern("subscriptions/listen", {
        notifications: { toolsListChanged: true },
      }),
    );
    expect(body).toContain("Subscription limit reached");
    expect(logged).toEqual([]);
  });

  it.each([
    ["GET", { method: "GET", body: "" }, 405, "method-not-allowed"],
    ["DELETE", { method: "DELETE", body: "" }, 405, "method-not-allowed"],
    [
      "a body that isn't JSON by its type",
      { headers: { "Content-Type": "text/plain" }, body: call() },
      415,
      "not-json",
    ],
    ["a body that isn't JSON", { body: "{" }, 400, "bad-request"],
  ])(
    "answers %s with its status, and logs why",
    async (_what, options, status, code) => {
      const { send, logged } = await mcp();
      expect((await send(options)).status).toBe(status);
      // Logged once the answer is out, so perhaps just after it arrives.
      await vi.waitFor(() =>
        expect(logged).toEqual([
          { level: "warn", event: "request", outcome: "failed", code },
        ]),
      );
    },
  );

  it("answers 413 to a body over the limit, running nothing", async () => {
    const { send, calls, logged } = await mcp();
    const room = MAX_BODY_BYTES - call().length;
    expect((await send({ body: call("x".repeat(room)) })).status).toBe(200);
    expect(calls()).toBe(1);
    expect((await send({ body: call("x".repeat(room + 1)) })).status).toBe(413);
    expect(calls()).toBe(1);
    expect(logged).toMatchObject([{ code: "body-too-large" }]);
  });

  it("stops a body over the limit whose size was not declared", async () => {
    const { send, calls } = await mcp();
    // The client may see the answer or a reset, never a run.
    const answer = await send({
      headers: { "Transfer-Encoding": "chunked" },
      body: call("x".repeat(MAX_BODY_BYTES)),
    }).catch(() => ({ status: 413 }));
    expect(answer.status).toBe(413);
    expect(calls()).toBe(0);
  });
});

describe("a refused request's body", () => {
  /** A refused request that declares `length` bytes and has sent none. */
  async function refused(
    length: number,
    access: Access = { kind: "unavailable", code: "x" },
    status = 503,
  ) {
    const { handle } = await setup(access);
    const socket = connect(handle.port, "127.0.0.1");
    let text = "";
    let closed = false;
    socket.setEncoding("utf8");
    socket.on("data", (chunk: string) => {
      text += chunk;
    });
    // Cut off while sending, a client may see a reset.
    socket.on("error", () => undefined);
    const end = new Promise<void>((resolve) => {
      const done = () => {
        closed = true;
        resolve();
      };
      socket.once("end", done);
      socket.once("close", done);
    });
    socket.write(
      `POST /mcp HTTP/1.1\r\nHost: localhost\r\nContent-Length: ${length}\r\n\r\n`,
    );
    await vi.waitFor(() => expect(text).toContain(`HTTP/1.1 ${status} `));
    return { socket, end, closed: () => closed };
  }

  it("is read to its end before the connection closes, the answer sent first", async () => {
    const { socket, end, closed } = await refused(200_000);
    socket.write("x".repeat(100_000));
    await sleep(100);
    expect(closed()).toBe(false);
    socket.write("x".repeat(100_000));
    const began = performance.now();
    await end;
    // By the body's end, not the time limit.
    expect(performance.now() - began).toBeLessThan(DISCARD_MS / 2);
  });

  it("is read before the connection closes when its size is what is refused", async () => {
    const handler = createHttpHandler(
      () => new McpServer({ name: "test", version: "0.0.0" }),
      silentLog,
    );
    const { closed } = await refused(
      MAX_BODY_BYTES + 1,
      { kind: "allowed", handler },
      413,
    );
    await sleep(100);
    expect(closed()).toBe(false);
  });

  it("is read no further than the limit", async () => {
    const { socket, end } = await refused(DISCARD_BYTES * 4);
    const began = performance.now();
    socket.write("x".repeat(DISCARD_BYTES * 2));
    await end;
    expect(performance.now() - began).toBeLessThan(DISCARD_MS / 2);
  });

  it("is waited for no longer than the limit", async () => {
    const { end } = await refused(100);
    const began = performance.now();
    await end;
    expect(performance.now() - began).toBeLessThan(DISCARD_MS * 2);
  });
});

describe("a slow client", () => {
  it.each([
    [
      "headers don't",
      "",
      { headersTimeoutMs: 100, requestTimeoutMs: 60_000, checkIntervalMs: 50 },
    ],
    [
      "body doesn't",
      "Content-Length: 100\r\n\r\n{",
      { headersTimeoutMs: 100, requestTimeoutMs: 200, checkIntervalMs: 50 },
    ],
  ])("is cut off when its %s end in time", async (_what, rest, limits) => {
    const handler: McpHttpHandler = {
      // Reads the body, as the SDK's handler does; it never ends.
      handle: async (incoming) => {
        for await (const _ of incoming);
      },
      close: async () => undefined,
    };
    const { handle } = await setup({ kind: "allowed", handler }, { limits });
    const received = await new Promise<string>((resolve, reject) => {
      let text = "";
      const socket = connect(handle.port, "127.0.0.1", () => {
        socket.write(`POST /mcp HTTP/1.1\r\nHost: localhost\r\n${rest}`);
      });
      socket.setEncoding("utf8");
      socket.on("data", (chunk: string) => {
        text += chunk;
      });
      socket.on("error", reject);
      socket.on("close", () => resolve(text));
    });
    expect(received).toMatch(/^HTTP\/1\.1 408 /);
  });
});

describe("listening", () => {
  it("rejects when the port is taken", async () => {
    const { handle } = await setup(fakeHandler().allowed);
    await expect(
      setup(fakeHandler().allowed, { port: handle.port }),
    ).rejects.toMatchObject({ code: "EADDRINUSE" });
  });
});
