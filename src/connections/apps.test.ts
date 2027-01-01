import { describe, expect, it } from "vitest";
import {
  appNameFrom,
  documentHost,
  isKnownHost,
  isReturnAddress,
  returnHostOf,
} from "./apps.js";

describe("isReturnAddress", () => {
  it.each([
    "https://app.example.com/callback",
    "https://app.example.com/callback?a=b",
    "http://localhost/callback",
    "http://localhost:3000/callback",
    "http://127.0.0.1/callback",
  ])("takes %s", (address) => {
    expect(isReturnAddress(address)).toBe(true);
  });

  it.each([
    "",
    "callback",
    "http://app.example.com/callback",
    "http://[::1]/callback",
    "https://[::1]/callback",
    "http://localhost.example.com/callback",
    "https://localhost/callback",
    "https://app.example.com/callback#part",
    "https://user:word@app.example.com/callback",
    "https://app.example.com/a b",
    "https://app.example.com\\@evil.example.com/",
    "https://app.example.com/\u202e",
    "cursor://anysphere/callback",
    `https://app.example.com/${"a".repeat(2000)}`,
  ])("doesn't take %j", (address) => {
    expect(isReturnAddress(address)).toBe(false);
  });

  it("takes a scheme of an app's own only when it is told to", () => {
    const own = { ownScheme: true };
    expect(isReturnAddress("cursor://anysphere/callback", own)).toBe(true);
    for (const address of [
      "javascript://x/%0aalert(1)",
      "data://text/html",
      "file://host/etc/passwd",
      "vbscript://x/y",
      "blob://x/y",
      "ws://app.example.com/",
      "mailto:someone@example.com",
      "cursor:///callback",
    ]) {
      expect([address, isReturnAddress(address, own)]).toEqual([
        address,
        false,
      ]);
    }
  });
});

describe("what an app is called", () => {
  it("is one short line, with nothing that hides or turns it", () => {
    expect(appNameFrom("  An\n\tapp \u202e\u200bcalled  this ")).toBe(
      "An app called this",
    );
    expect(appNameFrom("é".repeat(100))).toBe("é".repeat(60));
    expect([...appNameFrom("🙂".repeat(100))]).toHaveLength(60);
    expect(appNameFrom("\u0000\u200b")).toBe("");
  });

  it("is by the host of its document, and of where it is sent back", () => {
    expect(documentHost("https://app.example.com/client.json")).toBe(
      "app.example.com",
    );
    expect(documentHost("app-1")).toBeNull();
    expect(returnHostOf("https://app.example.com/callback")).toBe(
      "app.example.com",
    );
    expect(returnHostOf("http://localhost:3000/callback")).toBe("localhost");
    expect(returnHostOf("cursor://anysphere/callback")).toBe("cursor://");
  });

  it("is known only by the very host", () => {
    expect(isKnownHost("claude.ai")).toBe(true);
    expect(isKnownHost("chatgpt.com")).toBe(true);
    expect(isKnownHost("evil.claude.ai")).toBe(false);
    expect(isKnownHost("claude.ai.example.com")).toBe(false);
  });
});
