// One person's BudgetSource, served by their worker process: the
// adapter's interface, so BudgetAccess and the tools don't change
// (decision 0007). The worker is started on first use and again after
// it ended, whatever ended it:
//
// - a crash or any exit fails the requests waiting on it
//   (`worker-failed`);
// - a request not answered within `requestTimeoutMs`, the start
//   included, gets the worker killed with SIGKILL (`timeout`);
// - no reader open for `idleMs` stops it (SIGTERM, then SIGKILL after a
//   grace period).
//
// After every exit, and before any waiting request is failed, `sweep`
// removes the copies dead workers left, so a killed worker's decrypted
// copy is gone by the time anyone hears it failed.
//
// The channel holds the main process open only while a request waits,
// so the process still exits once its client is gone and nothing is
// being read, as in phase 3.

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
  /** How long one request (the start, an open, a read) may take. */
  readonly requestTimeoutMs: number;
  /** How long a worker with no reader open lives on. */
  readonly idleMs: number;
  /** How long a worker asked to stop gets before SIGKILL. */
  readonly stopGraceMs?: number;
  /** Removes the copies of workers no longer running; returns how many. */
  readonly sweep: () => number;
  /** The log, naming this source's principal. */
  readonly log: Log;
}

/** A BudgetSource over a worker, which can also be stopped and waited for. */
export interface WorkerSource extends BudgetSource {
  /** Ends the source: stops the worker, if any, and waits until it is gone. */
  stop(): Promise<void>;
}

type EndReason = "timeout" | "idle" | "stop" | "init-failed" | "lost";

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
  /** Why the main process ended it, when it did. */
  endedFor: EndReason | undefined;
  stopTimer: NodeJS.Timeout | undefined;
}

const DEFAULT_STOP_GRACE_MS = 2000;

function failureOf(running: Running): ActualError {
  return new ActualError(
    running.endedFor === "timeout" ? "timeout" : "worker-failed",
  );
}

export function createWorkerSource(deps: WorkerSourceDeps): WorkerSource {
  const { log } = deps;
  const graceMs = deps.stopGraceMs ?? DEFAULT_STOP_GRACE_MS;
  let worker: Running | undefined;
  /** Every worker not yet gone, the current one and any still ending. */
  const alive = new Set<Running>();
  let readerOpen = false;
  let disposed = false;
  let idleTimer: NodeJS.Timeout | undefined;
  let nextId = 0;

  const hold = (running: Running) =>
    running.handle.hold(
      !running.gone &&
        (!running.isReady ||
          running.pending.size > 0 ||
          running.endedFor === "stop"),
    );

  const end = (running: Running, reason: EndReason) => {
    if (running.gone) return;
    running.endedFor ??= reason;
    if (worker === running) worker = undefined;
    if (reason === "timeout" || reason === "lost") {
      running.handle.kill("SIGKILL");
      return;
    }
    running.handle.kill("SIGTERM");
    running.stopTimer ??= setTimeout(
      () => running.handle.kill("SIGKILL"),
      graceMs,
    );
    // Only `stop` waits for the exit; an idle worker whose main process
    // exits first sees `disconnect` and ends itself.
    if (reason === "stop") running.stopTimer.ref();
    else running.stopTimer.unref();
    hold(running);
  };

  const logExit = (running: Running) => {
    switch (running.endedFor) {
      case "idle":
        log.write({
          level: "info",
          event: "worker",
          message: "Stopped an idle worker.",
        });
        return;
      case "stop":
      case "init-failed":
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
      reject: (e: ActualError) => void;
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
      log.write({
        level: "warn",
        event: "worker",
        code: "worker-output",
        count: lines,
        message:
          "The worker wrote to stderr (Actual's library, likely); its text is not logged.",
      });
    });

    handle.onExit(() => {
      running.gone = true;
      alive.delete(running);
      clearTimeout(startTimer);
      clearTimeout(running.stopTimer);
      if (worker === running) {
        worker = undefined;
        clearTimeout(idleTimer);
      }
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

    worker = running;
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

  const scheduleIdle = () => {
    clearTimeout(idleTimer);
    const running = worker;
    if (disposed || readerOpen || running === undefined) return;
    idleTimer = setTimeout(() => {
      if (!readerOpen && worker === running) end(running, "idle");
    }, deps.idleMs);
    // An idle worker never keeps the main process running.
    idleTimer.unref();
  };

  const readerOver = (running: Running): BudgetReader => {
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
        // A worker that is gone took its reader with it; nothing to close.
        await call(running, "close").catch(() => undefined);
        readerOpen = false;
        scheduleIdle();
      },
    };
  };

  return {
    async open() {
      if (disposed) throw new ActualError("closed");
      if (readerOpen) throw new ActualError("already-open");
      readerOpen = true;
      clearTimeout(idleTimer);
      try {
        const running = worker ?? start();
        await running.ready;
        await call(running, "open");
        if (disposed) throw new ActualError("closed");
        return readerOver(running);
      } catch (thrown) {
        readerOpen = false;
        scheduleIdle();
        throw thrown;
      }
    },
    dispose() {
      disposed = true;
      clearTimeout(idleTimer);
      if (worker !== undefined) end(worker, "stop");
    },
    async stop() {
      disposed = true;
      clearTimeout(idleTimer);
      const ending = [...alive];
      for (const running of ending) end(running, "stop");
      await Promise.all(ending.map((running) => running.exited));
    },
  };
}
