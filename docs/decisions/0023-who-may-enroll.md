# 0023. A rule says who may enroll, and an admin turns writes on

Date: 2026-12-22
Status: accepted by default, with the user away; the choices to confirm are
listed on #21. Not built yet: [the plan](../plans/self-service.md)

## Context

"Anyone not listed is refused" meant the principals file. With a page, whoever
runs the server no longer lists each person, but must still decide who gets
in. A provider may let anybody sign up, and "can sign in" mustn't become "is
served" by leaving a setting out.

## Decision

- **The rule is a claim and its values.** `ACTUAL_ENROLL_CLAIM` (`groups` by
  default) and `ACTUAL_ENROLL_ALLOWED`, a list. Someone whose ID token has one
  of the values may enroll. The claim is found and compared as 0016 does it,
  so `email` counts only when verified, which lets a deployment without
  groups list people by address.
- **The list is required, and has no wildcard.** Missing or empty refuses to
  start. A provider that already limits who may use the page's client still
  needs a value here.
- **The person is the `oidc` mode's identity claim,** `ACTUAL_OIDC_CLAIM`, read
  from the ID token. The row keeps the issuer, the claim's name and the value,
  and all three must match a request. Changing the setting from `sub` to
  `email` can't make one person another: the old rows match nobody.
- **It must be one person's.** A list, such as `groups`, is refused, even with
  one value: enrolling as a group would give a member's own key to the others.
  A budget for a group stays with the principals file, where whoever runs the
  server writes it.
- **A person's id here is made from those three:** `u-` and 16 hexadecimal
  digits of their SHA-256. It is the same if they come back, doesn't say who
  they are, and nobody can choose it.
- **The Actual server is the deployment's,** `ACTUAL_ENROLL_SERVER_URL`, not a
  field of the form. Otherwise anybody allowed in could have this server make
  requests to any address inside its network.
- **Writes are off at enrollment, and only an admin turns them on**
  ([0024](0024-the-admin-view.md)). The page tells the person which it is.
  They go off again if the person picks another budget, or leaves and comes
  back; a new key for the same budget keeps them.
- **The rule is checked at each sign-in to the page,** not at each MCP
  request: an access token needn't have the claim. Someone the rule no longer
  allows, who has a row, can sign in only to remove it.

## Alternatives

- **Everyone the provider signs in.** One open provider away from "everyone".
- **`*`, said explicitly.** It would be set to make an error go away.
- **An admin approves each person.** The work this page is there to spare.
  The rule is that approval, given once.
- **The person turns writes on.** It is their budget. But whoever runs the
  server answers for what its models may do, and 0019 gave them the switch.
- **An invitation link.** A secret to send around, and one more to leak.

## Consequences

- **Taking someone out of the group doesn't stop their client:** it still
  reads their own budget with their own key while the provider signs them in.
  To stop someone, disable them in the admin view. The docs say so.
- Some providers give each client a different `sub` for one person ("pairwise",
  OpenID Connect Core 1.0, section 8). Enrolled through the page's client, a
  person would be unknown through their AI client's: refused, never confused.
  Such a deployment must name another claim. The page can't tell beforehand;
  the docs do.
- With `email` as the identity, an address given to someone new brings the
  old owner's row. `sub` is the default for that reason.
