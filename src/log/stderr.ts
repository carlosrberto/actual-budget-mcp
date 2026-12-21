// Writes to stderr synchronously, so a line is on its way to the client
// before the next statement runs. The server exits right after its last
// log line (a signal, a crash, a failed start): with Node's own
// `process.stderr`, a pipe on macOS is written asynchronously and an
// immediate exit can cut that line; waiting for it to drain would let
// Actual's library run on after the budget's copy is removed. A
// synchronous write needs neither.
//
// Node puts a pipe's fd in non-blocking mode, so a full pipe answers
// EAGAIN: the write waits a millisecond and retries, up to `maxWaitMs`,
// then gives up on the rest of the text rather than hang the process.
// A line under PIPE_BUF (512 bytes on macOS) is written whole or not at
// all.

import { writeSync } from "node:fs";

const pause = new Int32Array(new SharedArrayBuffer(4));

/** Writes some of `data` to `fd`, returning how many bytes; `fs.writeSync`. */
export type WriteSome = (fd: number, data: Buffer) => number;

/** Writes `text` to `fd` now; false when it could not all be written in time. */
export function writeSyncTo(
  fd: number,
  text: string | Buffer,
  maxWaitMs = 1000,
  write: WriteSome = (to, data) => writeSync(to, data),
): boolean {
  let rest = typeof text === "string" ? Buffer.from(text, "utf8") : text;
  const deadline = Date.now() + maxWaitMs;
  while (rest.length > 0) {
    try {
      rest = rest.subarray(write(fd, rest));
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== "EAGAIN" || Date.now() >= deadline) return false;
      Atomics.wait(pause, 0, 0, 1);
    }
  }
  return true;
}

/**
 * Puts stderr in non-blocking mode when it is a pipe or a socket, and
 * returns its fd. Node does it when `process.stderr` is first read
 * (libuv's `uv_pipe_open`); until then a write to a full pipe could
 * block the process, whatever wrote it.
 */
export function nonBlockingStderr(): number {
  return process.stderr.fd;
}

/** The server's stderr, written synchronously. */
export const syncStderr = {
  write(text: string): boolean {
    return writeSyncTo(2, text);
  },
};
