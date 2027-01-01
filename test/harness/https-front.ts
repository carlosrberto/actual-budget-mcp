// HTTPS before a server that speaks HTTP, as a proxy in front of a deployment
// does it. Its certificate is made for the run, and trusted by this process and
// by the Chrome that is given its key, by nothing else.

import { createHash, X509Certificate } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { request } from "node:http";
import { createServer } from "node:https";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getCACertificates, setDefaultCACertificates } from "node:tls";
import { certificateFor } from "../../src/testing/certificate.js";

export interface HttpsFront {
  readonly origin: string;
  /** What has Chrome trust it. */
  readonly chromeFlag: string;
  stop(): Promise<void>;
}

/** In front of `port` on this machine, as `localhost` at another port. */
export async function startHttpsFront(port: number): Promise<HttpsFront> {
  const { key, cert } = certificateFor(
    "localhost",
    mkdtempSync(join(tmpdir(), "e2e-https-")),
  );
  setDefaultCACertificates([...getCACertificates(), cert]);
  const server = createServer({ key, cert }, (incoming, outgoing) => {
    const { method, url, headers } = incoming;
    const inner = request(
      { host: "127.0.0.1", port, method, path: url, headers },
      (answer) => {
        outgoing.writeHead(answer.statusCode ?? 502, answer.headers);
        answer.pipe(outgoing);
      },
    );
    inner.on("error", () => outgoing.destroy());
    outgoing.on("close", () => inner.destroy());
    incoming.pipe(inner);
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const publicKey = new X509Certificate(cert).publicKey.export({
    type: "spki",
    format: "der",
  });
  const pin = createHash("sha256").update(publicKey).digest("base64");
  return {
    origin: `https://localhost:${(server.address() as AddressInfo).port}`,
    chromeFlag: `--ignore-certificate-errors-spki-list=${pin}`,
    stop: () =>
      new Promise((done) => {
        server.close(() => done());
        server.closeAllConnections();
      }),
  };
}
