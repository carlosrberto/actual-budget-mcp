// Pages over a real socket: which requests reach them, what they are given
// and what is sent back.

import { connect } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { silentLog } from "../log/index.js";
import { type HttpServerHandle, serveOverHttp } from "./http.js";
import type { PageAnswer, PageRequest } from "./pages.js";

const open: HttpServerHandle[] = [];
afterEach(async () => {
  await Promise.all(open.splice(0).map((handle) => handle.close()));
});

async function setup(
  answer: (request: PageRequest) => Promise<PageAnswer> = async () => ({
    status: 200,
    headers: { "Content-Type": "text/html", "Set-Cookie": ["a=1", "b=2"] },
    body: "<p>é</p>",
  }),
) {
  const asked: PageRequest[] = [];
  const handle = await serveOverHttp({
    port: 0,
    address: "127.0.0.1",
    allowedHosts: [],
    allowedOrigins: [],
    access: async () => ({ kind: "forbidden", code: "x" }),
    publicDocuments: new Map(),
    pages: {
      prefix: "/pages",
      answer: async (request) => {
        asked.push(request);
        return answer(request);
      },
    },
    log: silentLog,
  });
  open.push(handle);
  const send = (path: string, init?: RequestInit) =>
    fetch(`http://127.0.0.1:${handle.port}${path}`, init);
  return { send, asked, port: handle.port };
}

const echo = async (request: PageRequest): Promise<PageAnswer> => ({
  status: 200,
  headers: {},
  body: JSON.stringify(await request.readBody(10)),
});

describe("pages", () => {
  it("are asked for their path and what is under it, and nothing else", async () => {
    const { send, asked } = await setup();
    await send("/pages?a=1&a=2");
    await send("/pages/x/y");
    expect(asked.map(({ method, path }) => [method, path])).toEqual([
      ["GET", "/pages"],
      ["GET", "/pages/x/y"],
    ]);
    expect(asked[0]?.query.getAll("a")).toEqual(["1", "2"]);
    for (const path of ["/pagesx", "/other", "/", "/x/pages"]) {
      expect((await send(path)).status).toBe(404);
    }
    expect((await send("/mcp")).status).toBe(403);
    expect(asked).toHaveLength(2);
  });

  it("answer with their status, headers and text", async () => {
    const { send } = await setup();
    const answer = await send("/pages");
    expect(answer.status).toBe(200);
    expect(answer.headers.getSetCookie()).toEqual(["a=1", "b=2"]);
    expect(await answer.text()).toBe("<p>é</p>");
  });

  it("are behind the checks of Host and Origin", async () => {
    const { send, asked } = await setup();
    const origin = "https://evil.example";
    expect((await send("/pages", { headers: { origin } })).status).toBe(403);
    expect(asked).toEqual([]);
  });

  it("get a body up to the size they ask for", async () => {
    const { send } = await setup(echo);
    const post = async (body: string) =>
      (await send("/pages", { method: "POST", body })).json();
    expect(await post("0123456789")).toBe("0123456789");
    expect(await post("0123456789x")).toBeNull();
  });

  it("get none of a larger body whose size wasn't said", async () => {
    const { port } = await setup(echo);
    const answer = await new Promise<string>((resolve, reject) => {
      const socket = connect(port, "127.0.0.1", () => {
        socket.write(
          "POST /pages HTTP/1.1\r\nHost: 127.0.0.1\r\nTransfer-Encoding: chunked\r\n\r\n6\r\n012345\r\n6\r\n012345\r\n0\r\n\r\n",
        );
      });
      let text = "";
      socket.on("data", (chunk) => {
        text += String(chunk);
      });
      socket.on("end", () => resolve(text));
      socket.on("error", reject);
    });
    expect(answer).toMatch(/^HTTP\/1\.1 200 [\s\S]*null/);
  });

  it("that fail are a 500 that says nothing", async () => {
    const { send } = await setup(async () => {
      throw new Error("a secret");
    });
    const answer = await send("/pages");
    expect(answer.status).toBe(500);
    expect(await answer.text()).not.toContain("secret");
  });
});
