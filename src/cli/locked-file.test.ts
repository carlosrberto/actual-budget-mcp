import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FileLockedError, lockedFile } from "./locked-file.js";

function setup() {
  const dir = mkdtempSync(join(tmpdir(), "locked-file-"));
  const path = join(dir, "tokens.json");
  return { dir, path, file: lockedFile(path) };
}

const modeOf = (path: string) => statSync(path).mode & 0o777;

describe("lockedFile", () => {
  it("makes the file readable by its owner only", () => {
    const { dir, path, file } = setup();
    expect(file.read()).toBeNull();
    file.update((text) => `${text}!`);
    expect(file.read()).toBe("null!");
    expect(modeOf(path)).toBe(0o600);
    expect(readdirSync(dir)).toEqual(["tokens.json"]);
  });

  it("replaces the text and keeps the file's permissions", () => {
    const { path, file } = setup();
    writeFileSync(path, "one");
    chmodSync(path, 0o640);
    file.update((text) => `${text} two`);
    expect(readFileSync(path, "utf8")).toBe("one two");
    expect(modeOf(path)).toBe(0o640);
  });

  it("changes nothing, and gives up the lock, when the change throws", () => {
    const { path, file } = setup();
    writeFileSync(path, "one");
    expect(() =>
      file.update(() => {
        throw new Error("no");
      }),
    ).toThrow("no");
    expect(readFileSync(path, "utf8")).toBe("one");
    expect(existsSync(`${path}.lock`)).toBe(false);
  });

  it("refuses a second change while one is under way, leaving its lock", () => {
    const { path, file } = setup();
    file.update(() => {
      expect(() => file.update(() => "lost")).toThrow(FileLockedError);
      expect(existsSync(`${path}.lock`)).toBe(true);
      return "kept";
    });
    expect(file.read()).toBe("kept");
  });
});
