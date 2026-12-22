# 0004. Opening a budget never writes to it

Date: 2026-12-21
Status: accepted

## Context

"Read-only by default" is an invariant. The phase 1 review (#2) found
that opening a budget through Actual's own library writes to it:

- After every successful sync, `@actual-app/api` 26.12.0 runs its
  schedule service unless the budget's `lastScheduleRun` pref is
  today (`advanceSchedulesAfterSync`, on the `sync` event,
  `dist/index.js`). It posts a transaction for each due schedule that
  posts automatically. The pref is local to a copy of the budget, and
  each open uses a fresh copy, so the service would run on every open.
- `shutdown()` syncs before it closes, which uploads what was posted;
  so would the library's own background sync, a second after a change.
- The reviewer reproduced it against the pinned server: one open and
  close took a budget's stored sync messages from 12 to 19, and reads
  right after open changed as the service ran in the background.
- Outside `NODE_ENV=test`, loading a budget may also re-upload the
  whole file when its last upload is a few days old (`possiblyUpload`).

Actual's own app does all of this too, so a person's budget gets these
writes from any client they open. But this server opens budgets for
people who asked it a question, not to manage their budget, and posts
on their behalf would be writes nobody chose.

## Decision

The adapter prevents the writes, using only the library's own
handlers and events, without patching it (`src/actual/local.ts`):

1. **No schedule run.** A full sync emits `sync` with `type: "start"`
   before its request. During an open, the adapter answers that event
   by setting the copy's `lastScheduleRun` to today through the
   `save-prefs` handler, which assigns the pref synchronously, so the
   service's check after the download's sync skips it.
2. **No sync after the download.** Once the budget is open the adapter
   clears the user token (`subscribe-set-token` with an empty token), so
   any later sync, whatever starts it, is refused by the server; reads
   use the local copy only. Close uses the `close-budget` handler, not
   `shutdown()`, which syncs first.
3. **No upload.** Only API keys are accepted
   ([0005](0005-per-person-api-keys-only.md)), and the server accepts a
   key on five routes only: listing, file info, download, sync and
   reading the encryption key (sync-server 26.12.0, `src/app-sync.ts`).
   Its upload route refuses a key.

The download's single sync still sends any change the library makes
while loading the copy; the tests show there are none.

The end-to-end suite pins it: user A's seeded budget has a schedule due
today that posts automatically; `test/e2e/no-write.test.ts` opens,
reads (before and after the library's background delay), closes, and
checks that the server's stored messages and file are unchanged and
that the schedule was not posted. With guards 1 and 2 removed, that
test fails, as the review found.

## Alternatives

- **Accept the writes, as Actual's app does.** Simplest, and posting a
  due schedule is what the person configured. But it is a write made
  by a read-only server, on every open, and it changes the numbers
  between two reads of one question.
- **Patch Actual's library** (a pnpm patch removing the service or the
  sync): exact, but every Actual upgrade re-applies and re-checks a
  patch to someone else's code.
- **Block the network after the download** by wrapping `fetch`: covers
  more cases, but replaces a global for the whole process.

## Consequences

- Reads see the budget as the server has it, without postings a client
  would add. A tool answering "what's due" must count due, unposted
  schedules itself (seed case 16).
- The guards rely on how 26.12.0 behaves: the `start` event before the
  request, the pref check, the server refusing an empty token. Each
  Actual upgrade runs `no-write.test.ts` before it lands.
- If the day changes between the `start` event and the sync's answer,
  the service would run and post locally; the cleared token still keeps
  that off the server. Reads would see it, once, at midnight.
- The library's background sync, if a future version starts one, is
  refused by the server with no token: the read goes on from the copy.
