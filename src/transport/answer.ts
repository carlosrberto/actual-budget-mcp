// Answers a request whose body nobody used.

import type { IncomingMessage, ServerResponse } from "node:http";

/** How much of a refused request's body is read, and for how long, so the answer arrives. */
export const DISCARD_BYTES = 1024 * 1024;
export const DISCARD_MS = 2000;

/**
 * Answers without using the body, and closes the connection: Node would
 * read the body to its end to reuse it. But closing it while the client
 * is still sending resets it, and the client may never see the answer.
 * So the whole answer is sent first, and what is left of the body is
 * read and thrown away, up to a limit, before the end.
 */
export function answerText(
  request: IncomingMessage,
  response: ServerResponse,
  status: number,
  text: string,
  headers: Readonly<Record<string, string | readonly string[]>>,
): void {
  response.writeHead(status, {
    "Content-Length": Buffer.byteLength(text),
    Connection: "close",
    ...headers,
  });
  response.write(text);
  discardBody(request, () => response.end());
}

/** Reads what is left of a body, within the limits, then calls `done` once. */
function discardBody(request: IncomingMessage, done: () => void): void {
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    done();
  };
  const timer = setTimeout(finish, DISCARD_MS);
  if (request.readableEnded || request.destroyed) {
    finish();
    return;
  }
  let discarded = 0;
  request.on("data", (chunk: Buffer) => {
    discarded += chunk.length;
    if (discarded > DISCARD_BYTES) finish();
  });
  // Comes after the body's end as well as after a client gone.
  request.once("close", finish);
  request.once("error", finish);
}
