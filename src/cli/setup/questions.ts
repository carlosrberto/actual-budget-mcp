// What `setup` needs of a terminal: questions, and lines to read. The
// steps know only this, so a test answers them without a terminal, and the
// library that draws them is one module's business (terminal.ts).

/** The user pressed Ctrl+C, or said no to going on. */
export class Stopped extends Error {
  override readonly name = "Stopped";
}

export interface Choice<T extends string> {
  readonly value: T;
  readonly label: string;
  readonly hint?: string;
}

/** What is wrong with an answer, for the user to correct; undefined if nothing. */
export type ProblemOf = (answer: string) => string | undefined;

export interface TextQuestion {
  readonly message: string;
  readonly placeholder?: string | undefined;
  /** Already there, to be edited. */
  readonly initial?: string | undefined;
  readonly problem: ProblemOf;
}

/** Each question rejects with `Stopped` on Ctrl+C. */
export interface Questions {
  title(text: string): void;
  text(question: TextQuestion): Promise<string>;
  /** Never shows the answer. */
  secret(question: {
    readonly message: string;
    readonly problem: ProblemOf;
  }): Promise<string>;
  choose<T extends string>(
    message: string,
    choices: readonly Choice<T>[],
  ): Promise<T>;
  yes(message: string, initial: boolean): Promise<boolean>;
  /**
   * Shows that something is under way, then what `done` says of its result.
   * Rejects as `work` does, having said nothing. Ctrl+C ends the program
   * there, so `work` must change nothing.
   */
  working<T>(
    message: string,
    work: () => Promise<T>,
    done: (result: T) => string,
  ): Promise<T>;
  done(text: string): void;
  note(text: string): void;
  problem(text: string): void;
  /** Alone, with nothing drawn beside it, so it can be copied. */
  toCopy(text: string): void;
  end(text: string): void;
}
