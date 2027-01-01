// Reading a stranger's document, against a real HTTPS server of this machine
// that counts who connects. Its address is a private one, so each test that
// reads from it says that this one is allowed.

import type { LookupAddress } from "node:dns";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createServer } from "node:https";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { certificateFor } from "../testing/certificate.js";
import { tempDirs } from "../testing/temp-dir.js";
import { AppUnreadableError } from "./apps.js";
import { type CarefulFetchDeps, createCarefulFetch } from "./careful-fetch.js";

const HOST = "docs.example.com";
const ADDRESS = `https://${HOST}/client.json`;
const HERE: LookupAddress = { address: "127.0.0.1", family: 4 };

const newDir = tempDirs("abm-fetch-");
let port = 0;
let ca = "";
let connected = 0;
let asked: IncomingMessage[] = [];
let respond: (response: ServerResponse) => void = () => undefined;
let close = () => undefined as unknown;

beforeAll(async () => {
  const { key, cert } = certificateFor(HOST, newDir());
  ca = cert;
  const server = createServer({ key, cert }, (request, response) => {
    asked.push(request);
    respond(response);
  });
  server.on("connection", () => {
    connected += 1;
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  port = (server.address() as AddressInfo).port;
  close = () => {
    server.closeAllConnections();
    return new Promise((done) => server.close(done));
  };
});
afterAll(() => close());
beforeEach(() => {
  connected = 0;
  asked = [];
  respond = (response) => response.end("{}");
});

const fetchWith = (deps: Partial<CarefulFetchDeps> = {}) =>
  createCarefulFetch({
    lookup: async () => [HERE],
    isAllowed: (address) => address === HERE.address,
    connection: { port, ca },
    ...deps,
  });

const codeOf = async (read: Promise<string>) => {
  try {
    await read;
    return "read";
  } catch (thrown) {
    if (thrown instanceof AppUnreadableError) return thrown.code;
    throw thrown;
  }
};

describe("reading a document", () => {
  it("gives its text, and says nothing of who asks", async () => {
    respond = (response) => response.end('{"a":"é"}');
    expect(await fetchWith()(ADDRESS)).toBe('{"a":"é"}');
    const [request] = asked;
    expect(request?.url).toBe("/client.json");
    expect(request?.headers.host).toContain(HOST);
    expect(request?.headers["user-agent"]).toBe("actual-budget-mcp");
    expect(request?.headers.cookie).toBeUndefined();
  });

  it.each([
    ["this machine", ["127.0.0.1"]],
    ["the network", ["192.168.1.10"]],
    ["a cloud's own data", ["169.254.169.254"]],
    ["one of several", ["93.184.215.14", "10.0.0.1"]],
    ["IPv6 of this machine", ["::1"]],
    ["IPv4 written as IPv6", ["::ffff:127.0.0.1"]],
  ])("never connects to a private address: %s", async (_what, addresses) => {
    const read = createCarefulFetch({
      lookup: async () =>
        addresses.map((address) => ({
          address,
          family: address.includes(":") ? 6 : 4,
        })),
      connection: { port, ca },
    });
    expect(await codeOf(read(ADDRESS))).toBe("document-address-private");
    expect(connected).toBe(0);
  });

  it("goes to the address it checked, when the name says another next", async () => {
    const answers = [[HERE], [{ address: "10.0.0.1", family: 4 }]];
    let looked = 0;
    const read = fetchWith({
      lookup: async () => answers[looked++] ?? [],
    });
    expect(await codeOf(read(ADDRESS))).toBe("read");
    expect(looked).toBe(1);
    expect(connected).toBe(1);
    expect(await codeOf(read(ADDRESS))).toBe("document-address-private");
    expect(connected).toBe(1);
  });

  it("follows no redirect", async () => {
    respond = (response) => {
      response.writeHead(302, { Location: `https://${HOST}/other.json` });
      response.end();
    };
    expect(await codeOf(fetchWith()(ADDRESS))).toBe("document-not-there");
    expect(asked).toHaveLength(1);
  });

  it("takes no certificate but the name's own", async () => {
    const other = "https://other.example.com/client.json";
    expect(await codeOf(fetchWith()(other))).toBe("document-unreachable");
    const untrusted = fetchWith({ connection: { port } });
    expect(await codeOf(untrusted(ADDRESS))).toBe("document-unreachable");
    expect(asked).toHaveLength(0);
  });

  it.each([
    ["http://docs.example.com/client.json"],
    ["https://127.0.0.1/client.json"],
    ["https://[::1]/client.json"],
  ])("isn't for %s", async (address) => {
    expect(await codeOf(fetchWith()(address))).toBe("document-address-refused");
    expect(connected).toBe(0);
  });

  it("stops at a size, whatever the answer says of it", async () => {
    respond = (response) => {
      response.write("x".repeat(20 * 1024));
      response.end("x".repeat(20 * 1024));
    };
    expect(await codeOf(fetchWith()(ADDRESS))).toBe("document-too-large");
  });

  it("stops after a while: in the answer, and in the name's lookup", async () => {
    respond = (response) => {
      response.write("{");
    };
    const slow = fetchWith({ timeoutMs: 200 });
    expect(await codeOf(slow(ADDRESS))).toBe("document-unreachable");
    const lost = fetchWith({
      timeoutMs: 50,
      lookup: (_host, signal) =>
        new Promise((_found, stopped) => {
          signal.addEventListener("abort", () => stopped(signal.reason));
        }),
    });
    expect(await codeOf(lost(ADDRESS))).toBe("document-host-unknown");
  });

  it("takes no answer that was cut short", async () => {
    respond = (response) => {
      response.writeHead(200, { "Content-Length": "100" });
      response.write("{}");
      setTimeout(() => response.destroy(), 20);
    };
    expect(await codeOf(fetchWith()(ADDRESS))).toBe("document-unreachable");
  });

  it("says so when the name isn't one", async () => {
    const lost = fetchWith({ lookup: () => Promise.reject(new Error("x")) });
    expect(await codeOf(lost(ADDRESS))).toBe("document-host-unknown");
    const none = fetchWith({ lookup: async () => [] });
    expect(await codeOf(none(ADDRESS))).toBe("document-address-private");
  });
});
