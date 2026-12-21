// The HTTP transport over a real socket, with fake access: which
// requests are refused, how, and that nothing later runs. What an
// allowed request gets from the SDK's handler is tested with a server
// that has one tool.

import { type IncomingHttpHeaders, request } from "node:http";
import { connect } from "node:net";
import { McpServer } from "@modelcontextprotocol/server";
import { afterEach, describe, expect, it } from "vitest";
import * as z from "zod";
import type { RequestHeaders } from "../auth/types.js";
import { type LogEntry, silentLog } from "../log/index.js";
import {
  type Access,
  createHttpHandler,
  type HttpDeps,
  type HttpServerHandle,
  MAX_BODY_BYTES,
  type McpHttpHandler,
  serveOverHttp,
} from "./http.js";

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
    access: async (headers) => {
      asked.push(headers);
      return typeof access === "function" ? access() : access;
    },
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

  it.each(["evil.example", "mcp.example.com.evil.example", "a b", "10.0.0.1"])(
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
  it.each(["http://localhost:3000", "https://mcp.example.com"])(
    "allows %s",
    async (origin) => {
      const { send } = await setup(fakeHandler().allowed);
      expect((await send({ headers: { Origin: origin } })).status).toBe(200);
    },
  );

  it.each(["https://evil.example", "null", "nonsense"])(
    "refuses %s with a 403 before asking who it is",
    async (origin) => {
      const { send, asked, logged } = await setup(fakeHandler().allowed);
      expect((await send({ headers: { Origin: origin } })).status).toBe(403);
      expect(asked).toEqual([]);
      expect(logged).toMatchObject([{ code: "origin-not-allowed" }]);
    },
  );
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

  it("hands over every Authorization header sent", async () => {
    const { send, asked } = await setup(fakeHandler().allowed);
    await send({ headers: { Authorization: ["Bearer a", "Bearer b"] } });
    expect(asked[0]?.authorization).toEqual(["Bearer a", "Bearer b"]);
  });

  it("gives the token to nothing after it", async () => {
    const { allowed, seen } = fakeHandler();
    const { send } = await setup(allowed);
    await send({ headers: { Authorization: "Bearer abm_x" } });
    expect(seen).toHaveLength(1);
    expect(JSON.stringify(seen)).not.toContain("abm_x");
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

describe("the MCP handler", () => {
  async function mcp() {
    let calls = 0;
    const handler = createHttpHandler(() => {
      const server = new McpServer({ name: "test", version: "0.0.0" });
      server.registerTool(
        "ping",
        { inputSchema: z.object({ pad: z.string().optional() }) },
        async () => {
          calls += 1;
          return { content: [{ type: "text", text: "pong" }] };
        },
      );
      return server;
    }, silentLog);
    const { send } = await setup({ kind: "allowed", handler });
    return { send, calls: () => calls };
  }
  const call = (pad = "") =>
    JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "ping", arguments: { pad } },
    });

  it("answers a 2025-era call with no session", async () => {
    const { send } = await mcp();
    const answer = await send({ body: call() });
    expect(answer.status).toBe(200);
    expect(answer.body).toContain("pong");
    expect(answer.headers["mcp-session-id"]).toBeUndefined();
  });

  it.each(["GET", "DELETE"])("answers %s with 405", async (method) => {
    const { send } = await mcp();
    expect((await send({ method, body: "" })).status).toBe(405);
  });

  it("answers 415 to a body that isn't JSON by its type", async () => {
    const { send } = await mcp();
    const headers = { "Content-Type": "text/plain" };
    expect((await send({ headers, body: call() })).status).toBe(415);
  });

  it("answers 413 to a body over the limit, running nothing", async () => {
    const { send, calls } = await mcp();
    const room = MAX_BODY_BYTES - call().length;
    expect((await send({ body: call("x".repeat(room)) })).status).toBe(200);
    expect(calls()).toBe(1);
    expect((await send({ body: call("x".repeat(room + 1)) })).status).toBe(413);
    expect(calls()).toBe(1);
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
