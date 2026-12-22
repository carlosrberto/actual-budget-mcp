import {
  mkdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { tempDirs } from "../testing/temp-dir.js";
import { isBesideKey } from "./place.js";

const newDir = tempDirs("abm-place-");

it("knows a new file in the key's folder, by its name or its real place", () => {
  const root = newDir();
  for (const name of [
    "keys",
    "keys/below",
    "keys/..b",
    "..b",
    "data",
    "real",
  ]) {
    mkdirSync(join(root, name));
  }
  writeFileSync(join(root, "real", "sealing"), "");
  symlinkSync(join(root, "real", "sealing"), join(root, "keys", "sealing"));
  symlinkSync(join(root, "keys"), join(root, "link"));
  const beside = (path: string) =>
    isBesideKey(join(root, path), join(root, "keys", "sealing"), realpathSync);
  expect(beside("keys/copy")).toBe(true);
  expect(beside("keys/below/copy")).toBe(true);
  expect(beside("keys/..b/copy")).toBe(true);
  expect(beside("..b/copy")).toBe(false);
  expect(beside("link/copy")).toBe(true);
  expect(beside("real/copy")).toBe(true);
  expect(beside("data/copy")).toBe(false);
  expect(beside("copy")).toBe(false);
  // Nothing can be written there anyway.
  expect(beside("missing/copy")).toBe(false);
  // With the key's file away, what is left is its name.
  rmSync(join(root, "real", "sealing"));
  expect(beside("keys/copy")).toBe(true);
  expect(beside("real/copy")).toBe(false);
});
