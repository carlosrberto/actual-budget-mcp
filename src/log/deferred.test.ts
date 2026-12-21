import { describe, expect, it, vi } from "vitest";
import { createDeferredSink } from "./deferred.js";

/** A pipe with room for `room` bytes, until it is read. */
function pipe(room: number) {
  let left = room;
  let received = "";
  let tries = 0;
  return {
    received: () => received,
    tries: () => tries,
    read: (bytes: number) => {
      left += bytes;
    },
    write: (_fd: number, data: Buffer) => {
      tries += 1;
      if (left === 0) throw Object.assign(new Error(), { code: "EAGAIN" });
      const part = data.subarray(0, left);
      left -= part.length;
      received += part.toString();
      return part.length;
    },
  };
}

const setup = (room: number, maxBytes = 1000) => {
  const to = pipe(room);
  const sink = createDeferredSink({
    fd: 2,
    maxBytes,
    retryMs: 50,
    droppedLine: (count) => `dropped ${count}\n`,
    write: to.write,
  });
  return { to, sink };
};

describe("the deferred sink", () => {
  it("writes at once while there is room", () => {
    const { to, sink } = setup(100);
    sink.write("one\n");
    sink.write("two\n");
    expect(to.received()).toBe("one\ntwo\n");
  });

  it("keeps lines whole and in order across a full pipe, asking it once a retry", () => {
    vi.useFakeTimers();
    try {
      const { to, sink } = setup(6);
      sink.write("one\n");
      sink.write("two\n");
      expect(to.received()).toBe("one\ntw");
      const tries = to.tries();
      for (let i = 0; i < 50; i += 1) sink.write(`${i}\n`);
      expect(to.tries()).toBe(tries);
      to.read(1000);
      vi.advanceTimersByTime(50);
      expect(to.received()).toBe(
        `one\ntwo\n${Array.from({ length: 50 }, (_, i) => `${i}\n`).join("")}`,
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("drops what doesn't fit, and says how many once there is room", () => {
    vi.useFakeTimers();
    try {
      const { to, sink } = setup(0, 8);
      for (const line of ["one\n", "two\n", "3\n", "4\n"]) sink.write(line);
      to.read(1000);
      vi.advanceTimersByTime(50);
      expect(to.received()).toBe("one\ntwo\ndropped 2\n");
      sink.write("five\n");
      expect(to.received()).toBe("one\ntwo\ndropped 2\nfive\n");
    } finally {
      vi.useRealTimers();
    }
  });

  it("flushes the rest before an exit, the count included", () => {
    const { to, sink } = setup(0, 4);
    sink.write("one\n");
    sink.write("two\n");
    to.read(1000);
    sink.flush();
    expect(to.received()).toBe("one\ndropped 1\n");
  });

  it("gives up a flush nobody reads, in its time", () => {
    const { sink } = setup(0);
    sink.write("one\n");
    const began = Date.now();
    sink.flush(20);
    expect(Date.now() - began).toBeLessThan(1000);
  });

  it("drops everything on a broken pipe, never throwing", () => {
    const sink = createDeferredSink({
      fd: 2,
      droppedLine: () => "",
      write: () => {
        throw Object.assign(new Error(), { code: "EPIPE" });
      },
    });
    expect(() => {
      sink.write("one\n");
      sink.flush();
    }).not.toThrow();
  });
});
