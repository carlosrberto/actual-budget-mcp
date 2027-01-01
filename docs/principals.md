# The users file

The **principals file**, `principals.json`, lists the server's users
(*principals*), each with their own Actual server, budget and key. Anyone else
is refused.

The file contains no secrets, only the paths to each user's [API
key](actual-key.md) and encryption password. Only the process opening that
user's budget reads them.

[Running it locally](setup/on-your-computer.md), the `setup` command writes it,
and [changes it](setup/on-your-computer.md#change-it-later) when you run it
again. The guide [with access tokens](setup/tokens.md) writes one step by step.
With sign-in or passkeys, users are added on [the enrollment page](enrolling.md)
instead.
This page has every field.

```json
{
  "principals": [
    {
      "id": "user-a",
      "serverUrl": "https://actual.example.com",
      "syncId": "the budget's Sync ID",
      "apiKeyFile": "secrets/user-a-actual-key"
    },
    {
      "id": "user-b",
      "serverUrl": "https://actual.example.com",
      "syncId": "the budget's Sync ID",
      "apiKeyFile": "secrets/user-b-actual-key",
      "encryptionPasswordFile": "secrets/user-b-encryption-password"
    }
  ]
}
```

| field | required | what |
| --- | --- | --- |
| `id` | yes | a short name in lowercase letters, digits, `.`, `_` and `-`, unique in the file. The log names the user by it |
| `serverUrl` | yes | the Actual server's address, as this server reaches it |
| `syncId` | yes | the budget's [Sync ID](actual-key.md#find-the-budgets-sync-id) |
| `apiKeyFile` | yes | the path of the file with the key, and nothing else in it. Spaces and line breaks around the key are ignored |
| `encryptionPasswordFile` | an encrypted budget | the path of the file with the encryption password. Only a final line break is dropped |
| `oidcIdentity` | the [`oidc`](auth/oidc.md) and [`oauth`](auth/oauth.md) modes | who the user is at the sign-in provider. The other modes don't read it |
| `writes` | no | `true` lets this user [change their budget](writes.md) through the server; `false` if left out. Without quotes |
| `budgets` | no | for a user with [more than one](#several-budgets-for-one-user) |

- **A relative path** is from the principals file's folder.
- **Any other field is refused,** a key written into the file included. So is
  an empty list, or two entries with one id. A refusal names the entry and the
  field, never a value.
- **A change to this file needs a restart** of the server. A new key in the
  same key file doesn't: that file is read again for each question.

> [!WARNING]
> Make the key's and the password's files readable only by the account of the
> machine that the server runs as (`chmod 600`). The server doesn't check that
> they are.

## Related settings

Over HTTP, set `ACTUAL_PRINCIPALS_FILE` to the file's path. The server serves
everyone in it, and [`tokens`](auth/tokens.md), [`oidc`](auth/oidc.md) or
[`oauth`](auth/oauth.md) says who is asking. With passkeys alone there is no file, as
nobody in it could sign in.

On your computer, where the AI app starts the server (*stdio*), it serves one
user: set `ACTUAL_PRINCIPAL` to their id too. Don't set `ACTUAL_SERVER_URL`,
`ACTUAL_API_KEY`, `ACTUAL_SYNC_ID`, `ACTUAL_ENCRYPTION_PASSWORD` or
`ACTUAL_WRITES` as well: the server refuses to start with both forms.

## Several budgets for one user

A user with a budget for the household and another for a business can use
both through one connection. Their entry has a `budgets` list instead of
`syncId`, `encryptionPasswordFile` and `writes`, which go in each budget:

```json
{
  "id": "user-a",
  "serverUrl": "https://actual.example.com",
  "budgets": [
    {
      "name": "Household",
      "syncId": "the first budget's Sync ID",
      "apiKeyFile": "secrets/user-a-household-key",
      "writes": true
    },
    {
      "name": "Shop",
      "syncId": "the second budget's Sync ID",
      "apiKeyFile": "secrets/user-a-shop-key",
      "encryptionPasswordFile": "secrets/user-a-shop-password"
    }
  ]
}
```

- `name`: what the user will call it when they ask, in one line of up to 50
  characters, none of them hidden (some emoji have one). It doesn't have to be
  its name in Actual. One user's names must differ by more than upper and
  lower case; another user may use the same ones. The AI company sees it, and
  the log never has it.
- `apiKeyFile`: a key made in Actual's app opens [one budget
  only](actual-key.md#make-an-api-key-as-yourself), so each budget usually has
  its own. If you have one key that opens all of them, put it once, beside
  `serverUrl`.
- `serverUrl` can be in a budget too, when it is on another Actual server.
  That budget then needs its own `apiKeyFile`.
- `writes` is each budget's: one can be changed and another only read.

The server doesn't start with an empty list, a budget without a name, the
same name or `syncId` twice, or `writes`, `syncId` or
`encryptionPasswordFile` beside the list. It says which budget by its place:
`budgets[0]` is the first.

See [several budgets](tools.md#several-budgets) for what changes for the user.
To rename a budget, change its `name` and restart: the new name then works, and
the old one doesn't. A user with one budget needs no list, and sees no
difference if they have one.

## How it runs

The server never loads Actual's library itself. For each read or change it
starts a separate process for the user. That process reads the key, downloads
the budget, answers and ends, and removes its copy of the budget.

- **A user's questions are read one at a time,** whichever of their budgets
  they are about. Up to 20 wait, and one more gets `busy`.
- **A question fails with `timeout`** if the one before it holds its turn
  longer than `ACTUAL_READ_TIMEOUT_SECONDS`, or if its own read takes longer.
  Its process is then stopped.
- **A process killed or crashed** has its copy removed by the server right
  after.

[How it works](how-it-works.md) draws it. Why it is built this way:
[decision 0007](decisions/0007-a-worker-per-person.md) and
[decision 0009](decisions/0009-no-free-text-from-the-library.md).

**Instead of a list,** or beside it, users can [enroll
themselves](enrolling.md) on a page, with sign-in or passkeys. Each pastes their own
key, which the server keeps encrypted.
