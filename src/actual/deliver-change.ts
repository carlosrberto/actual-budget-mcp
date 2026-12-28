// Sends the change made in the copy to Actual's server, and says whether
// the server has it. The only code that lets a change leave (decision
// 0019); an open for reading never reaches it.
//
// Read in @actual-app/api 26.12.0 (loot-core's src/server/sync/, in
// dist/index.js):
// - `api.sync()` sends every message of the copy the server doesn't have
//   and takes the ones the copy doesn't have, then compares the two
//   sides' hash trees of all messages, sending again until they are
//   equal (`_fullSync`); it throws when they never are, or when a
//   request fails. So when it resolves after a sync that ran, the server
//   has the change.
// - But a sync can also resolve having sent nothing: with syncing
//   disabled in the process, when the `sync` event of its success says
//   `syncDisabled` (`_fullSync`), or stopped, with no event at all
//   (`fullSync`). `api.sync()` turns syncing on first (`syncBudget`), so
//   neither is expected; still, only a success seen here, with syncing
//   on, counts.
// - A change plans a sync of its own a second later
//   (`scheduleFullSync`); `_fullSync` cancels it. The session is given to
//   the library for this one sync only, so any other is refused.
// - The schedule service, which posts what is due, runs on the event that
//   ends a sync unless the copy's `lastScheduleRun` pref is today
//   (`advanceSchedulesAfterSync`, src/server/schedules/app.ts). The open set
//   it (local.ts), but `schedule/create` and `schedule/update` clear it when
//   the schedule posts by itself (`allowAutoPostingToRunAgainToday`), and
//   midnight may have passed. So it is set again right before the sync, for
//   every change, whatever its messages do (decision 0040). `save-prefs`
//   writes it in the copy's `metadata.json` alone: the only pref that it
//   makes a sync message of is `budgetName` (`savePrefs`, src/server/prefs.ts).
//   Were it midnight during the sync, what the service posts stays in the
//   copy, as the session is gone by the time it would be sent.

import * as api from "@actual-app/api";
import { dayOf } from "./days.js";
import { ActualError, actualCodeOf } from "./errors.js";

type Library = Awaited<ReturnType<typeof api.init>>;

/**
 * Resolves once Actual's server has the change. Else throws
 * `write-unconfirmed`, or another error only when nothing was sent. `check`
 * throws if the copy may hold more than the change.
 */
export async function deliverChange(
  library: Library,
  sessionToken: string,
  check: () => void,
): Promise<void> {
  await keepSchedulesAsleep(library);
  // After it: from here on the service can't run, so what it says stays true.
  check();
  let sent = false;
  library.on("sync", (event: { type?: unknown; syncDisabled?: unknown }) => {
    if (event?.type === "success" && event.syncDisabled === false) sent = true;
  });
  try {
    await library.send("subscribe-set-token", { token: sessionToken });
  } catch (thrown) {
    // No sync was asked for yet, and with no session none can send. If
    // taking it back fails too, that throws, and is not known to be safe.
    await takeBack(library);
    throw new ActualError("actual-error", { actualCode: actualCodeOf(thrown) });
  }
  try {
    await api.sync();
  } catch (thrown) {
    throw new ActualError("write-unconfirmed", {
      actualCode: actualCodeOf(thrown),
    });
  } finally {
    await takeBack(library);
  }
  if (!sent) throw new ActualError("write-unconfirmed");
}

/** Before the session is given: if it fails, nothing can have been sent. */
async function keepSchedulesAsleep(library: Library): Promise<void> {
  try {
    await library.send("save-prefs", { lastScheduleRun: dayOf(new Date()) });
  } catch (thrown) {
    throw new ActualError("actual-error", { actualCode: actualCodeOf(thrown) });
  }
}

async function takeBack(library: Library): Promise<void> {
  try {
    await library.send("subscribe-set-token", { token: "" });
  } catch (thrown) {
    throw new ActualError("write-unconfirmed", {
      actualCode: actualCodeOf(thrown),
    });
  }
}
