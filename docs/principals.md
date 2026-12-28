# Several people: a principals file

Instead of the one person's variables, the server can take a
**principals file**: a list of people, each with their own Actual
server, budget and key. Over HTTP it serves all of them (see
[`tokens`](auth/tokens.md) and [`oidc`](auth/oidc.md)); over
[stdio](auth/stdio.md), one: the one `ACTUAL_PRINCIPAL` names. The file
holds no secret: each person's [API key](actual-key.md) and encryption
password are in files of their own, named by path, and only the process
that reads that person's budget reads them.

```json
{
  "principals": [
    {
      "id": "user-a",
      "serverUrl": "https://actual.example.com",
      "syncId": "the budget's Sync ID",
      "apiKeyFile": "/run/secrets/user-a-actual-key"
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

- `id`: a short name in lowercase letters, digits, `.`, `_` and `-`,
  unique in the file. The log names the person by it.
- `apiKeyFile`, `encryptionPasswordFile` (only for an encrypted
  budget): a relative path is from the principals file's folder. The
  key file holds the key alone (spaces and line breaks around it are
  ignored); the password file holds the password, and only a final
  line break is dropped. Make them readable by the server's user only
  (`chmod 600`): the server doesn't check that they are.
- `oidcIdentity` (only for the [`oidc`](auth/oidc.md) mode): who the
  person is at the provider they sign in at. The other modes don't read
  it.
- `writes` (`true` or `false`, without quotes; `false` if left out):
  whether this person may [change their
  budget](writes.md) through the server.
- `budgets`: for a person with [more than one](#several-budgets-for-one-person).
- Any other field is refused, a key written into the file included: so
  is an empty list, or two entries with one id. A refusal names the
  entry and the field, never a value.

Over stdio, set `ACTUAL_PRINCIPALS_FILE` to the file's path and
`ACTUAL_PRINCIPAL` to an id, and none of `ACTUAL_SERVER_URL`,
`ACTUAL_API_KEY`, `ACTUAL_SYNC_ID`, `ACTUAL_ENCRYPTION_PASSWORD` and
`ACTUAL_WRITES`: the server refuses to start with both forms.

## Several budgets for one person

Someone with a budget for the household and another for a business can use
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

- `name`: what the person will call it when they ask, in one line of up to
  50 characters, none of them hidden (some emoji have one). It doesn't have to
  be its name in Actual. Two of one
  person's can't have the same, not even in upper and lower case; another
  person's can. The person's AI provider sees it, and the log never has it.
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

What changes for the person is in [the tools](tools.md#with-several-budgets).
To rename a budget, change its `name` and restart: the old name is then
refused, and the client told the current ones. Someone with one budget
needs no list, and sees no difference if they have one.

## How it runs

It is drawn in [How it works](how-it-works.md). Whichever form, the server
never loads Actual's library itself. For each read, or change, it starts a separate process for the
person, which reads the key, downloads the budget, answers and ends,
removing its copy of the budget as it goes: over stdio, the first one at
the check the server makes as it starts, then one per question. A person's
questions are read one at a time, whichever of their budgets they are about,
up to 20 waiting (one more gets `busy`); one whose turn is held longer than
`ACTUAL_READ_TIMEOUT_SECONDS` by the one before it fails with
`timeout`, as does a read that takes longer (its process is then
stopped). A process killed or crashed has its copy removed by the
server right after. Why it is built this way:
[decision 0007](decisions/0007-a-worker-per-person.md) and
[decision 0009](decisions/0009-no-free-text-from-the-library.md).

**Instead of a list,** or beside it, people can
[enroll themselves](enrolling.md) on a page, with the `oidc` mode: each
pastes their own key, which the server keeps encrypted.
