# Invite and remove users

Do this once the server works for you. Each user reaches only their own
budgets.

| your server is set up | invite | remove |
| --- | --- | --- |
| [with passkeys](setup/passkeys.md) | [send them a link](#with-passkeys) | [remove someone](#remove-someone-with-passkeys) |
| [with sign-in](setup/sign-in.md) | [make an account and send a link](#with-sign-in) | [remove someone](#remove-someone-with-sign-in) |
| [with access tokens](setup/tokens.md) | [add their key and a token](#with-access-tokens) | [remove someone](#remove-someone-with-access-tokens) |

[With a provider and passkeys](auth/oauth.md#have-both), invite them either way. To
remove them, do what both sections say: with the account at the provider left, they
could come back.

> [!IMPORTANT]
> **You can read and change the budget of everyone you invite,** because the
> server holds their Actual keys. Their questions and answers also go to the
> company behind their AI app. Tell them both before they start. [Who sees your
> budget](privacy.md) has the details.

In the examples, the new user is `user-b`.

## With passkeys

They add their own budget on the server's page, so you never handle their key,
and nothing needs a restart.

1. On `https://mcp.example.com/enroll`, open **Users** and choose **Invite
   someone**. Type their name, and choose **Create the link**.
2. **Copy the link.** The page shows it once. It works once, for a day, and
   whoever uses it first gets the account.
3. **Send it to them privately,** with this message, where `THE-LINK` is:

   ```text
   I run a server that lets an AI app answer questions about your budget.

   1. Open this link on your own device, in the browser you use every day, and
      create a passkey at once. The link stops working once used:
      THE-LINK
      Save the recovery codes it shows.
   2. In Actual, open your own budget. In Settings, General, Security, API keys,
      choose Add key, and copy the key. Paste it on the page, and nowhere else.
      Then pick your budget.
   3. Add the server to your AI app, in a browser. "Connect an app", on the page,
      shows the address. The steps for each app:
      Claude Code: https://actual-budget-mcp.carlosroberto.dev/docs/setup/passkeys/#8-connect-an-app
      claude.ai: https://actual-budget-mcp.carlosroberto.dev/docs/clients/claude/#signing-in-with-oauth
      ChatGPT: https://actual-budget-mcp.carlosroberto.dev/docs/clients/chatgpt/#connect-it
      Sign in with the passkey, and choose Allow.
   4. Ask "What are my account balances?", and check that they are yours.

   I run the server, so I could read and change your budget: do this only if you are
   fine with that. What the app reads also goes to the company behind it.
   ```

Until they use it, the invitation is under **Waiting to join**, where you can
cancel it. Then they are in the list. Their budget starts read-only. To let their
app change it, turn on the switch beside it, after you both read [what to know
first](writes.md#before-you-turn-it-on).

## With sign-in

You make their account. They add their own budget on the server's page, so you
never handle their key, and nothing needs a restart.

### 1. Make their account

With a sign-in provider of your own, make the account there, put it in the
group `budgets`, and go to [the message](#2-send-them-the-message).

With the guide's Keycloak, define `kc` and sign it in as the administrator:

```sh
{
  cd "$HOME/actual-budget-mcp-files"
  kc() { docker compose exec -T keycloak /opt/keycloak/bin/kcadm.sh "$@" --config /tmp/kcadm.config; }
  docker compose exec -T keycloak sh -c 'KC_CLI_PASSWORD="$KC_BOOTSTRAP_ADMIN_PASSWORD" \
    /opt/keycloak/bin/kcadm.sh config credentials --config /tmp/kcadm.config \
    --server http://localhost:8080 --realm master --user admin'
}
```

Then make the account, in the group `budgets`:

```sh
kc create users -r people -s username=user-b -s enabled=true -s 'groups=["/budgets"]'
```

Give it a first password, which Keycloak has them change when they first sign
in. The command asks for it, and shows nothing as you type:

```sh
docker compose exec keycloak /opt/keycloak/bin/kcadm.sh set-password \
  --config /tmp/kcadm.config -r people --username user-b --temporary
```

### 2. Send them the message

Put your address in it. Send the password separately, through a password
manager.

```text
I run a server that lets an AI app answer questions about your budget.

1. In Actual, open your own budget. In Settings, General, Security, API keys,
   choose Add key, and copy the key.
2. Open https://mcp.example.com/enroll, choose Sign in, and sign in as user-b,
   with the password I send you separately. Paste the key on that page, and
   nowhere else. Then pick your budget.
3. Add the server to your AI app. "Connect an app", on the page, shows the
   address and the client ID to type. The steps for each app:
   Claude Code: https://actual-budget-mcp.carlosroberto.dev/docs/setup/sign-in/#claude-code
   claude.ai: https://actual-budget-mcp.carlosroberto.dev/docs/clients/claude/#signing-in-with-oauth
   ChatGPT: https://actual-budget-mcp.carlosroberto.dev/docs/clients/chatgpt/#connect-it
   Sign in there with the same account.
4. Ask "What are my account balances?", and check that they are yours.

I run the server, so I could read and change your budget: do this only if you are
fine with that. What the app reads also goes to the company behind it.
```

Once they have added their budget, they appear in **Users**, on
`https://mcp.example.com/enroll`. It starts read-only. To let their app change
it, turn on the switch beside it there, after you both read [what to know
first](writes.md#before-you-turn-it-on).

**If the server [makes its own tokens](auth/oauth.md),** there is no client ID to
type: take that out of the message, and "Sign in there" becomes "Sign in and
choose Allow". The next paragraph isn't for you either.

**If they use ChatGPT,** they first tell you the redirect address it shows
them. If Keycloak doesn't have that one yet, [add
it](#another-redirect-address-for-chatgpt).

### 3. Remove the administrator's session

When you have finished with `kc`:

```sh
docker compose exec -T keycloak rm -f /tmp/kcadm.config
```

### Another redirect address for ChatGPT

`kc` is from [step 1](#1-make-their-account). This replaces the full list of
addresses for the client `chatgpt`, so include them all:

```sh
{
  chatgpt="$(kc get clients -r people -q clientId=chatgpt --fields id --format csv --noquotes)"
  kc update "clients/$chatgpt" -r people \
    -s 'redirectUris=["https://chatgpt.com/connector/oauth/the-first","https://chatgpt.com/connector/oauth/the-second"]'
}
```

Then remove [the administrator's
session](#3-remove-the-administrators-session).

## With access tokens

You add their key and make them a token, at the server's terminal. Start in the
folder:

```sh
cd "$HOME/actual-budget-mcp-files"
```

> [!WARNING]
> **Their key can read and change their budget.** Ideally, they paste it at
> the server's terminal themselves. Otherwise, have them send it through a
> password manager, never by email or chat. **Never paste it in an AI chat,**
> and tell them the same.
>
> **Their token** is as good as a password. Give it to them through a password
> manager, and to nobody else. **Never put it in the message below.** **Never
> share one token between users:** they would all see the same budget.

1. **They make an API key** in Actual, with their own budget open, as in [step
   2 of the guide](setup/tokens.md#2-save-your-actual-key), and give you the
   budget's Sync ID. Then, at the server's terminal, run that step's block
   with `user=user-b` in it, and they paste the key.
2. **Add their entry** to `config/principals.json`, after yours, with a comma
   between the two. This is the whole file, with both:

   ```json
   {
     "principals": [
       {
         "id": "user-a",
         "serverUrl": "https://actual.example.com",
         "syncId": "00000000-0000-0000-0000-00000000000a",
         "apiKeyFile": "secrets/user-a-actual-key"
       },
       {
         "id": "user-b",
         "serverUrl": "https://actual.example.com",
         "syncId": "00000000-0000-0000-0000-00000000000b",
         "apiKeyFile": "secrets/user-b-actual-key"
       }
     ]
   }
   ```

   Is their budget encrypted? Save its password the same way, in
   `config/secrets/user-b-encryption-password`, and add the line for it to
   their entry, as in [step 3 of the
   guide](setup/tokens.md#3-choose-the-budget).
3. **Check that their budget opens.** This opens it once, and stops:

   ```sh
   docker compose run --rm -T --entrypoint env actual-budget-mcp -i \
     ACTUAL_PRINCIPALS_FILE=/config/principals.json ACTUAL_PRINCIPAL=user-b \
     /usr/local/bin/node /app/dist/index.js </dev/null
   ```

   You should see a line with `"event":"start","outcome":"ok"`. If it has
   `"outcome":"failed"`, its `message` says what is wrong, such as the key or
   the Sync ID. The running server isn't touched.
4. **Create their token,** and restart the server, which then reads the new
   entry:

   ```sh
   docker compose run --rm -T actual-budget-mcp token create user-b --name "User B's laptop"
   docker compose restart actual-budget-mcp
   sleep 10
   docker compose ps actual-budget-mcp
   ```

   You should see the token, and then `(healthy)`.
5. **Send them this,** with your address. **Don't include the token:** send
   that through the password manager.

   ```text
   You can now ask Claude Code about your budget.

   1. Do this step on your computer:
      https://actual-budget-mcp.carlosroberto.dev/docs/setup/tokens/#8-connect-claude-code
      The address it asks for is https://mcp.example.com/mcp
      I send you the token separately. Treat it as a password.
   2. Ask "What are my account balances?", and check that they are yours.

   I run the server, so I could read and change your budget. What Claude Code reads
   also goes to the company whose model you use.
   ```

## Remove someone, with passkeys

1. On `https://mcp.example.com/enroll`, open **Users** and choose **Remove**
   beside them. Their AI app stops at once, and their key and passkeys are
   deleted.
2. They [revoke the key in Actual](actual-key.md#keeping-the-key-safe), because
   your server had it, remove the server from their AI app, and delete the passkey
   from their device.

To stop someone for a while, turn off their switch under **State** instead.

## Remove someone, with sign-in

1. On `https://mcp.example.com/enroll`, open **Users** and choose **Remove**
   beside them. Their AI app stops at once, and their key is deleted.
2. Remove their account at Keycloak. This step alone isn't enough, as their
   app's current token works until it expires, and with [this server's own
   tokens](auth/oauth.md#when-access-ends) the app stays connected for months.
   If `kc` isn't found, define it [as above](#1-make-their-account).

   ```sh
   {
     user="$(kc get users -r people -q username=user-b -q exact=true --fields id --format csv --noquotes)"
     kc delete "users/$user" -r people
     kc get users -r people --fields id,username --format csv --noquotes
   }
   ```

   You should see the remaining accounts, without theirs. Then remove [the
   administrator's session](#3-remove-the-administrators-session).
3. They [revoke the key in Actual](actual-key.md#keeping-the-key-safe), because
   your server had it, and remove the server from their AI app.

## Remove someone, with access tokens

Start in the folder:

```sh
cd "$HOME/actual-budget-mcp-files"
```

This removes `user-b`. Follow the order:

1. Revoke each of their tokens. That stops them at once:

   ```sh
   docker compose run --rm -T actual-budget-mcp token list
   docker compose run --rm -T actual-budget-mcp token revoke the-id
   ```
2. Take their entry out of `config/principals.json`, and the comma before it.
3. Delete their key, and their encryption password if there is one. Then
   restart the server, which still has them in memory:

   ```sh
   rm -f config/secrets/user-b-actual-key config/secrets/user-b-encryption-password
   ls config/secrets
   docker compose restart actual-budget-mcp
   sleep 10
   docker compose ps actual-budget-mcp
   docker compose run --rm -T actual-budget-mcp token list
   ```

   You should see no file of theirs, `(healthy)`, and no token of theirs. With
   no token at all, or one of a user who isn't in the file, it doesn't start.
4. They [revoke the key in Actual](actual-key.md#keeping-the-key-safe), because
   your server had it, and remove the server from Claude Code:

   ```sh
   claude mcp remove actual-budget-mcp --scope user
   ```
