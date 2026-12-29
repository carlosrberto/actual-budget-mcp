// The questions as Clack draws them, over streams that aren't a terminal's.

import { PassThrough } from "node:stream";
import { setTimeout as sleep } from "node:timers/promises";
import { expect, it } from "vitest";
import { Stopped } from "./questions.js";
import { terminalQuestions } from "./terminal.js";

function terminal() {
  const input = new PassThrough();
  const output = new PassThrough();
  let screen = "";
  output.on("data", (chunk: Buffer) => {
    screen += chunk.toString("utf8");
  });
  return {
    ask: terminalQuestions({ input, output }),
    screen: () => screen,
    async type(...keys: string[]) {
      for (const key of keys) {
        await sleep(20);
        input.write(key);
      }
    },
  };
}
const ENTER = "\r";
const DOWN = "\x1b[B";
const CTRL_C = "\x03";
const any = () => undefined;

it("never shows a secret", async () => {
  const { ask, type, screen } = terminal();
  const answer = ask.secret({ message: "Key", problem: any });
  await type("s3cret-value", ENTER);
  expect(await answer).toBe("s3cret-value");
  expect(screen()).toContain("Key");
  expect(screen()).not.toContain("s3cret");
});

it("asks again for a wrong answer, saying why", async () => {
  const { ask, type, screen } = terminal();
  const answer = ask.text({
    message: "Name",
    problem: (text) => (text === "" ? "Type a name." : undefined),
  });
  await type(ENTER, "Home", ENTER);
  expect(await answer).toBe("Home");
  expect(screen()).toContain("Type a name.");
});

it("starts from what was there", async () => {
  const { ask, type } = terminal();
  const answer = ask.text({ message: "Name", initial: "Home", problem: any });
  await type("s", ENTER);
  expect(await answer).toBe("Homes");
});

it("gives the choice made", async () => {
  const { ask, type } = terminal();
  const answer = ask.choose("Which?", [
    { value: "a", label: "First" },
    { value: "b", label: "Second" },
  ]);
  await type(DOWN, ENTER);
  expect(await answer).toBe("b");
});

it.each(["text", "secret", "choose", "yes"] as const)(
  "stops on Ctrl+C at %s",
  async (kind) => {
    const { ask, type } = terminal();
    const answer = {
      text: () => ask.text({ message: "?", problem: any }),
      secret: () => ask.secret({ message: "?", problem: any }),
      choose: () => ask.choose("?", [{ value: "a", label: "A" }]),
      yes: () => ask.yes("?", true),
    }[kind]();
    const stopped = expect(answer).rejects.toBeInstanceOf(Stopped);
    await type(CTRL_C);
    await stopped;
  },
);

it("says what work came to, and nothing when it fails", async () => {
  const { ask, screen } = terminal();
  const work = async () => 6;
  expect(await ask.working("Counting", work, (n) => `${n} there`)).toBe(6);
  expect(screen()).toContain("6 there");
  const failure = new Error("no");
  await expect(
    ask.working(
      "Counting",
      async () => {
        throw failure;
      },
      () => "never said",
    ),
  ).rejects.toBe(failure);
  expect(screen()).not.toContain("never said");
});

it("puts what is to be copied on lines of its own", () => {
  const { ask, screen } = terminal();
  ask.toCopy('{\n  "a": 1\n}');
  expect(screen()).toBe('\n{\n  "a": 1\n}\n\n');
});
