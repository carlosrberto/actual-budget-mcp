# A database 0.7.0 made

`people-0.7.0.sqlite` was written by the enrollment code of the 0.7.0
release, built from its tag, with `sealing-key` (made for this alone, and
sealing nothing real). Its people, keys and Sync IDs are invented:

- one who reads only, and one with write tools on and an encrypted budget;
- one disabled with their key, and one disabled who took it away;
- one whose key was given for another Actual server.

The tests that open it (`migrations.test.ts`, `people.test.ts`) show that a
database left by that release is updated in place, and that everyone in it
is as they were. A released migration is never changed, so this file never
is either.
