// Every tool, on user C's envelope budget (see write-nothing.ts).

import { USER_C_TODAY } from "../seed/user-c.js";
import { context } from "./helpers.js";
import { itWritesNothing } from "./write-nothing.js";

itWritesNothing(context().userC, USER_C_TODAY);
