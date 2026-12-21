// A sink that never waits, for a server with many callers: over HTTP,
// anyone can cause a log line, so a full pipe that nobody reads must
// not stop the event loop, as the synchronous sink (stderr.ts) does for
// up to a second a line.
//
// A line is written at once when there is room, so in ordinary use this
// is as prompt as the synchronous sink. When the pipe is full, lines
// wait in memory, in order, up to `maxBytes`; past that, new ones are
// dropped and counted, and a line says how many once there is room.
// `flush` is for the last lines before an exit: it does wait, once, up
// to a limit.
//
// It relies on the fd being non-blocking, where a full pipe answers
// EAGAIN: `nonBlockingStderr` sees to that for a pipe or a socket. Not
// for a terminal, which Node makes blocking (`tty.WriteStream`): one
// nobody reads still stops the server (decision 0012).

import { writeSync } from "node:fs";
import type { LineSink } from "./index.js";
import { type WriteSome, writeSyncTo } from "./stderr.js";

export interface DeferredSinkOptions {
  readonly fd: number;
  /** How much text may wait for room. */
  readonly maxBytes?: number;
  /** How long to leave a full pipe before trying again. */
  readonly retryMs?: number;
  /** The line that says how many were dropped. */
  readonly droppedLine: (count: number) => string;
  readonly write?: WriteSome;
}

export interface DeferredSink extends LineSink {
  write(text: string): void;
  /** Writes what is waiting, taking at most `maxWaitMs`. */
  flush(maxWaitMs?: number): void;
}

const DEFAULT_MAX_BYTES = 256 * 1024;
const DEFAULT_RETRY_MS = 50;

export function createDeferredSink(options: DeferredSinkOptions): DeferredSink {
  const { fd } = options;
  const write: WriteSome = options.write ?? ((to, data) => writeSync(to, data));
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  let waiting: Buffer[] = [];
  let waitingBytes = 0;
  let dropped = 0;
  let timer: NodeJS.Timeout | undefined;

  const add = (text: string) => {
    const line = Buffer.from(text, "utf8");
    waiting.push(line);
    waitingBytes += line.length;
  };
  /** Once everything that waited is out, says what was lost meanwhile. */
  const owed = () => {
    if (dropped === 0) return false;
    add(options.droppedLine(dropped));
    dropped = 0;
    return true;
  };

  /** Writes what there is room for. */
  const drain = () => {
    try {
      do {
        for (let line = waiting[0]; line !== undefined; line = waiting[0]) {
          const wrote = write(fd, line);
          waitingBytes -= wrote;
          if (wrote < line.length) waiting[0] = line.subarray(wrote);
          else waiting.shift();
        }
      } while (owed());
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EAGAIN") {
        // Closed or broken: nobody will ever read it.
        waiting = [];
        waitingBytes = 0;
        return;
      }
      timer ??= setTimeout(() => {
        timer = undefined;
        drain();
      }, options.retryMs ?? DEFAULT_RETRY_MS).unref();
    }
  };

  return {
    write(text) {
      if (waitingBytes + Buffer.byteLength(text) > maxBytes) {
        dropped += 1;
        return;
      }
      add(text);
      // With a retry due the pipe was just full: don't ask at every line.
      if (timer === undefined) drain();
    },
    flush(maxWaitMs = 1000) {
      clearTimeout(timer);
      timer = undefined;
      owed();
      const rest = Buffer.concat(waiting);
      waiting = [];
      waitingBytes = 0;
      if (rest.length > 0) writeSyncTo(fd, rest, maxWaitMs, write);
    },
  };
}
