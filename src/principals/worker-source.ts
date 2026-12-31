// One budget's BudgetSource, for one person, served by worker processes: the adapter's
// interface, so BudgetAccess and the tools don't change (decision
// 0007).
//
// - One read at a time per person, whoever asks: `open` waits its turn
//   (`turns.ts`): at the head of the line for at most `requestTimeoutMs`
//   (`timeout`), with at most `maxWaiting` in line (`busy`). Every
//   access over this source shares the line, and so do the sources of
//   the person's other budgets, which are given the same one (decision
//   0036): concurrent requests for one person queue here, not in the
//   caller. A turn is given up only once its worker is gone, so two
//   copies of one budget never coexist.
// - A worker per read (decision 0010): each `open` starts one, and its
//   reader's `close` ends with that worker's exit, which also removes
//   the copy. So nothing a read left under way in Actual's library can
//   reach the next read, or outlive the copy.
// - A request not answered within `requestTimeoutMs`, the worker's start
//   included, gets the worker killed with SIGKILL (`timeout`); any other
//   exit fails what waited on it (`worker-failed`).
// - After every exit, and before any waiting request is failed, `sweep`
//   removes the copies dead workers left, so a killed worker's decrypted
//   copy is gone by the time anyone hears it failed.
//
// - A change is made by a worker started for it alone (`openToEdit`,
//   decision 0019), in the same line as the reads. A person whose writes
//   are off gets none: it is refused before a turn or a worker. One that
//   was cut short may have reached Actual: it fails as
//   `write-unconfirmed`, never as if nothing had happened.
//
// The channel holds the main process open only while a worker starts,
// answers or ends, so the process still exits once its client is gone
// and nothing is being read, as in phase 3.

import {
  type BudgetChanges,
  type ChangeArg,
  type ChangeMethod,
  type ChangeResult,
  changesThrough,
} from "../actual/change-kinds/index.js";
import type { BudgetEditor, EditableSource } from "../actual/editable.js";
import { ActualError } from "../actual/errors.js";
import type { BudgetReader } from "../actual/types.js";
import type { Log } from "../log/index.js";
import type { WorkerHandle } from "./fork.js";
import {
  fromWire,
  type Method,
  parseFromWorker,
  type ReadArg,
  type ReadMethod,
  type WorkerSpec,
} from "./protocol.js";
import { createTurns, type Turns } from "./turns.js";

export interface WorkerSourceDeps {
  readonly spawn: () => WorkerHandle;
  /**
   * What a worker is sent, asked for as each starts and not kept; never
   * says `writes`, which this decides. An ActualError it throws is the
   * open's failure.
   */
  readonly spec: () => Omit<WorkerSpec, "writes">;
  /** No worker starts before this: the person's source before is ending. */
  readonly after?: Promise<void> | undefined;
  /** Whether this person's budget may be changed; no, when left out. */
  readonly writes?: boolean;
  /** How long one request (the start, an open, a read, a wait for the reader before) may take. */
  readonly requestTimeoutMs: number;
  /** The person's line, shared by all their budgets; its own without one. */
  readonly turns?: Turns;
  /** How many reads may wait in its own line; one past it is refused (`busy`). */
  readonly maxWaiting?: number;
  /** How long a worker asked to end gets before SIGKILL. */
  readonly stopGraceMs?: number;
  /** Removes the copies of workers no longer running; returns how many. */
  readonly sweep: () => number;
  /** The log, naming this source's principal. */
  readonly log: Log;
}

/** A BudgetSource over workers, which can also be stopped and waited for. */
export interface WorkerSource extends EditableSource {
  /** Ends the source: stops every worker, and waits until they are gone. */
  stop(): Promise<void>;
}

/** Why the main process ended a worker, when it did. */
type EndReason = "done" | "timeout" | "stop" | "init-failed" | "lost";

interface Pending {
  readonly method: Method;
  readonly resolve: (value: unknown) => void;
  readonly reject: (error: ActualError) => void;
  readonly timer: NodeJS.Timeout;
}

interface Running {
  readonly handle: WorkerHandle;
  readonly ready: Promise<void>;
  readonly exited: Promise<void>;
  readonly pending: Map<number, Pending>;
  isReady: boolean;
  gone: boolean;
  endedFor: EndReason | undefined;
  stopTimer: NodeJS.Timeout | undefined;
  /** Lines the worker wrote on stderr: logged once, as a count, at its exit. */
  outputLines: number;
}

const DEFAULT_STOP_GRACE_MS = 2000;
/**
 * Claude Code 2.1.354 was measured sending more calls at once than one
 * running and 8 waiting: this leaves room for two such clients.
 */
export const DEFAULT_MAX_WAITING = 20;

function failureOf(running: Running): ActualError {
  return new ActualError(
    running.endedFor === "timeout" ? "timeout" : "worker-failed",
  );
}

export function createWorkerSource(deps: WorkerSourceDeps): WorkerSource {
  const { log } = deps;
  const graceMs = deps.stopGraceMs ?? DEFAULT_STOP_GRACE_MS;
  /** Every worker not yet gone. */
  const alive = new Set<Running>();
  const turns =
    deps.turns ??
    createTurns({
      timeoutMs: deps.requestTimeoutMs,
      maxWaiting: deps.maxWaiting ?? DEFAULT_MAX_WAITING,
    });
  let disposed = false;
  let nextId = 0;

  const hold = (running: Running) =>
    running.handle.hold(
      !running.gone &&
        (!running.isReady ||
          running.pending.size > 0 ||
          running.endedFor !== undefined),
    );

  const end = (running: Running, reason: EndReason) => {
    if (running.gone) return;
    const asked = running.endedFor !== undefined;
    running.endedFor ??= reason;
    if (reason === "timeout" || reason === "lost") {
      running.handle.kill("SIGKILL");
      return;
    }
    // Asked once is enough: the grace timer is already running.
    if (asked) return;
    running.handle.kill("SIGTERM");
    running.stopTimer ??= setTimeout(
      () => running.handle.kill("SIGKILL"),
      graceMs,
    );
    hold(running);
  };

  const logExit = (running: Running) => {
    if (running.outputLines > 0) {
      log.write({
        level: "warn",
        event: "worker",
        code: "worker-output",
        count: running.outputLines,
        message:
          "The worker wrote to stderr (Actual's library, likely); its text is not logged.",
      });
    }
    switch (running.endedFor) {
      case "done":
      case "init-failed":
        return;
      case "stop":
        log.write({
          level: "info",
          event: "worker",
          message: "Stopped the worker.",
        });
        return;
      case "timeout":
        log.write({
          level: "warn",
          event: "worker",
          outcome: "failed",
          code: "timeout",
          message: "Stopped a worker that did not answer in time.",
        });
        return;
      default:
        log.write({
          level: "warn",
          event: "worker",
          outcome: "failed",
          code: "worker-failed",
          message: "The worker stopped unexpectedly.",
        });
    }
  };

  const start = (spec: WorkerSpec): Running => {
    const handle = deps.spawn();
    let readyOutcome: {
      resolve: () => void;
      reject: (error: ActualError) => void;
    } = { resolve: () => undefined, reject: () => undefined };
    let markExited: () => void = () => undefined;
    const running: Running = {
      handle,
      ready: new Promise<void>((resolve, reject) => {
        readyOutcome = { resolve, reject };
      }),
      exited: new Promise<void>((resolve) => {
        markExited = resolve;
      }),
      pending: new Map(),
      isReady: false,
      gone: false,
      endedFor: undefined,
      stopTimer: undefined,
      outputLines: 0,
    };
    // Whoever awaits it handles it; this keeps an unawaited one quiet.
    running.ready.catch(() => undefined);
    const startTimer = setTimeout(
      () => end(running, "timeout"),
      deps.requestTimeoutMs,
    );

    handle.onMessage((raw) => {
      const message = parseFromWorker(raw);
      if (message === null || running.gone) return;
      switch (message.type) {
        case "ready":
          clearTimeout(startTimer);
          running.isReady = true;
          hold(running);
          readyOutcome.resolve();
          return;
        case "init-failed":
          clearTimeout(startTimer);
          // Nothing was opened, so there is no copy to wait for.
          end(running, "init-failed");
          readyOutcome.reject(fromWire(message.error));
          return;
        case "budgets":
          // Never asked of a worker with a person.
          return;
        default: {
          const waiting = running.pending.get(message.id);
          if (waiting === undefined) return;
          running.pending.delete(message.id);
          clearTimeout(waiting.timer);
          hold(running);
          if (message.type === "result") waiting.resolve(message.value);
          else waiting.reject(fromWire(message.error, waiting.method));
        }
      }
    });

    handle.onOutput((lines) => {
      running.outputLines += lines;
    });

    handle.onExit(() => {
      running.gone = true;
      alive.delete(running);
      clearTimeout(startTimer);
      clearTimeout(running.stopTimer);
      // First the copies, then the news.
      const swept = deps.sweep();
      logExit(running);
      if (swept > 0) {
        log.write({
          level: "warn",
          event: "sweep",
          count: swept,
          message: "Removed budget copies a stopped worker left behind.",
        });
      }
      const failure = failureOf(running);
      readyOutcome.reject(failure);
      for (const waiting of running.pending.values()) {
        clearTimeout(waiting.timer);
        waiting.reject(failure);
      }
      running.pending.clear();
      markExited();
    });

    alive.add(running);
    hold(running);
    log.write({ level: "info", event: "worker", message: "Started a worker." });
    if (!handle.send({ type: "init", spec })) end(running, "lost");
    return running;
  };

  const call = (
    running: Running,
    method: Method,
    arg?: unknown,
  ): Promise<unknown> => {
    if (running.gone || running.endedFor !== undefined) {
      return Promise.reject(failureOf(running));
    }
    nextId += 1;
    const id = nextId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => end(running, "timeout"),
        deps.requestTimeoutMs,
      );
      running.pending.set(id, { method, resolve, reject, timer });
      hold(running);
      const sent = running.handle.send({
        type: "call",
        id,
        method,
        ...(arg === undefined ? {} : { arg }),
      });
      if (!sent) end(running, "lost");
    });
  };

  /** Ends a worker whose read is over, and waits until it is gone. */
  const finish = async (running: Running) => {
    end(running, "done");
    await running.exited;
  };

  const readerOver = (running: Running, release: () => void): BudgetReader => {
    let closed = false;
    const read = <M extends ReadMethod>(
      method: M,
      arg?: ReadArg<M>,
    ): ReturnType<BudgetReader[M]> => {
      // Values come from this server's own worker, as the adapter made them.
      const answer = closed
        ? Promise.reject(new ActualError("closed"))
        : call(running, method, arg);
      return answer as ReturnType<BudgetReader[M]>;
    };
    return {
      accounts: () => read("accounts"),
      accountTotals: () => read("accountTotals"),
      format: () => read("format"),
      transactions: (range) => read("transactions", range),
      categoryGroups: () => read("categoryGroups"),
      deletedCategories: () => read("deletedCategories"),
      deletedCategoryGroups: () => read("deletedCategoryGroups"),
      payees: () => read("payees"),
      deletedPayees: (wanted) => read("deletedPayees", wanted),
      rules: () => read("rules"),
      budgetMonths: () => read("budgetMonths"),
      budgetMonth: (month) => read("budgetMonth", month),
      schedules: (through) => read("schedules", through),
      automations: (asked) => read("automations", asked),
      rehearseAutomations: (asked) => read("rehearseAutomations", asked),
      accountReconciliation: (id) => read("accountReconciliation", id),
      async close() {
        if (closed) return;
        closed = true;
        try {
          // The worker answers, then removes the copy and exits; a worker
          // that is gone took its reader with it.
          await call(running, "close").catch(() => undefined);
          await finish(running);
        } finally {
          release();
        }
      },
    };
  };

  /** The changes, over a worker started for one. */
  const changesOver = (running: Running): BudgetChanges =>
    changesThrough(
      async <M extends ChangeMethod>(method: M, asked: ChangeArg<M>) => {
        try {
          return (await call(running, method, asked)) as ChangeResult<M>;
        } catch (thrown) {
          // The worker ended before it answered: what it had sent, nobody
          // here knows.
          if (running.gone || running.endedFor !== undefined) {
            throw new ActualError("write-unconfirmed");
          }
          throw thrown;
        }
      },
    );

  /** Waits its turn, and opens the budget in a worker of its own. */
  const openWith = async <T>(
    more: Pick<WorkerSpec, "writes">,
    over: (running: Running, release: () => void) => T,
  ): Promise<T> => {
    if (disposed) throw new ActualError("closed");
    // Given up by the reader's close, or by this open's failure, each
    // once the worker is gone.
    const release = await turns.acquire();
    let running: Running | undefined;
    try {
      await deps.after;
      if (disposed) throw new ActualError("closed");
      running = start({ ...deps.spec(), ...more });
      await running.ready;
      await call(running, "open");
      if (disposed) throw new ActualError("closed");
      return over(running, release);
    } catch (thrown) {
      // A worker whose open failed holds the person's credential:
      // nothing else would end it.
      if (running !== undefined) await finish(running);
      release();
      throw thrown;
    }
  };

  return {
    open: () => openWith({}, readerOver),
    async openToEdit(): Promise<BudgetEditor> {
      if (deps.writes !== true) throw new ActualError("writes-off");
      return openWith({ writes: true }, (running, release) => ({
        ...readerOver(running, release),
        ...changesOver(running),
      }));
    },
    dispose() {
      disposed = true;
      for (const running of alive) end(running, "stop");
    },
    async stop() {
      disposed = true;
      const ending = [...alive];
      for (const running of ending) end(running, "stop");
      await Promise.all(ending.map((running) => running.exited));
    },
  };
}
