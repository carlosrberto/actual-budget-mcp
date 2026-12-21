// One person's BudgetSource, served by worker processes: the adapter's
// interface, so BudgetAccess and the tools don't change (decision
// 0007).
//
// - One read at a time per person, whoever asks: `open` waits for the
//   reader before it to close, for at most `requestTimeoutMs`
//   (`timeout`). Every access over this source shares the wait, so two
//   concurrent requests for one person queue here, not in the caller.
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
// The channel holds the main process open only while a worker starts,
// answers or ends, so the process still exits once its client is gone
// and nothing is being read, as in phase 3.

import { ActualError } from "../actual/errors.js";
import type {
  Account,
  AccountTotals,
  BudgetFormat,
  BudgetReader,
  BudgetSource,
  Transaction,
  TransactionRange,
} from "../actual/types.js";
import type { Log } from "../log/index.js";
import type { WorkerHandle } from "./fork.js";
import {
  fromWire,
  type Method,
  parseFromWorker,
  type WorkerSpec,
} from "./protocol.js";

export interface WorkerSourceDeps {
  readonly spawn: () => WorkerHandle;
  readonly spec: WorkerSpec;
  /** How long one request (the start, an open, a read, a wait for the reader before) may take. */
  readonly requestTimeoutMs: number;
  /** How long a worker asked to end gets before SIGKILL. */
  readonly stopGraceMs?: number;
  /** Removes the copies of workers no longer running; returns how many. */
  readonly sweep: () => number;
  /** The log, naming this source's principal. */
  readonly log: Log;
}

/** A BudgetSource over workers, which can also be stopped and waited for. */
export interface WorkerSource extends BudgetSource {
  /** Ends the source: stops every worker, and waits until they are gone. */
  stop(): Promise<void>;
}

/** Why the main process ended a worker, when it did. */
type EndReason = "done" | "timeout" | "stop" | "init-failed" | "lost";

interface Pending {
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

function failureOf(running: Running): ActualError {
  return new ActualError(
    running.endedFor === "timeout" ? "timeout" : "worker-failed",
  );
}

/** Resolves after `previous`, or rejects with `timeout` after `ms`. */
function waitTurn(previous: Promise<void>, ms: number): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () =>
        reject(
          new ActualError("timeout", {
            reason: "Another read of this budget did not end in time.",
          }),
        ),
      ms,
    );
  });
  return Promise.race([previous, late]).finally(() => clearTimeout(timer));
}

export function createWorkerSource(deps: WorkerSourceDeps): WorkerSource {
  const { log } = deps;
  const graceMs = deps.stopGraceMs ?? DEFAULT_STOP_GRACE_MS;
  /** Every worker not yet gone. */
  const alive = new Set<Running>();
  /** Settles when the last reader asked for is closed: the queue's tail. */
  let tail: Promise<void> = Promise.resolve();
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

  const start = (): Running => {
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
        default: {
          const waiting = running.pending.get(message.id);
          if (waiting === undefined) return;
          running.pending.delete(message.id);
          clearTimeout(waiting.timer);
          hold(running);
          if (message.type === "result") waiting.resolve(message.value);
          else waiting.reject(fromWire(message.error));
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
    if (!handle.send({ type: "init", spec: deps.spec })) end(running, "lost");
    return running;
  };

  const call = (
    running: Running,
    method: Method,
    range?: TransactionRange,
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
      running.pending.set(id, { resolve, reject, timer });
      hold(running);
      const sent = running.handle.send({
        type: "call",
        id,
        method,
        ...(range === undefined ? {} : { range }),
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
    const read = <T>(method: Method, range?: TransactionRange): Promise<T> => {
      if (closed) return Promise.reject(new ActualError("closed"));
      // Values come from this server's own worker, as the adapter made them.
      return call(running, method, range) as Promise<T>;
    };
    return {
      accounts: () => read<readonly Account[]>("accounts"),
      accountTotals: () => read<AccountTotals>("accountTotals"),
      format: () => read<BudgetFormat>("format"),
      transactions: (range) =>
        read<readonly Transaction[]>("transactions", range),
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

  return {
    async open() {
      if (disposed) throw new ActualError("closed");
      let release: () => void = () => undefined;
      const mine = new Promise<void>((resolve) => {
        release = resolve;
      });
      const previous = tail;
      // The next open waits for this reader's close, or for this open's
      // failure; this one waits for the previous.
      tail = previous.then(() => mine);
      try {
        await waitTurn(previous, deps.requestTimeoutMs);
      } catch (thrown) {
        // The queue keeps its order anyway: `tail` chains each turn
        // after the one before it, released or not.
        release();
        throw thrown;
      }
      let running: Running | undefined;
      try {
        if (disposed) throw new ActualError("closed");
        running = start();
        await running.ready;
        await call(running, "open");
        if (disposed) throw new ActualError("closed");
        return readerOver(running, release);
      } catch (thrown) {
        if (running !== undefined) await finish(running);
        release();
        throw thrown;
      }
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
