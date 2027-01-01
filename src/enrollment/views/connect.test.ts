import { describe, expect, it } from "vitest";
import type { Detail } from "../details.js";
import { connect, type ToType } from "./connect.js";

const ADDRESS = "https://mcp.example.com/mcp";
const shown = (details: ToType["details"], added: ToType["added"] = []) =>
  connect(ADDRESS, { details, added });

const detail = (label: string, value: string, more: Partial<Detail> = {}) => ({
  label,
  value,
  secret: false,
  note: false,
  ...more,
});

/** Each client's box: its heading, and what it lists. */
const boxes = (text: string) =>
  [
    ...text.matchAll(
      /<section class="client" aria-labelledby="(client-\d+)">\s*<h2 id="\1">([^<]*)<\/h2>([\s\S]*?)<\/section>/g,
    ),
  ].map(([, id = "", name = "", body = ""]) => ({ id, name, body }));

describe("what to type in an AI app", () => {
  it("is the address, then the list, with no box, when it names no client", () => {
    const { text } = shown([
      {
        client: null,
        details: [
          detail("Client ID", "an-id"),
          detail("Client secret", "a <secret>", { secret: true }),
        ],
      },
    ]);
    expect(
      text,
    ).toBe(`<p>Add this server to your AI app as a remote MCP server, then sign in as you did here.</p>
<dl class="copy">
<dt>Address</dt><dd><code>${ADDRESS}</code></dd>
<dt>Client ID</dt><dd><code>an-id</code></dd>
<dt>Client secret</dt><dd><details><summary>Show</summary><code>a &#60;secret&#62;</code></details></dd>
</dl>`);
  });

  it("is only the address with no list", () => {
    const { text } = shown([]);
    expect(text).toContain(`<dd><code>${ADDRESS}</code></dd>\n</dl>`);
    expect(text).not.toContain("<section");
  });

  it("has a box per client, in order, under the address", () => {
    const { text } = shown([
      { client: "Claude <web>", details: [detail("Client ID", "id-1")] },
      {
        client: "ChatGPT",
        details: [
          detail("Client ID", "id-2"),
          detail("Secret", "s-2", { secret: true }),
        ],
      },
    ]);
    expect(text.indexOf(ADDRESS)).toBeLessThan(text.indexOf("<section"));
    expect(text.match(/<dt>Address<\/dt>/g)).toHaveLength(1);
    expect(boxes(text).map(({ id, name }) => [id, name])).toEqual([
      ["client-1", "Claude &#60;web&#62;"],
      ["client-2", "ChatGPT"],
    ]);
    const [, chatGpt] = boxes(text);
    expect(chatGpt?.body).toContain(
      "<dt>Client ID</dt><dd><code>id-2</code></dd>",
    );
    expect(chatGpt?.body).toContain(
      "<details><summary>Show</summary><code>s-2</code></details>",
    );
    expect(chatGpt?.body).not.toContain("id-1");
  });

  it("drops nothing given both shared and named details", () => {
    const { text } = shown([
      { client: null, details: [detail("Shared", "for-all")] },
      { client: "Claude", details: [detail("Client ID", "id-1")] },
    ]);
    expect(text).toContain(
      "<dt>Shared</dt><dd><code>for-all</code></dd>\n</dl>",
    );
    expect(boxes(text).map(({ name }) => name)).toEqual(["Claude"]);
  });

  it("shows a note as text to read, not to copy", () => {
    const { text } = shown([
      {
        client: "Claude",
        details: [
          detail("Then", "Turn on <actual>, then sign in", { note: true }),
        ],
      },
    ]);
    expect(text).toContain(
      "<dt>Then</dt><dd>Turn on &#60;actual&#62;, then sign in</dd>",
    );
  });
});
