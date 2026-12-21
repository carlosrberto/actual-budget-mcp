// How the configuration's files are read in production: the principals
// file and the tokens file. A person's secret files are only checked to
// be there: their worker reads them (decision 0007).

import { readFileSync, statSync } from "node:fs";
import type { ConfigFiles } from "./config.js";

export const CONFIG_FILES: ConfigFiles = {
  readText: (path) => readFileSync(path, "utf8"),
  isFile: (path) => {
    try {
      return statSync(path).isFile();
    } catch {
      return false;
    }
  },
};
