import { describe, expect, it } from "vitest";
import { appFromDocument, isDocumentAddress } from "./document.js";

const ID = "https://app.example.com/client.json";
const BACK = "https://app.example.com/callback";
const text = (more: object = {}) =>
  JSON.stringify({
    client_id: ID,
    client_name: "An app",
    redirect_uris: [BACK],
    ...more,
  });

describe("isDocumentAddress", () => {
  it.each([
    ID,
    "https://claude.ai/oauth/mcp-oauth-client-metadata",
    "https://app.example.com/a?b=c",
  ])("takes %s", (id) => {
    expect(isDocumentAddress(id)).toBe(true);
  });

  it.each([
    "app-1",
    "",
    "http://app.example.com/client.json",
    "https://app.example.com",
    "https://app.example.com/",
    "https://app.example.com/a/../client.json",
    "https://app.example.com/a/%2e%2e/client.json",
    "https://app.example.com/client.json#part",
    "https://app.example.com/client.json#",
    "https://user@app.example.com/client.json",
    "https://app.example.com:8443/client.json",
    "https://app.example.com:443/client.json",
    "https://APP.example.com/client.json",
    "https://localhost/client.json",
    "https://app/client.json",
    "https://127.0.0.1/client.json",
    "https://2130706433/client.json",
    "https://[::1]/client.json",
    ` ${ID}`,
    `https://app.example.com/${"a".repeat(500)}`,
  ])("doesn't take %j", (id) => {
    expect(isDocumentAddress(id)).toBe(false);
  });
});

describe("appFromDocument", () => {
  it("keeps the name and the addresses, and nothing else it says", () => {
    const app = appFromDocument(
      ID,
      text({
        client_secret: "x",
        token_endpoint_auth_method: "client_secret_post",
        logo_uri: "https://app.example.com/logo.png",
        jwks_uri: "https://10.0.0.1/keys",
      }),
    );
    expect(app).toEqual({
      id: ID,
      name: "An app",
      returnAddresses: [BACK],
      secretHash: null,
    });
  });

  it.each([
    ["not JSON", "<html>"],
    ["no object", "[]"],
    ["another app's", text({ client_id: "https://evil.example.com/c" })],
    ["no address", text({ redirect_uris: [] })],
    ["addresses that aren't a list", text({ redirect_uris: BACK })],
    ["too many", text({ redirect_uris: Array(21).fill(BACK) })],
    ["only ones that can't be", text({ redirect_uris: ["cursor://x/y"] })],
  ])("is null for one that is %s", (_what, document) => {
    expect(appFromDocument(ID, document)).toBeNull();
  });

  it("leaves out an address no app may be sent back to", () => {
    const given = [
      BACK,
      "http://127.0.0.1/callback",
      "http://app.example.com/callback",
      "javascript:alert(1)//x",
    ];
    expect(
      appFromDocument(ID, text({ redirect_uris: given }))?.returnAddresses,
    ).toEqual([BACK, "http://127.0.0.1/callback"]);
  });

  it("calls an app with no name by its host", () => {
    for (const client_name of [undefined, "", " \u200b\n"]) {
      expect(appFromDocument(ID, text({ client_name }))?.name).toBe(
        "app.example.com",
      );
    }
  });
});
