# principals

The principal map: per person, which Actual credential and which
budgets. A principal not in it is refused, and an empty or invalid map
refuses to start. Later, a worker process per person, started on first
use, holding only that person's credential.
