import { describe, expect, it } from "vitest";
import { limitedText, TooLargeError } from "./limited-text.js";

/** Past this the body fails, so a reader with no limit fails and doesn't hang. */
const CEILING = 1024 * 1024;

/** A body that never ends by itself, and what was taken of it. */
function endless(chunkBytes: number) {
  const seen = { sent: 0, cancelled: false };
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (seen.sent > CEILING) {
        controller.error(new Error("read without a limit"));
        return;
      }
      seen.sent += chunkBytes;
      controller.enqueue(new Uint8Array(chunkBytes));
    },
    cancel() {
      seen.cancelled = true;
    },
  });
  return { seen, response: new Response(body) };
}

describe("limitedText", () => {
  it("reads what fits, to the last byte, and characters split in two", async () => {
    const bytes = Buffer.from("né");
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
        controller.close();
      },
    });
    expect(await limitedText(new Response(body), bytes.length)).toBe("né");
    expect(await limitedText(new Response(null), 0)).toBe("");
  });

  it("refuses one byte more", async () => {
    await expect(limitedText(new Response("abcd"), 3)).rejects.toThrow(
      TooLargeError,
    );
  });

  it("stops a body that doesn't end, soon after the limit", async () => {
    const { seen, response } = endless(1000);
    await expect(limitedText(response, 10_000)).rejects.toThrow(TooLargeError);
    expect(seen.cancelled).toBe(true);
    expect(seen.sent).toBeLessThan(15_000);
  });
});
