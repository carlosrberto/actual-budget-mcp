// A response's text, up to a size. `response.text()` holds however much
// comes, and this process is everyone's.

export class TooLargeError extends Error {
  override readonly name = "TooLargeError";
}

/** Rejects with a TooLargeError, and stops the download, once there is more than `maxBytes`. */
export async function limitedText(
  response: Response,
  maxBytes: number,
): Promise<string> {
  const reader = response.body?.getReader();
  if (reader === undefined) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(chunks).toString("utf8");
    // Counted as it comes, after any decompression: a declared length may
    // be missing or wrong.
    size += value.byteLength;
    if (size > maxBytes) {
      // Not waited for: the other end may never answer.
      reader.cancel().catch(() => undefined);
      throw new TooLargeError();
    }
    chunks.push(value);
  }
}
