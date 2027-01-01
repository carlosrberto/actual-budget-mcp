# Use your own sign-in provider

[On a server, with sign-in](sign-in.md) sets up Keycloak. If you already have
an OpenID Connect provider, use it instead: do what is on this page first, then
follow the guide with [these changes](#what-changes-in-the-guide).

Most OpenID Connect providers will do. Yours has to:

- publish its discovery document over HTTPS, as below;
- let you register a client, with the authorization code flow and PKCE (`S256`);
- say in the **ID token** who the user is, and something that tells who may use this
  server, such as their groups or a verified email address.

It needs to be reachable from your users' browsers and from this server, and not
from the AI apps. To [add
passkeys](../auth/oauth.md#add-passkeys-to-a-server-with-a-provider) later, it also
has to say when users sign in, with `auth_time` in the ID token.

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

## 2. Register a client

Register one client, for the server's own page, where users sign in. [What to look
for](../enrolling.md#1-make-a-client-for-the-page) in the provider's settings:

- the authorization code flow, with PKCE;
- a secret, which makes it a *confidential* client;
- this redirect address, with your server's name:

  ```text
  https://mcp.example.com/enroll/callback
  ```

You register nothing for the AI apps: this server gives them access itself.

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
| 2 | make only the two keys |
| 3 | skip it |
| 4 | leave out the services `keycloak` and `postgres`, the volume `keycloak-db`, and the `networks` of `caddy`. Put your issuer in `ACTUAL_OIDC_ISSUER`, the client's ID in `ACTUAL_ENROLL_CLIENT_ID`, and your groups in `ACTUAL_ENROLL_ALLOWED` and `ACTUAL_ENROLL_ADMINS` |
| 5 | only `mcp.example.com` needs a DNS record and a block in the `Caddyfile`. Start `caddy` alone |
| 6 | you have an account already. Only [save the page's secret](#save-the-pages-secret) |
| 8 | sign in with your account at your provider |
| 10 | skip the last command, which is for Keycloak |

### Save the page's secret

Your provider shows it to you, on the client. This asks for it, and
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
send them [the message](../inviting.md#2-send-them-the-message).
