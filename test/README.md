# test

End-to-end tests against a real Actual server, run by `pnpm test` with
the unit tests (Vitest project `e2e`; Docker needed).

- `global-setup.ts` starts `actualbudget/actual-server` with
  Testcontainers, seeds the budgets in `seed/`, makes one API key per
  person scoped to that person's budget, and provides the test files
  the server URL, ids and credentials. The password and keys are made
  fresh each run and are never printed.
- `harness/` is the server: the pinned image and the few HTTP calls the
  setup makes.
- `seed/` is the seed budgets as data (`budgets.ts`, with their right
  answers written by hand) and the code that writes them through
  Actual's library (`apply.ts`). New cases from "The seed budget" in
  `docs/plans/v1-server.md` are added there by the phase that needs
  them.
- `e2e/` is one file per process: each file runs in its own child
  process, and the adapter lets a process serve one connection only, so
  a test that needs another person or credential is another file.

Seeding writes to the budget, so `test/` imports `@actual-app/api`
directly; the lint rule that forbids it covers `src/` only.
