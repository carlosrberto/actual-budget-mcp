// A budget used as Actual's app would, from the test's own process: to
// change it meanwhile, or to read what the tools don't show.

import { rm } from "node:fs/promises";
import * as api from "@actual-app/api";
import type { SeededPerson } from "../global-setup.js";
import { today } from "../seed/apply.js";
import { context, tempRoot } from "./helpers.js";

type Library = Awaited<ReturnType<typeof api.init>>;

/**
 * Runs `use` on a fresh download of the budget, then syncs what it changed.
 * Actual posts the schedules that are due meanwhile, unless `asleep`.
 */
export async function inActual<T>(
  person: SeededPerson,
  use: (library: Library) => Promise<T>,
  { asleep = false } = {},
): Promise<T> {
  const dataDir = await tempRoot();
  try {
    const library = await api.init({
      serverURL: context().serverUrl,
      sessionToken: person.apiKey,
      dataDir,
      verbose: false,
    });
    // As src/actual/local.ts keeps them. Only while it opens: the library
    // keeps the listener for the next budget too.
    const sleep = () =>
      library.send("save-prefs", { lastScheduleRun: today() });
    let opening = asleep;
    let kept: Promise<unknown> = Promise.resolve();
    library.on("sync", (event: { type?: unknown }) => {
      if (opening && event?.type === "start") kept = sleep();
    });
    await api.downloadBudget(person.syncId);
    opening = false;
    await kept;
    const answer = await use(library);
    if (asleep) await sleep();
    await api.sync();
    await api.shutdown();
    return answer;
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
}

/** The lines of a month's notes, which Actual keeps as one text. */
export async function notesOf(
  person: SeededPerson,
  month: string,
): Promise<string[]> {
  const { data } = await inActual(
    person,
    async () =>
      (await api.aqlQuery(
        api
          .q("notes")
          .filter({ id: `budget-${month}` })
          .select("*"),
      )) as { data: { note: string | null }[] },
  );
  return data.flatMap(({ note }) => (note ? note.split("\n") : []));
}
