// A budget used as Actual's app would, from the test's own process: to
// change it meanwhile, or to read what the tools don't show.

import { rm } from "node:fs/promises";
import * as api from "@actual-app/api";
import type { SeededPerson } from "../global-setup.js";
import { context, tempRoot } from "./helpers.js";

type Library = Awaited<ReturnType<typeof api.init>>;

/** Runs `use` on a fresh download of the budget, then syncs what it changed. */
export async function inActual<T>(
  person: SeededPerson,
  use: (library: Library) => Promise<T>,
): Promise<T> {
  const dataDir = await tempRoot();
  try {
    const library = await api.init({
      serverURL: context().serverUrl,
      sessionToken: person.apiKey,
      dataDir,
      verbose: false,
    });
    await api.downloadBudget(person.syncId);
    const answer = await use(library);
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
