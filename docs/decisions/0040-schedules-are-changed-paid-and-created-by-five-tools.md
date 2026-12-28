# 0040. Schedules are changed, paid and created by five tools, with Actual's own schedule service kept asleep

Date: 2026-12-28
Status: accepted; linking an existing transaction, changing a schedule's
amount or dates, creating one, skipping a day, recording a payment, and
leaving out deleting one were decided by the user on 2026-12-28; the choices
under "To confirm", taken in the design and while building, were confirmed by
the user on the same day. Extends
[0004](0004-opening-a-budget-never-writes.md) and
[0019](0019-writes-are-off-and-one-at-a-time.md)

## Context

The tools list schedules, and link a new transaction to the one it pays
([0030](0030-a-new-transaction-is-linked-to-its-schedule.md)). A payment that
is there already stays unlinked, a bill whose amount changed stays wrong, and
an early payment of a schedule that posts by itself is added twice.

Read in Actual 26.12.0 (loot-core's `src/server/schedules/app.ts` and
`src/shared/schedules.ts`, the app's `ScheduleLink.tsx`, bundled in
`@actual-app/api`'s `dist/index.js`), and run against it:

**Creating or changing a schedule that posts by itself clears
`lastScheduleRun`,** the preference that says that the schedule service ran
today (`allowAutoPostingToRunAgainToday`). The service listens for a sync that
succeeds, and runs unless the preference is today. So the sync that sends the
change would wake it: it posts every schedule that is due in our copy, and
moves their dates.

**A link isn't always a payment.** Actual counts a linked transaction as the
payment of the next date when it is dated on that day or later. Two days
before is enough only if the schedule doesn't post by itself and its date is
approximate. A schedule that posts by itself, due today, with a linked payment
dated yesterday, is posted again.

**`schedule/post-transaction` can't be repeated safely:** sent twice, it adds
two transactions and moves the date twice. It gives a random id, answers
nothing, runs every rule in full, and takes the middle of a range as the
amount paid.

**A schedule is a rule** with conditions on payee, account, amount and date.
`schedule/update` replaces only the conditions it is given and keeps the
others. If the amount was changed by hand to something a schedule can't have
("less than"), it *adds* a second one. It takes dates that are all past, and
`schedule/skip-next-date` on a payment made once does nothing, both without a
word.

## Decision

**Five tools, and no new verb:**

| tool | does |
| --- | --- |
| `update_transaction_schedule` | links a transaction that is there to the schedule it paid, or unlinks it |
| `update_schedule` | changes a schedule's amount, its dates, or both |
| `create_schedule_payment` | adds the transaction that pays a schedule's next day |
| `update_schedule_next_date` | skips a schedule's next day |
| `create_schedule` | creates a schedule |

**`deliver-change.ts` sets `lastScheduleRun` to today right before its sync,
on every change.** One place, whichever message cleared it, and it holds past
midnight too. The preference is the copy's own file: Actual syncs none of
them but the budget's name, so nothing of it reaches the budget. If it can't
be set, nothing was sent, and it is a plain failure.

**A copy where the service may have run isn't sent.** Each change plans a sync
of the library's own a second later. It has no session, so it fails, but the
service runs after it too, posting nothing and moving the dates of schedules
that are paid. It could only do so if the process froze between the change and
the delivery, or past midnight. So `changes.ts` notes a sync that ended while
the service was awake, and the delivery then refuses, with nothing sent.

**The payment is a transaction of our own,** made as `create_transaction`
makes one, with an id from the request key, and linked. The next date is moved
in the same sync when a link isn't enough:

| | the next date |
| --- | --- |
| the day it pays is after today | moved on |
| it was paid too early to count for that day | moved on |
| otherwise | left: it is paid by the link, and Actual moves it when it next runs |
| to be moved on, with no later day | the schedule is completed, as the app does |
| to be moved on, and its later days can't be told | refused, before anything is saved |

**Not to be able to tell isn't to have no later day.** A person can add a date
condition to a schedule's rule, or change the one it has. The later day is
worked out from the condition that Actual goes by, the first on the date that
`is` or `isapprox` (`extractScheduleConds`), given back to Actual as it is
stored (`getNextDateAfter`, the same function that moves the date). Only an
answer of none completes the schedule. With no such condition, or one Actual
can't work out, a payment that has to move the date is refused, and a skip
always: done in Actual, the person sees what becomes of it.

**A link never moves the next date:** linking last year's rent must not skip
next month's. The answer says whether it pays the next one (`paysNextDate`),
and the tool's description says what to do if it doesn't.

**What makes a repeat safe:**

| tool | by |
| --- | --- |
| `update_transaction_schedule` | the schedule it is linked to now |
| `update_schedule` | the amount and dates it has now, both always given |
| `update_schedule_next_date` | the day to skip |
| `create_schedule_payment`, `create_schedule` | the request key, from which the id is made |

**Confirmed means read back as asked:** the link on both sides of a transfer,
the amount and the dates, the payment and its date, the new schedule. Actual
keeps a schedule's conditions as one value, so an edit in the app in the same
second replaces ours whole; then the answer is `write-unconfirmed`.

**The day a call names is the one `list_schedules` shows.** Opening never runs
the service, so the stored date can be behind it. A skip is sent until the
stored date is past the day named.

**Refused:**

| | |
| --- | --- |
| linking a part of a split, a starting balance, or anything in a closed account | `invalid-request` |
| changing a completed schedule, or an amount or a date that was set by hand to what a schedule can't have | `invalid-request` |
| turning money out into money in, or the reverse; an amount of 0, or a range across it | `invalid-request` |
| dates with no day from today on, or that Actual can't work out | `invalid-request` |
| paying or skipping another day than the next | `changed-since` |
| paying or skipping a day that is paid, or a completed schedule | `invalid-request` |
| skipping a payment made once, or the last day | `invalid-request` |
| paying one with no account or a closed one, one whose rule splits it, or one with no exact amount without saying it | `invalid-request` |
| paying what may be there: an unlinked transaction of that amount within 7 days, or an early payment that is linked | `possible-duplicate` |
| skipping, or paying with the date to be moved, when its later days can't be told | `invalid-request` |
| creating one with a name that is taken | `invalid-request` |
| creating one like another that isn't completed: payee, account and amount | `possible-duplicate` |

**An early payment that is linked is a likely duplicate.** The link leaves the
schedule expecting the day, so paying it would add the payment twice. It is one
in the week before the day, which Actual doesn't count for the day, whatever
its amount: a bill that changed is a common reason to link by hand. A schedule
that falls on another day of that week too, as a daily or weekly one does, has
that day's payment there as well: the first since then is taken for it, and
only another is early.

A late payment and an early one can look the same, when only one is linked in
that week:

- **with another day in that week,** it goes through: refusing it would refuse
  every normal next payment;
- **with no other day in it,** as for a monthly schedule, it is refused, so one
  paid more than three weeks late makes the next a likely duplicate, and
  `allowDuplicate` is the way on.

**When the days of that week can't be told,** as for a repetition that Actual
can't work out, nothing is looked for: an early payment that is linked can then
be added again.

**Not refused, only shown:** a linked transaction whose payee, account or
amount isn't the schedule's. Actual looks at none of them, and a bill that
changed is a common reason to link by hand.

**A transaction says the schedule it is linked to** in every answer that lists
it, so that a call can name it. A part of a split says its whole's.

**The log's `write` line has the ids** of the transactions, the schedule and a
payee made, and the schedule that a link replaced.

## To confirm

| # | choice | to change it |
| --- | --- | --- |
| 1 | **No `link`, `skip` or `post` verb:** each is a field changed or a thing added. | the tools' modules, `docs/tool-names.md` |
| 2 | **`update_schedule` has the amount and the dates only.** Name, payee, account and posting by itself are changed in Actual. | its input, `ScheduleUpdate` |
| 3 | **`update_schedule` asks for the present amount *and* dates,** also when one alone changes, as `update_transaction` does. | `current` in its input |
| 4 | **A new schedule may post by itself,** off unless asked for. | drop `postsAutomatically` |
| 5 | **An approximate amount, or a range, must be said** when paid. | `amountPaid` in `create-schedule-payment.ts` |
| 6 | **Skipping never completes a schedule.** | `checkNextDay` in `src/actual/schedule-rules.ts` |
| 7 | **A completed schedule isn't changed.** | `checkScheduleUpdate` there |
| 8 | **Names are unique whatever the case.** Actual's own check tells `Rent` from `rent`; the tools find a schedule by its name. | `checkScheduleName` there |
| 9 | **Limits:** an interval up to 1,000, up to 10,000 times, a start up to 50 years ago, a first day up to ten years ahead, a name of 100 characters. | the constants there |
| 10 | **A payment dated later than tomorrow is refused:** it isn't made yet. Tomorrow is taken, as the person's day may be ahead of the server's. | `create-schedule-payment.ts` |
| 11 | **A payment going the other way than its schedule is refused:** money in for a schedule of money out, or the reverse. | `checkPayable` in `src/actual/schedule-rules.ts` |
| 12 | **A schedule's name is one line,** with no spaces around it, and at most 100 characters. | `checkScheduleName` there |
| 13 | **A key used for another `dueDate` answers the first payment,** and isn't refused (below). | `repeated` in `src/actual/change-kinds/pay-schedule.ts` |

## Alternatives

- **`schedule/post-transaction`,** with the date moved by Actual. A repeat
  after a lost answer pays twice.
- **Setting `lastScheduleRun` only after the messages that clear it.** It would
  rest on knowing them all, at each upgrade.
- **Moving the date whenever a transaction is linked.** It skips a coming
  payment when an old one is linked.
- **Completing a payment made once by skipping it.** It ends the schedule,
  which nobody asked for by that name.

## Consequences

- **A skip has no undo here.** Changing the dates, even to another start, works
  the next one out again.
- **Changing the dates forgets a skip;** changing the amount alone doesn't.
- **A payment made after several missed days** counts for all of them, as in
  the app: Actual moves the date past the day of the last linked payment.
- **A request key repeated with another `dueDate`** gets the first payment
  back, and nothing is added: the budget doesn't keep which day a payment was
  for. Refusing a key whose call names the present, unpaid next day would tell
  most of these apart, and also refuse a true repeat: when a day is paid early
  and the schedule's dates are changed after, or in the same second on another
  device, that day is next and unpaid again. The client would then ask with a
  new key, and pay twice.
- **A schedule that posts by itself, due the day it is created or changed here,**
  may be posted a day late by an Actual that ran its schedules already that day:
  only the copy that makes the change is told to run them again.
- **Two devices at once:** if the app posts a schedule in the second its
  payment is recorded here, there are two, as between two devices of Actual's
  own.
- Most are messages of the library, not functions it documents. The end-to-end
  tests of the posting table and of the service kept asleep fail if an upgrade
  changes them.
