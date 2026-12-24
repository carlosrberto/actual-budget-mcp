// What to type in an AI client: taken as text, grouped by client when the
// file names them, with a value in the list or in a file of its own; and
// refused by its place in the list, as one of them may be a secret.

import { describe, expect, it } from "vitest";
import { DetailsError, detailsFrom, valuesRead } from "./details.js";

const SECRET = "s3cret-value";

/** The files a list may name, and the paths that were read. */
function filesOf(files: Record<string, string>) {
  const read: string[] = [];
  const readText = (path: string) => {
    read.push(path);
    const text = files[path];
    if (text === undefined) throw new Error(`ENOENT: ${path}`);
    return text;
  };
  return { read, readText };
}

const NO_FILES = filesOf({}).readText;

const detailsOf = (given: unknown, readText = NO_FILES) =>
  valuesRead(
    detailsFrom(
      typeof given === "string" ? given : JSON.stringify(given),
      "/etc/mcp",
    ),
    readText,
  );

const plain = { secret: false, note: false };

describe("the connection details", () => {
  it("are the file's, in its order, a secret marked", () => {
    expect(
      detailsOf([
        { label: "Client ID", value: "an-id" },
        { label: "Client secret", value: "<b>x</b>", secret: true },
      ]),
    ).toEqual([
      {
        client: null,
        details: [
          { label: "Client ID", value: "an-id", ...plain },
          { label: "Client secret", value: "<b>x</b>", ...plain, secret: true },
        ],
      },
    ]);
    expect(detailsOf([])).toEqual([]);
  });

  it("are grouped by client, in the file's order", () => {
    expect(
      detailsOf([
        { client: "Claude", label: "Client ID", value: "id-1" },
        { client: "Claude", label: "Then", value: "Sign in", note: true },
        { client: "ChatGPT", label: "Client ID", value: "id-2" },
      ]),
    ).toEqual([
      {
        client: "Claude",
        details: [
          { label: "Client ID", value: "id-1", ...plain },
          { label: "Then", value: "Sign in", ...plain, note: true },
        ],
      },
      {
        client: "ChatGPT",
        details: [{ label: "Client ID", value: "id-2", ...plain }],
      },
    ]);
  });

  it("take a value from its file once, without its last line break", () => {
    const { read, readText } = filesOf({
      "/etc/mcp/secrets/client": `${SECRET}\r\n`,
      "/run/other": "two\nlines\n\n",
    });
    expect(
      detailsOf(
        [
          { label: "Secret", valueFile: "secrets/client", secret: true },
          { label: "Other", valueFile: "/run/other" },
        ],
        readText,
      ),
    ).toEqual([
      {
        client: null,
        details: [
          { label: "Secret", value: SECRET, ...plain, secret: true },
          { label: "Other", value: "two\nlines\n", ...plain },
        ],
      },
    ]);
    expect(read).toEqual(["/etc/mcp/secrets/client", "/run/other"]);
  });

  it.each([
    ["not JSON", `[${SECRET}]`, /not valid JSON/],
    ["not a list", { label: "a", value: SECRET }, /must be a JSON list/],
    ["an entry that is text", [SECRET], /entry 1 is not an object/],
    ["another field", [{ label: "a", value: "b", [SECRET]: 1 }], /entry 1 has/],
    [
      "no value",
      [{ label: "a", value: "b" }, { label: SECRET }],
      /entry 2 must have either a "value" or a "valueFile"/,
    ],
    [
      "a value and a file",
      [{ label: "a", value: SECRET, valueFile: "/run/a" }],
      /entry 1 must have either/,
    ],
    ["a file that is no path", [{ label: "a", valueFile: 1 }], /entry 1 must/],
    ["an empty label", [{ label: " ", value: SECRET }], /entry 1 must/],
    ["a number", [{ label: SECRET, value: 1 }], /entry 1 must/],
    [
      "too long a value",
      [{ label: "a", value: SECRET.repeat(200) }],
      /entry 1 must/,
    ],
    [
      "secret as text",
      [{ label: "a", value: SECRET, secret: "false" }],
      /true or false/,
    ],
    ["note as text", [{ label: "a", value: SECRET, note: 1 }], /true or false/],
    [
      "a note that is a secret",
      [{ label: "a", value: SECRET, note: true, secret: true }],
      /entry 1 can't be both/,
    ],
    [
      "a client that isn't text",
      [{ client: 1, label: "a", value: SECRET }],
      /entry 1 must have "client"/,
    ],
    [
      "an entry without a client among others",
      [
        { client: "A", label: "a", value: "b" },
        { label: "a", value: SECRET },
      ],
      /entry 2 has no "client", and entry 1 has one/,
    ],
    [
      "an entry with a client among others",
      [
        { label: "a", value: "b" },
        { client: SECRET, label: "a", value: SECRET },
      ],
      /entry 2 has a "client", and entry 1 doesn't/,
    ],
    [
      "a client again after another",
      [
        { client: SECRET, label: "a", value: "b" },
        { client: "B", label: "a", value: "b" },
        { client: SECRET, label: "a", value: "b" },
      ],
      /entry 3 names a client that came before/,
    ],
  ])("refuse %s, quoting nothing", (_, given, why) => {
    expect(() => detailsOf(given)).toThrow(DetailsError);
    expect(() => detailsOf(given)).toThrow(why);
    expect(() => detailsOf(given)).not.toThrow(SECRET);
  });

  it.each([
    ["missing", "/run/none", /entry 2 has a "valueFile" that could not/],
    ["empty", "/run/empty", /entry 2 has a "valueFile" that must hold/],
    ["only a line break", "/run/break", /entry 2 has a "valueFile" that must/],
    ["too long", "/run/long", /entry 2 has a "valueFile" that must hold/],
  ])("refuse a value's file that is %s, quoting nothing", (_, path, why) => {
    const { readText } = filesOf({
      "/run/empty": "",
      "/run/break": "\n",
      "/run/long": SECRET.repeat(200),
    });
    const given = [
      { label: "a", value: "b" },
      { label: "a", valueFile: path, secret: true },
    ];
    expect(() => detailsOf(given, readText)).toThrow(DetailsError);
    expect(() => detailsOf(given, readText)).toThrow(why);
    expect(() => detailsOf(given, readText)).not.toThrow(SECRET);
    expect(() => detailsOf(given, readText)).not.toThrow(path);
  });
});
