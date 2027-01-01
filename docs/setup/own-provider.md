# Use your own sign-in provider

[On a server, with sign-in](sign-in.md) sets up Keycloak. If you already have
an OpenID Connect provider, use it instead: do what is on this page first, then
follow the guide with [these changes](#what-changes-in-the-guide).

Check the [provider requirements](../auth/oidc.md#provider-requirements)
first. Most OpenID Connect providers meet them. One that can't give tokens for
this server alone will do if [this server makes them](../auth/oauth.md): it then
needs only the page's client, of those below. To [add
passkeys](../auth/oauth.md#add-passkeys-to-a-server-with-a-provider) to that, the
provider also has to say when users sign in, with `auth_time` in the ID token.

## 1. Read its discovery document

It is at its issuer's address, followed by
`/.well-known/openid-configuration`:

```sh
curl https://id.example.com/.well-known/openid-configuration
```

| in the document | what it is for |
| --- | --- |
| `issuer` | the value of `ACTUAL_OIDC_ISSUER`, copied exactly, including any final slash |
| `code_challenge_methods_supported` | must include `S256` |
| `scopes_supported` | if it has `offline_access`, keep it in `ACTUAL_OIDC_SCOPES`, so that users stay signed in. If not, use only `openid` |

## 2. Register the clients

Register these at the provider. All use the authorization code flow with PKCE:

| client | redirect address | needed |
| --- | --- | --- |
| the server's own page, where users add their budgets | `https://mcp.example.com/enroll/callback` | yes. A client with a secret |
| Claude Code | `http://localhost:3118/callback` | if you use it. A public client, with no secret |
| claude.ai and the Claude apps | `https://claude.ai/api/mcp/auth_callback` | if you use them |
| ChatGPT | the one it shows as you [add the server](../clients/chatgpt.md#connect-it) | if you use it, in step 9 of the guide |

**Give the page a client of its own,** never one of the AI apps'. [What to look
for](../enrolling.md#1-make-a-client-for-the-page) in the provider's settings.

**The access tokens of the AI apps' clients must be for this server:** their
`aud` must be `https://mcp.example.com/mcp` and nothing else. If your provider
can only put the client's ID there, read [the
audience](../auth/oidc.md#the-audience) first, and set `ACTUAL_OIDC_AUDIENCE`.

## 3. Choose who may use it

Make two groups at the provider, and put yourself in both:

- `budgets`: who may add a budget;
- `admins`: who may manage users and allow changes.

The page reads them from the claim `groups` of its **ID token**. Many providers
leave groups out until you add them to the client, or to a scope. If you need
a scope for them, add it to `ACTUAL_ENROLL_SCOPES`.

**No groups?** Use email addresses: set `ACTUAL_ENROLL_CLAIM: email`, and put
your address in both `ACTUAL_ENROLL_ALLOWED` and `ACTUAL_ENROLL_ADMINS`. The
provider must mark the address as verified.

## What changes in the guide

In [On a server, with sign-in](sign-in.md):

| step | what changes |
| --- | --- |
| What you need | no second name (`id.example.com`), and no extra memory |
| 1 | leave the folder `keycloak` out |
| 2 | make only the sealing key |
| 3 | skip it |
| 4 | in `connection-details.json`, put your clients' IDs. In `compose.yaml`, leave out the services `keycloak` and `postgres`, the volume `keycloak-db`, and the `networks` of `caddy`. Put your issuer in `ACTUAL_OIDC_ISSUER`, the scopes from above in `ACTUAL_OIDC_SCOPES`, the page's client ID in `ACTUAL_ENROLL_CLIENT_ID`, and your groups in `ACTUAL_ENROLL_ALLOWED` and `ACTUAL_ENROLL_ADMINS` |
| 5 | only `mcp.example.com` needs a DNS record and a block in the `Caddyfile`. Start `caddy` alone |
| 6 | you have an account already. Only [save the page's secret](#save-the-pages-secret) |
| 7 | in the address you check, `authorization_servers` is your provider |
| 8 | sign in with your account at your provider |
| 9 | use your clients' IDs. For ChatGPT, register the address it shows at your provider |
| 10 | skip the last command, which is for Keycloak |

### Save the page's secret

Your provider shows it to you, on the page's client. This asks for it, and
shows nothing as you paste it:

```sh
{
  cd "$HOME/actual-budget-mcp-files"
  printf "The page's client secret: "; IFS= read -rs secret; echo
  (umask 077; printf '%s' "$secret" > config/secrets/page-client-secret)
  unset secret
  wc -c < config/secrets/page-client-secret
}
```

You should see the length of the secret.

## Inviting others

Make their account at your provider, put them in the group `budgets`, and
send them [the message](../inviting.md#with-sign-in). Users sign in to the page
and to their AI app, and the server must see [the same user in
both](../enrolling.md#1-make-a-client-for-the-page).
