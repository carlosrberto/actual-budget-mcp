// Reads a document at an address that a stranger gave (decision 0054). This
// server may be on a network that the stranger can't reach, so:
//
// - the name is looked up first, and every address it has must be a public
//   one: one that isn't refuses them all, and nothing is connected to;
// - the connection goes to those very addresses. The name isn't looked up
//   again, when it could say something else;
// - a redirect isn't followed: it would be an address nobody checked. The
//   draft forbids it too (client ID metadata documents, section 4);
// - the certificate has to be the name's, as always with `https`;
// - there is a limit to the time it all takes, and to the size.
//
// How many are read is the caller's to limit (documents.ts).
//
// `fetch` can't be told which addresses to use without undici's own package,
// so this is `node:https`, whose `lookup` is an option. Read in Node 26.15.1
// (lib/net.js, `lookupAndConnectMultiple`): with `autoSelectFamily`, on by
// default, `lookup` is called with `all: true` and is given every address;
// without, it wants one. Both are answered here. It isn't called for a host
// that is an IP address, which a document's address can't be (document.ts),
// and which is refused here all the same.

import type { LookupAddress } from "node:dns";
import { lookup as systemLookup } from "node:dns/promises";
import { request as httpsRequest, type RequestOptions } from "node:https";
import { isIP, type LookupFunction } from "node:net";
import { AppUnreadableError } from "./apps.js";
import { isPublicAddress } from "./public-address.js";

/** Far above any: the draft advises 5 KB as the most to read (section 6.6). */
const MAX_BYTES = 32 * 1024;
const TIMEOUT_MS = 5000;

export interface CarefulFetchDeps {
  /** Every address of a name. */
  readonly lookup?: (host: string) => Promise<readonly LookupAddress[]>;
  readonly isAllowed?: (address: string) => boolean;
  readonly timeoutMs?: number;
  /** For a test's own server: its port, and the authority it trusts. */
  readonly connection?: Pick<RequestOptions, "port" | "ca">;
}

/** The text at an `https` address, or an AppUnreadableError. */
export type ReadDocument = (address: string) => Promise<string>;

export function createCarefulFetch({
  lookup = (host) => systemLookup(host, { all: true }),
  isAllowed = isPublicAddress,
  timeoutMs = TIMEOUT_MS,
  connection = {},
}: CarefulFetchDeps = {}): ReadDocument {
  return async (address) => {
    const url = new URL(address);
    if (url.protocol !== "https:" || isIP(bare(url.hostname)) !== 0) {
      throw new AppUnreadableError("document-address-refused");
    }
    const signal = AbortSignal.timeout(timeoutMs);
    const addresses = await beforeAbort(lookup(url.hostname), signal).catch(
      () => {
        throw new AppUnreadableError("document-host-unknown");
      },
    );
    if (
      addresses.length === 0 ||
      !addresses.every((one) => isAllowed(one.address))
    ) {
      throw new AppUnreadableError("document-address-private");
    }
    return read(url, addresses, signal, connection);
  };
}

const bare = (host: string) => host.replace(/^\[|\]$/g, "");

/** `dns.lookup` takes no signal: it ends by itself, and isn't waited for. */
function beforeAbort<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), {
      once: true,
    });
    work.then(resolve, reject);
  });
}

/** Answers with the addresses that were checked, whatever it is asked. */
const only =
  (addresses: readonly LookupAddress[]): LookupFunction =>
  (_host, options, answer) => {
    const [first] = addresses;
    if (options.all) answer(null, [...addresses]);
    else if (first === undefined) answer(new Error("no address"), "");
    else answer(null, first.address, first.family);
  };

function read(
  url: URL,
  addresses: readonly LookupAddress[],
  signal: AbortSignal,
  connection: Pick<RequestOptions, "port" | "ca">,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const failed = (code: string) => reject(new AppUnreadableError(code));
    const request = httpsRequest(
      url,
      {
        method: "GET",
        // No connection is kept, or shared with anything else.
        agent: false,
        lookup: only(addresses),
        signal,
        maxHeaderSize: 16 * 1024,
        headers: {
          Accept: "application/json",
          // As it is: nothing that grows when it is unpacked.
          "Accept-Encoding": "identity",
          "User-Agent": "actual-budget-mcp",
        },
        ...connection,
      },
      (response) => {
        if (response.statusCode !== 200) {
          request.destroy();
          failed("document-not-there");
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        response.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_BYTES) {
            request.destroy();
            failed("document-too-large");
          } else chunks.push(chunk);
        });
        response.once("end", () =>
          // Cut short, it still ends; then it isn't `complete`.
          response.complete
            ? resolve(Buffer.concat(chunks).toString("utf8"))
            : failed("document-unreachable"),
        );
        response.once("error", () => failed("document-unreachable"));
        response.once("close", () => failed("document-unreachable"));
      },
    );
    request.once("error", () => failed("document-unreachable"));
    request.end();
  });
}
