import { describe, expect, it } from "vitest";
import { excerpt, type Section, search } from "./match.js";

const section = (change: Partial<Section>): Section => ({
  url: "/docs/tools/",
  page: "What you can ask",
  heading: "",
  text: "",
  ...change,
});

describe("search", () => {
  const filters = section({ heading: "Filters", text: "one payee or a list" });
  const statement = section({
    heading: "A bank statement",
    text: "filters aren't used, says the café",
  });

  it("puts a heading before a mention in the text", () => {
    expect(search([statement, filters], "filters")).toEqual([
      filters,
      statement,
    ]);
  });

  it("asks for every word, in any part of the section", () => {
    expect(search([statement, filters], "ask payee")).toEqual([filters]);
    expect(search([statement, filters], "payee rent")).toEqual([]);
  });

  it("ignores case, accents and a part of a word's end", () => {
    expect(search([statement], "CAFE stat")).toEqual([statement]);
  });

  it("finds nothing for nothing", () => {
    expect(search([statement], "  ")).toEqual([]);
  });

  it("gives no more than asked", () => {
    expect(search([statement, filters], "filters", 1)).toHaveLength(1);
  });
});

describe("excerpt", () => {
  const text = "one two three four five six seven eight nine ten";
  const read = (query: string, length?: number) =>
    excerpt(text, query, length)
      .map((piece) => (piece.found ? `[${piece.text}]` : piece.text))
      .join("");

  it("marks what was found, with some words before it", () => {
    expect(read("seven", 30)).toBe("… three four five six [seven] eight …");
  });

  it("starts at the beginning when the text hasn't the word", () => {
    expect(read("zero", 8)).toBe("one two …");
  });

  it("is the whole of a short text", () => {
    expect(read("one")).toBe(text.replace("one", "[one]"));
  });
});
