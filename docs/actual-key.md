# Your Actual API key and Sync ID

The server opens a budget with two things from Actual:

- an **API key,** which lets it in, as a password would;
- the budget's **Sync ID,** which says which budget.

You need an Actual server of version **26.12 or later** (API keys are new in
26.12), and an account on it. This server is tested with 26.12.0.

## Make an API key, as yourself

1. Open Actual in a browser, sign in **as you**, and open **your** budget. A
   key opens only the budget it was made for, and the Actual server enforces
   that.
2. Go to **Settings**, then **General**. Under **Security**, find **API keys**
   and choose **Add key**.
3. Give it a name you will recognise, such as `Claude Code on my laptop`.
   Leave **Allow bank sync using shared connections** unchecked: this server
   doesn't use it.
4. Choose **Create key**, and copy the key: `actual_` and 43 more characters.
   Actual shows it **once**. If you lose it, revoke it and make another.

For a second budget, open that one and make another key.

| you see | what it means |
| --- | --- |
| no **API keys** under **Security** | the budget isn't synced to a server |
| an error offering **Retry** | the Actual server is older than 26.12 |

## Find the budget's Sync ID

With the budget open, go to **Settings**, then **Advanced**. Under **Budget
file**, copy the **Sync ID**, not the Budget ID above it.

If the budget uses end-to-end encryption, you also need its encryption
password: the one Actual asks for when you open the budget on a new device.

## Save it in a file

Only if the server reads it from one, with a [principals file](principals.md).
The [guides](setup/README.md) have this step in place. With [the enrollment
page](enrolling.md), each user pastes their key there instead.

This makes a folder that only you can open, and asks for the key without
showing it or leaving it in your shell's history (zsh or bash):

```sh
{
  user=user-a
  files="$HOME/actual-budget-mcp-files"
  mkdir -p "$files/config/secrets"
  chmod 700 "$files" "$files/config" "$files/config/secrets"
  printf "%s's Actual API key: " "$user"; IFS= read -rs key; echo
  (umask 077; printf '%s' "$key" > "$files/config/secrets/$user-actual-key")
  unset key
  wc -c < "$files/config/secrets/$user-actual-key"
}
```

You should see `50`, the number of characters in a key. Repeat it for each of
your users, with their name in the first line. An encryption password is saved
the same way, in another file.

The principals file goes in `config`, as `principals.json`, and names the
key's file as `"apiKeyFile": "secrets/user-a-actual-key"`.

## What to know about the key

> [!WARNING]
> **Keep it like a password.** Actual has no read-only keys: whoever holds the
> key can read **and change** the budget. This server only reads with it
> unless [writes are on](writes.md) for you, but anyone else holding it could
> do more.

- **Don't share one.** Two users with one key are one user to Actual.
- **To revoke it:** **Settings**, **General**, **Security**, **API keys**,
  **Revoke**, then **Revoke key** to confirm. It stops working at once.
- **Changing the Actual server's password deletes keys.** On a server with a
  password (one user), it deletes that user's API keys, yours included. Make a
  new one, and put it where the old one was.
- **This server never asks for the Actual server's password.** In Actual, that
  opens every budget on the server, not one user's ([decision
  0005](decisions/0005-per-person-api-keys-only.md)).
