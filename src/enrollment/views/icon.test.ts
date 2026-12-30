import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { ICON } from "./icon.js";

/** What is drawn, whatever it is wrapped in. */
const shapesOf = (svg: string) => svg.match(/<(?:path|g)\b[^>]*>/g);

it("is the website's logo", () => {
  const website = readFileSync(
    new URL("../../../website/static/favicon.svg", import.meta.url),
    "utf8",
  );
  expect(shapesOf(ICON)).toHaveLength(5);
  expect(shapesOf(ICON)).toEqual(shapesOf(website));
});
