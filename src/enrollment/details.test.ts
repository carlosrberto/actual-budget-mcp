// What to type in an AI client: taken as text, and refused by its place in
// the list, as one of them may be a secret.

import { describe, expect, it } from "vitest";
import { DetailsError, detailsFrom } from "./details.js";

describe("the connection details", () => {
  it("are the file's, in its order, a secret marked", () => {
    const text = JSON.stringify([
      { label: "Client ID", value: "an-id" },
      { label: "Client secret", value: "<b>x</b>", secret: true },
    ]);
    expect(detailsFrom(text)).toEqual([
      { label: "Client ID", value: "an-id", secret: false },
      { label: "Client secret", value: "<b>x</b>", secret: true },
    ]);
    expect(detailsFrom("[]")).toEqual([]);
  });

  const SECRET = "s3cret-value";
  it.each([
    ["not JSON", `[${SECRET}]`, /not valid JSON/],
    ["not a list", { label: "a", value: SECRET }, /must be a JSON list/],
    ["an entry that is text", [SECRET], /entry 1 is not an object/],
    ["another field", [{ label: "a", value: "b", [SECRET]: 1 }], /entry 1 has/],
    [
      "no value",
      [{ label: "a", value: "b" }, { label: SECRET }],
      /entry 2 must/,
    ],
    ["an empty label", [{ label: " ", value: SECRET }], /entry 1 must/],
    ["a number", [{ label: SECRET, value: 1 }], /entry 1 must/],
    [
      "secret as text",
      [{ label: "a", value: SECRET, secret: "false" }],
      /true or false/,
    ],
  ])("refuse %s, quoting nothing", (_, given, why) => {
    const text = typeof given === "string" ? given : JSON.stringify(given);
    expect(() => detailsFrom(text)).toThrow(DetailsError);
    expect(() => detailsFrom(text)).toThrow(why);
    expect(() => detailsFrom(text)).not.toThrow(SECRET);
  });
});
