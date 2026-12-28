// A proxy in front of the Actual server that can hold one request at a
// known point, so a test can act while a read is certainly under way.
// It passes everything through, unchanged, until `holdNext(path)`: the
// next request for that path is held (not forwarded) until `release()`,
// and `held` resolves when it arrives.
//
// Used by the stop tests: the adapter makes the budget's copy before it
// asks Actual for anything (src/actual/local.ts, `open`), and asks for
// the file at `/sync/download-user-file` (@actual-app/api 26.12.0,
// dist/index.js), so with that request held the copy exists and the
// read can't finish. This keeps the seam in the harness, not in src/.

import {
  createServer,
  type IncomingMessage,
  request,
  type ServerResponse,
} from "node:http";
import { buffer } from "node:stream/consumers";

export const DOWNLOAD_PATH = "/sync/download-user-file";
/** Every sync: those that end an open, then the one a change is sent by. */
export const SYNC_PATH = "/sync/sync";

/** When a change was made, as each message of a sync says it, unencrypted. */
const MADE_AT = /\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z/g;

/**
 * The latest time a sync's body names, "" when there is none. It tells the
 * sync that sends a change from an open's, which its place among them can't: a
 * new copy asks for the last 5 minutes first, and when Actual has older
 * changes it syncs again, sending those it was just given (`_fullSync`,
 * @actual-app/api 26.12.0, dist/index.js).
 */
function latestIn(body: Buffer): string {
  return (body.toString("latin1").match(MADE_AT) ?? []).sort().at(-1) ?? "";
}

export interface HoldProxy {
  /** The proxy's base URL, to give the server as ACTUAL_SERVER_URL. */
  readonly url: string;
  /** Holds the next request for `path`; resolves once it has arrived. */
  holdNext(path: string): { readonly held: Promise<void> };
  /** Holds the next sync that sends a change made from now on. */
  holdNextChange(): { readonly held: Promise<void> };
  /** Every request it has seen, as "METHOD /path", oldest first. */
  readonly requests: readonly string[];
  /** How many syncs sent a change made since `time`, in milliseconds. */
  changesSince(time: number): number;
  /** Forwards the held request, if any. */
  release(): void;
  /**
   * Forwards the held request, and cuts the connection when Actual has
   * answered it: done there, unknown here.
   */
  releaseLosingAnswer(): void;
  /** Cuts the held request's connection: it never reaches Actual. */
  refuse(): void;
  close(): Promise<void>;
}

export interface HoldProxyOptions {
  /** The client address to give for each request, as `X-Forwarded-For`. */
  readonly clientAddress?: () => string;
}

interface Holding {
  readonly path: string;
  /** Only a sync that sends a change made since then, when given. */
  readonly madeSince: string | undefined;
  readonly arrived: () => void;
}

export async function startHoldProxy(
  target: string,
  options: HoldProxyOptions = {},
): Promise<HoldProxy> {
  const targetUrl = new URL(target);
  let holding: Holding | undefined;
  let waiting: ((ending: "answer" | "lose" | "refuse") => void) | undefined;
  const requests: string[] = [];
  /** The latest time each sync named. */
  const syncs: string[] = [];

  const forward = (
    incoming: IncomingMessage,
    outgoing: ServerResponse,
    body: Buffer | undefined,
    loseAnswer = false,
  ) => {
    const upstream = request(
      {
        protocol: targetUrl.protocol,
        hostname: targetUrl.hostname,
        port: targetUrl.port,
        path: incoming.url,
        method: incoming.method,
        headers: {
          ...incoming.headers,
          host: targetUrl.host,
          ...(options.clientAddress === undefined
            ? {}
            : { "x-forwarded-for": options.clientAddress() }),
        },
      },
      (answer) => {
        if (loseAnswer) {
          answer.resume();
          answer.on("end", () => outgoing.destroy());
          return;
        }
        outgoing.writeHead(answer.statusCode ?? 502, answer.headers);
        answer.pipe(outgoing);
      },
    );
    upstream.on("error", (error: NodeJS.ErrnoException) => {
      // To whoever asked, this is a server that can't be reached: said here,
      // so that a test that fails with `network-failure` has its cause.
      if (!outgoing.destroyed) {
        process.stderr.write(
          `hold proxy: ${error.code} from ${incoming.method} ${incoming.url?.split("?")[0]}, on ${upstream.reusedSocket ? "a kept" : "a new"} connection\n`,
        );
      }
      outgoing.destroy();
    });
    if (body === undefined) incoming.pipe(upstream);
    else upstream.end(body);
  };

  const server = createServer(async (incoming, outgoing) => {
    const path = new URL(incoming.url ?? "/", "http://proxy").pathname;
    requests.push(`${incoming.method} ${path}`);
    let body: Buffer | undefined;
    let latest = "";
    if (path === SYNC_PATH) {
      try {
        body = await buffer(incoming);
      } catch {
        // Whoever asked is gone: there is nobody to answer.
        outgoing.destroy();
        return;
      }
      latest = latestIn(body);
      syncs.push(latest);
    }
    if (
      holding !== undefined &&
      path === holding.path &&
      (holding.madeSince === undefined || latest >= holding.madeSince)
    ) {
      const { arrived } = holding;
      holding = undefined;
      waiting = (ending) => {
        if (ending === "refuse") outgoing.destroy();
        else forward(incoming, outgoing, body, ending === "lose");
      };
      arrived();
      return;
    }
    forward(incoming, outgoing, body);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("The hold proxy has no port");
  }

  const end = (ending: "answer" | "lose" | "refuse") => {
    const go = waiting;
    waiting = undefined;
    go?.(ending);
  };

  const hold = (path: string, madeSince?: string) => {
    const held = new Promise<void>((resolve) => {
      holding = { path, madeSince, arrived: resolve };
    });
    return { held };
  };

  return {
    url: `http://127.0.0.1:${address.port}`,
    requests,
    changesSince: (time) => {
      const since = new Date(time).toISOString();
      return syncs.filter((latest) => latest >= since).length;
    },
    holdNext: (path) => hold(path),
    holdNextChange: () => hold(SYNC_PATH, new Date().toISOString()),
    release: () => end("answer"),
    releaseLosingAnswer: () => end("lose"),
    refuse: () => end("refuse"),
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
