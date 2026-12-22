import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { silentLog } from "../log/index.js";
import { serveOverHttp } from "../transport/http.js";
import { addressToAsk, answersHealth } from "./health.js";

const closing: (() => void)[] = [];
afterEach(() => {
  for (const close of closing.splice(0)) close();
});

async function listening(answer: RequestListener): Promise<number> {
  const server: Server = createServer(answer);
  closing.push(() => {
    server.closeAllConnections();
    server.close();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return (server.address() as AddressInfo).port;
}

describe("answersHealth", () => {
  it("is true of the real transport, asked by the address it listens on", async () => {
    const handle = await serveOverHttp({
      port: 0,
      address: "0.0.0.0",
      allowedHosts: [],
      allowedOrigins: [],
      access: async () => ({ kind: "unavailable", code: "never-asked" }),
      publicDocuments: new Map(),
      log: silentLog,
    });
    closing.push(() => void handle.close());
    expect(await answersHealth({ port: handle.port, address: "0.0.0.0" })).toBe(
      true,
    );
  });

  it("is false when the answer isn't a 200", async () => {
    const port = await listening((_, response) => {
      response.writeHead(503).end();
    });
    expect(await answersHealth({ port, address: "127.0.0.1" })).toBe(false);
  });

  it("is false when nothing answers in time", async () => {
    const port = await listening(() => undefined);
    expect(await answersHealth({ port, address: "127.0.0.1" }, 50)).toBe(false);
  });

  it("is false when nothing listens", async () => {
    const port = await listening(() => undefined);
    for (const close of closing.splice(0)) close();
    expect(await answersHealth({ port, address: "127.0.0.1" })).toBe(false);
  });
});

describe("addressToAsk", () => {
  it.each([
    ["0.0.0.0", "127.0.0.1"],
    ["::", "::1"],
    ["127.0.0.1", "127.0.0.1"],
    ["192.0.2.7", "192.0.2.7"],
  ])("asks a server on %s at %s", (address, asked) => {
    expect(addressToAsk(address)).toBe(asked);
  });
});
