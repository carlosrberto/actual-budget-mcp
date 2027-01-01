import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { ICONS } from "./icon.js";

it("is the website's logo, whole, and as large as it says", () => {
  const website = readFileSync(
    new URL("../../website/static/apple-touch-icon.png", import.meta.url),
  );
  const [icon] = ICONS;
  const [kind, data] = icon?.src.split(",") ?? [];
  expect(kind).toBe("data:image/png;base64");
  const png = Buffer.from(data ?? "", "base64");
  expect(png.equals(website)).toBe(true);
  // A PNG's width and height, in its first chunk.
  expect(icon?.sizes).toEqual([
    `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`,
  ]);
  expect(icon?.mimeType).toBe("image/png");
  // It may go out with every answer.
  expect(icon?.src.length).toBeLessThan(3000);
});
