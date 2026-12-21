// The `health` command: asks the running server whether it answers, and
// exits 0 if so. The container image runs it as its health check, in the
// server's own environment, which says where the server listens.

import { request } from "node:http";
import { ENV, type HttpListen, httpListenFromEnv } from "../config.js";
import { syncStderr } from "../log/stderr.js";
import { HEALTH_PATH } from "../transport/health-path.js";

const TIMEOUT_MS = 3000;

/** The address to ask at: one that listens everywhere is asked on this machine's own. */
export function addressToAsk(address: string): string {
  if (address === "0.0.0.0") return "127.0.0.1";
  if (address === "::") return "::1";
  return address;
}

/** Whether the server listening there answers its health check. */
export function answersHealth(
  { port, address }: HttpListen,
  timeoutMs = TIMEOUT_MS,
): Promise<boolean> {
  return new Promise((resolve) => {
    const asking = request(
      {
        host: addressToAsk(address),
        port,
        path: HEALTH_PATH,
        // Always an allowed name, whatever address is asked.
        headers: { Host: "localhost" },
        signal: AbortSignal.timeout(timeoutMs),
      },
      (answer) => {
        answer.on("error", () => resolve(false));
        answer.resume();
        resolve(answer.statusCode === 200);
      },
    );
    asking.on("error", () => resolve(false));
    asking.end();
  });
}

export async function healthMain(): Promise<number> {
  let listen: HttpListen | null;
  try {
    listen = httpListenFromEnv(process.env);
  } catch {
    // The server refused the same value at start, and said why.
    listen = null;
  }
  if (listen === null) {
    syncStderr.write(
      `${ENV.httpPort} is not set, or it or ${ENV.httpAddress} is wrong: only a server over HTTP can be asked.\n`,
    );
    return 1;
  }
  if (await answersHealth(listen)) return 0;
  syncStderr.write("The server doesn't answer.\n");
  return 1;
}
