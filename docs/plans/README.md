# Plans

One file per change that is designed but not built, or half built.
Check here before starting work that might already be planned.

## A plan's shape

Each plan starts with a status header, kept current while working on
it:

```markdown
# <What it builds>

Status: draft | agreed | in progress | blocked (on what)
Updated: YYYY-MM-DD
```

Then: what it builds and why, what is out of scope, the order of the
work, and what "done" means, in a way a test can check.

A finished plan is **deleted**, not archived: the code, its tests and
the decision records are what stays. A decision a plan made that
outlives it becomes a record in [../decisions/](../decisions/README.md)
first.

## Plans

| plan | status |
| --- | --- |
| [v1-server.md](v1-server.md) | in progress; phases 0 to 6, 8 and 9 done, phase 7 (`oidc`) built, waiting for its review |
| [write-tools.md](write-tools.md) | phase 10, and updating, deleting, splits and transfers (#17), built and reviewed; the choices of #17 are confirmed, those of phase 10 wait for the user |
| [self-service.md](self-service.md) | phase 11, a page where people enroll themselves (#21): built, waiting for its review |
