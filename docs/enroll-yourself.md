# Enroll on a page you were sent

Someone runs this server for you, and sent you an address that ends in
`/enroll`. On that page you say which budget your AI app may read. It takes
your Actual API key, which you paste there yourself.

You need an account at the place the page signs you in at. Whoever sent you
the address gives you one, or tells you which to use.

> [!IMPORTANT]
> Whoever runs the server can read and change the budgets on it. Enroll only
> if you trust them with yours. [Privacy](privacy.md) says who sees what.

## Enroll

1. **Open the address and sign in.** If it says you can't enroll with that
   account, ask whoever sent it to let you in, or sign out and use another
   account.
2. **Make an API key in Actual,** signed in as yourself, with the budget open
   that you want your AI app to read
   ([how](actual-key.md#make-an-api-key-as-yourself)). Paste it on the page.
3. **Pick the budget.** If it has end-to-end encryption, type its encryption
   password too. The server opens the budget once, to see that it works.

You should see **You are connected**, and under it what to type in your AI
app: the server's address, and perhaps a client ID.

## Connect your AI app

Your app's page says where each thing goes: [Claude
Code](clients/claude-code.md#over-http-signing-in), [claude.ai and the Claude
apps](clients/claude.md#signing-in-with-oauth) or
[ChatGPT](clients/chatgpt.md). Sign in there with the same account as on the
page.

Then ask, for example, "What are my account balances?", and compare them with
Actual's.

**Your app can only read,** until an admin of the server lets it change the
budget. The page says which it is.

## Come back to change something

The same page lets you give a budget a new key, add, rename or remove one, or
remove them all. Each change takes effect at your app's next question.

- **A new key** keeps what the budget had, write tools included. Delete the
  old key [in Actual](actual-key.md#what-to-know-about-the-key).
- **The page signs you out** after 15 minutes without using it, and after an
  hour in any case. Your AI app stays signed in.

## Several budgets

Actual makes a key for the budget that is open, so each budget needs a key of
its own. Open the other budget in Actual, make a key there, and paste it on
the page. The page lists the budgets that the key opens, each with a button.

A key that opens more than one stays on the page for ten minutes, so that you
can add the others without pasting it again.

**Each budget needs a name** once you have two, such as "Household" and
"Shop". It is what you call it when you ask, in up to 50 characters. The page
asks for both names when you add the second, and calls the first "First
budget" unless you type another. Only you and your AI app see the names: the
log and the admins have an id instead.

**Say which budget you mean** in each question: "in Household, what's left for
groceries?" A question that names none is refused, never answered from one of
them. A chat that was open before may need to start again to see the names.

What else to know:

- **A budget you add starts read-only.** An admin turns write tools on for
  each budget alone. The page shows each one's id, `b-` and 12 characters, to
  tell them which.
- **Renaming one** takes effect at once. The old name is then refused, and
  your app is told the names there are.
- **Removing one** stops at once what your app was doing in it, and nothing in
  the others. With one budget left, you don't have to name it any more.
- **Naming your first budget** also stops what your app was doing in it right
  then. Ask again if something was under way.

**If the server moves to another Actual server,** the page asks for a key from
there, and your app is refused until you give it.

- With one budget, pick yours there. It takes the place of the one you had,
  keeps its name, and starts read-only until an admin turns write tools on
  again.
- With several, the page names those whose key is for the old server. Give
  each a key from the new one, or remove it.
