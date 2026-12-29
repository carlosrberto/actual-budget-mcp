// The questions of `setup`, drawn by Clack (decision 0045): the only module
// that knows it.
//
// Read in @clack/prompts 1.9.0 and @clack/core 1.6.0 (dist/index.mjs):
// - a question resolves with a symbol of its own on Ctrl+C (`isCancel`);
// - a spinner puts the terminal in raw mode, and on Ctrl+C calls
//   `process.exit(0)` itself, writing `cancelMessage`. The exit code is
//   corrected here, as what was asked for wasn't done;
// - `password` draws a mark per character, and leaves them on the screen
//   once answered: how long a password is, for whoever looks.

import type { Readable, Writable } from "node:stream";
import * as clack from "@clack/prompts";
import { type ProblemOf, type Questions, Stopped } from "./questions.js";

export interface Terminal {
  readonly input: Readable;
  readonly output: Writable;
}

function answered<T>(answer: T | typeof clack.CANCEL_SYMBOL): T {
  if (clack.isCancel(answer)) throw new Stopped();
  return answer as T;
}

/** Clack gives undefined for an answer left empty. */
const checked = (problem: ProblemOf) => (value: string | undefined) =>
  problem(value ?? "");

export function terminalQuestions({ input, output }: Terminal): Questions {
  const io = { input, output };
  return {
    title: (text) => clack.intro(text, io),
    async text({ message, placeholder, initial, problem }) {
      const answer = await clack.text({
        ...io,
        message,
        ...(placeholder === undefined ? {} : { placeholder }),
        ...(initial === undefined ? {} : { initialValue: initial }),
        validate: checked(problem),
      });
      return answered(answer) ?? "";
    },
    async secret({ message, problem }) {
      const answer = await clack.password({
        ...io,
        message,
        clearOnError: true,
        validate: checked(problem),
      });
      return answered(answer) ?? "";
    },
    async choose(message, choices) {
      const options = choices.map(({ value, label, hint }) => ({
        value: value as string,
        label,
        ...(hint === undefined ? {} : { hint }),
      }));
      const answer = await clack.select<string>({ ...io, message, options });
      return answered(answer) as (typeof choices)[number]["value"];
    },
    async yes(message, initial) {
      return answered(
        await clack.confirm({ ...io, message, initialValue: initial }),
      );
    },
    async working(message, work, done) {
      const spinner = clack.spinner({
        ...io,
        cancelMessage: "Stopped. Nothing was changed by this step.",
      });
      const failed = () => {
        process.exitCode = 1;
      };
      process.on("exit", failed);
      spinner.start(message);
      try {
        const result = await work();
        spinner.stop(done(result));
        return result;
      } catch (thrown) {
        spinner.clear();
        throw thrown;
      } finally {
        process.off("exit", failed);
      }
    },
    done: (text) => clack.log.success(text, io),
    note: (text) => clack.log.info(text, io),
    problem: (text) => clack.log.error(text, io),
    toCopy: (text) => {
      output.write(`\n${text}\n\n`);
    },
    end: (text) => clack.outro(text, io),
  };
}
