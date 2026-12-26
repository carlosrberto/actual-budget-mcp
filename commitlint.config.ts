// What a commit message must be (AGENTS.md). Read by commitlint in the
// commit-msg hook (.husky/) and in .github/workflows/commits.yml.
//
// Read at commitlint 21.3.0: config-conventional's rules, and
// @commitlint/lint, where a message matching one of the default ignores
// (`fixup!`, a revert, a merge) skips every rule. They are off here, so an
// attribution line is refused there too, and `subject-shape` lets git's own
// subjects through itself.

import { attribution, subjectShape } from "./scripts/commit-message.ts";

const OFF = 0;
const WARNING = 1;
const ERROR = 2;

export default {
  // The commit types, and the parser.
  extends: ["@commitlint/config-conventional"],
  defaultIgnores: false,
  plugins: [
    { rules: { "subject-shape": subjectShape, "no-attribution": attribution } },
  ],
  rules: {
    "subject-shape": [ERROR, "always"],
    "no-attribution": [ERROR, "always"],
    // `subject-shape` says it better, and once.
    "type-empty": [OFF],
    "subject-empty": [OFF],
    "header-max-length": [WARNING, "always", 72],
    "subject-case": [WARNING, "never", ["sentence-case", "start-case"]],
    "subject-full-stop": [WARNING, "never", "."],
    // It takes a line of the body that names an issue (#12) for a footer.
    "footer-leading-blank": [OFF],
    // release-please's changelog and a link are longer.
    "body-max-line-length": [OFF],
    "footer-max-line-length": [OFF],
  },
  helpUrl:
    "https://github.com/carlosrberto/actual-budget-mcp/blob/main/AGENTS.md#working-rules",
};
