// The addresses of a name that a stranger gave, by asking DNS for them.
//
// Not `dns.lookup`, which everything else uses: it is a call to the system's
// own getaddrinfo on one of libuv's four threads, and can't be stopped (Node
// 26's docs, dns, "Implementation considerations"). Names whose server never
// answers would hold all four, and every read of a file would wait for them.
// `resolve4` and `resolve6` use no thread and can be cancelled. They ask the
// name servers that the system is set to, and don't read `/etc/hosts`: a name
// that only that file has isn't found, and a public app has no such name.

import type { LookupAddress } from "node:dns";
import { Resolver } from "node:dns/promises";

/** Every address of a name; it gives up when told to. */
export type NameLookup = (
  host: string,
  signal: AbortSignal,
) => Promise<readonly LookupAddress[]>;

/** For one try of two: both fit in the time a document has (5 seconds). */
const TRY_MS = 1000;
const TRIES = 2;

/** `servers` is for a test's own; otherwise they are the system's. */
export function createNameLookup(servers?: readonly string[]): NameLookup {
  return async (host, signal) => {
    signal.throwIfAborted();
    // One for each name, as `cancel` ends all that it was asked.
    const resolver = new Resolver({
      timeout: TRY_MS,
      tries: TRIES,
      maxTimeout: TRY_MS,
    });
    if (servers !== undefined) resolver.setServers(servers);
    const cancel = () => resolver.cancel();
    signal.addEventListener("abort", cancel, { once: true });
    try {
      // Most names have both kinds or only IPv4. Either will do: only the
      // addresses given here are connected to, and each is checked first.
      const [four, six] = await Promise.allSettled([
        resolver.resolve4(host),
        resolver.resolve6(host),
      ]);
      if (four.status === "rejected" && six.status === "rejected") {
        throw four.reason;
      }
      return [
        ...addressesIn(four).map((address) => ({ address, family: 4 })),
        ...addressesIn(six).map((address) => ({ address, family: 6 })),
      ];
    } finally {
      signal.removeEventListener("abort", cancel);
    }
  };
}

const addressesIn = (
  answer: PromiseSettledResult<string[]>,
): readonly string[] => (answer.status === "fulfilled" ? answer.value : []);
