import { describe, expect, it } from "vitest";
import { rateLimitOf } from "./rate-limit.js";

function answering(status: number, headers: Record<string, string> = {}) {
  const asked: string[] = [];
  const fetchImpl = (async (url: string | URL | Request) => {
    asked.push(String(url));
    return new Response("{}", { status, headers });
  }) as typeof fetch;
  return { fetchImpl, asked };
}

describe("rateLimitOf", () => {
  it("finds a 429 and its Retry-After, asking /health only", async () => {
    const { fetchImpl, asked } = answering(429, { "Retry-After": "32" });
    expect(await rateLimitOf("https://a.example.test/x", fetchImpl)).toEqual({
      retryAfterSeconds: 32,
    });
    expect(asked).toEqual(["https://a.example.test/x/health"]);
  });

  it("finds a 429 without a usable Retry-After", async () => {
    const { fetchImpl } = answering(429, {
      "Retry-After": "Wed, 21 Oct 2026 07:28:00 GMT",
    });
    expect(await rateLimitOf("https://a.example.test", fetchImpl)).toEqual({});
  });

  it("is null for any other answer, or none", async () => {
    expect(
      await rateLimitOf("https://a.example.test", answering(200).fetchImpl),
    ).toBeNull();
    expect(
      await rateLimitOf("https://a.example.test", answering(503).fetchImpl),
    ).toBeNull();
    const failing = (async () => {
      throw new TypeError("fetch failed");
    }) as typeof fetch;
    expect(await rateLimitOf("https://a.example.test", failing)).toBeNull();
  });
});
