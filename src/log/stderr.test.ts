import { describe, expect, it } from "vitest";
import { type WriteSome, writeSyncTo } from "./stderr.js";

function eagain(): never {
  const error = new Error("busy") as NodeJS.ErrnoException;
  error.code = "EAGAIN";
  throw error;
}

describe("writeSyncTo", () => {
  it("writes everything, across partial writes", () => {
    const written: string[] = [];
    const write: WriteSome = (_fd, data) => {
      const part = data.subarray(0, 4);
      written.push(part.toString());
      return part.length;
    };
    const ok = writeSyncTo(2, "hello world\n", 100, write);
    expect(ok).toBe(true);
    expect(written.join("")).toBe("hello world\n");
  });

  it("retries a full pipe, then writes", () => {
    let tries = 0;
    const write: WriteSome = (_fd, data) => {
      tries += 1;
      if (tries < 3) eagain();
      return data.length;
    };
    const ok = writeSyncTo(2, "line\n", 1000, write);
    expect(ok).toBe(true);
    expect(tries).toBe(3);
  });

  it("gives up on a pipe that stays full, without hanging", () => {
    const began = Date.now();
    expect(writeSyncTo(2, "line\n", 20, eagain)).toBe(false);
    expect(Date.now() - began).toBeLessThan(1000);
  });

  it("gives up at once on any other error", () => {
    const ok = writeSyncTo(2, "line\n", 1000, () => {
      throw new Error("EBADF");
    });
    expect(ok).toBe(false);
  });
});
