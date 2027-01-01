// The log's line for what someone did to an account here: who, what, and who
// else did it if it wasn't them. Never a name, a link or a code.

import type { Log } from "../log/index.js";

export type AccountNote = (
  code: string,
  who: { readonly principal?: string; readonly by?: string | null },
) => void;

export const accountNote =
  (log: Log): AccountNote =>
  (code, { principal, by }) =>
    log.write({
      level: "info",
      event: "enroll",
      outcome: "ok",
      code,
      ...(principal === undefined ? {} : { principal }),
      ...(by === undefined || by === null ? {} : { by }),
    });
