// Things kept in memory for a while: an app's request that waits for its
// person, and a code that waits for its app. So many at most, as anyone can
// cause one: the oldest goes first. A restart forgets them, as it does the
// page's sessions (decision 0022), and the person starts again from the app.

import { secondsOf } from "./terms.js";

export interface Expiring<T> {
  get(id: string): T | undefined;
  /** Kept from now; one there by that id is replaced. */
  set(id: string, value: T): void;
  delete(id: string): void;
}

export function createExpiring<T>(options: {
  readonly lifeS: number;
  readonly max: number;
  readonly now: () => Date;
}): Expiring<T> {
  const { lifeS, max, now } = options;
  /** A Map keeps the order they were put in, so the first is the oldest. */
  const kept = new Map<string, { readonly value: T; readonly until: number }>();
  const nowS = () => secondsOf(now());
  const dropOver = () => {
    for (const [id, { until }] of kept) {
      if (until > nowS() && kept.size <= max) return;
      kept.delete(id);
    }
  };
  return {
    get(id) {
      const found = kept.get(id);
      return found !== undefined && found.until > nowS()
        ? found.value
        : undefined;
    },
    set(id, value) {
      kept.delete(id);
      kept.set(id, { value, until: nowS() + lifeS });
      dropOver();
    },
    delete(id) {
      kept.delete(id);
    },
  };
}
