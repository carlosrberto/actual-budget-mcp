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
| [v1-server.md](v1-server.md) | done: every phase released, the three clients answer; kept for the seed budget and the auth modes still to come |
| [write-tools.md](write-tools.md) | in progress: #11 and #17 built and tried, the cleared state (#28) and reconciling (#29) built and reviewed, not tried from a real client; rules, #20 |
| [npm-package.md](npm-package.md) | in progress: built and reviewed; waits for the first release with the package (#31) |
