# Your Actual API key and Sync ID

Every way of running this server reads a budget with two things from
Actual: an **API key**, which is your credential, and the budget's
**Sync ID**, which says which budget. It needs an Actual server of
version **26.12 or later** (API keys are new in 26.12) and an account on
it. This server is tested with 26.12.0.

## Make an API key, as yourself

Make it while signed in to Actual as **you**, with **your** budget open:
a key reaches only the budget it was made for, and the Actual server
enforces that.

1. Open Actual in a browser, sign in, and open your budget.
2. Go to **Settings**, then **General**. Under **Security**, find
   **API keys** and choose **Add key**. (No **API keys** there: the
   budget isn't synced to a server. An error offering **Retry**: the
   server is older than 26.12.)
3. Give it a name you will recognise, such as `Claude Code on my
   laptop`. Leave **Allow bank sync using shared connections**
   unchecked: this server doesn't use it.
4. Choose **Create key**, and copy the key it shows (`actual_` and 43
   more characters). Actual shows it **once**; if you lose it, revoke
   it and make another.

## Save it in a file

Only if the server reads it from one, with a
[principals file](../README.md#several-people-a-principals-file). If you were
told to [enroll on a page](enrolling.md#enrolling), paste it there instead. For
[the container](../README.md#running-it-as-a-container), use the commands
there. These make a folder that only you can open, and ask for the key
without showing it or leaving it in your shell's history (zsh or bash):

```sh
files="$HOME/actual-budget-mcp-files"
mkdir -p -m 700 "$files" "$files/secrets"
printf "User A's Actual API key: "; IFS= read -rs key; echo
(umask 077; printf '%s' "$key" > "$files/secrets/user-a-actual-key")
unset key
```

Repeat the last three lines for each person, with a file name of their
own. An encryption password is saved the same way, in another file. The
principals file goes in the same folder, as `principals.json`, and names
the key's file as `"apiKeyFile": "secrets/user-a-actual-key"`.

## Find the budget's Sync ID

In Actual, with the budget open: **Settings**, then **Advanced**. Under
**Budget file**, copy the **Sync ID**, not the Budget ID above it.

If the budget uses end-to-end encryption, you will also need its
encryption password: the one Actual asks for when you open the budget
on a new device.

## What to know about the key

- **Keep it like a password.** Actual has no read-only keys: the key can
  read and change the budget it was made for. This server only reads
  with it unless [writes are on](../README.md#letting-it-change-a-budget)
  for you, but anyone holding the key could do more.
- **Don't share one.** Two people with one key are one person to Actual.
- **Changing the Actual server's password deletes keys.** On a server
  with a password (one user), it deletes that user's API keys, yours
  included. Make a new one, and put it where the old one was.
- **To revoke it:** **Settings**, **General**, **Security**, **API
  keys**, **Revoke**, then **Revoke key** to confirm. It stops working
  at once.
- **The server's password is never asked for:** in Actual, it opens every
  budget on the server, not one person's
  ([decision 0005](decisions/0005-per-person-api-keys-only.md)).
