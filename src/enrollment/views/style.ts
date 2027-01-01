// The page's style sheet: no font and no picture goes with it, and the page's
// policy would refuse any but the logo (icon.ts). So a mark is a character.
//
// Colors: the website's (website/assets/css/main.css), with one accent for
// what can be pressed. Text has a contrast of 4.5:1 with what is behind it,
// and the edge of a field or a mark 3:1, in both schemes. Each is a
// light-dark(), even one that is the same in both: a browser without it drops
// them all, and shows its own colors, never ours on its own.

export const STYLE = `:root {
  color-scheme: light dark;
  --card: light-dark(#ffffff, #111827);
  --soft: light-dark(#e8f0fc, #18233a);
  --here: light-dark(#ffffff, #2b3d60);
  --line: light-dark(#bccfea, #354a70);
  --edge: light-dark(#6b82a8, #7f97bd);
  --text: light-dark(#14203a, #e8eefa);
  --muted: light-dark(#52617d, #9cabc8);
  --accent: light-dark(#1d4fb8, #9dbffa);
  --on-accent: light-dark(#ffffff, #111c33);
  --good: light-dark(#17694a, #7fd6ae);
  --good-soft: light-dark(#e8f5ee, #16332d);
  --problem: light-dark(#8f4a00, #f5bd75);
  --problem-soft: light-dark(#fdf3e3, #3a2d1c);
  --danger: light-dark(#b3261e, #f5a59d);
  --slab: Rockwell, "Roboto Slab", "Sitka Text", Georgia, serif;
}
/* A theme chosen with the switch. */
:root[data-theme="light"] { color-scheme: light; }
:root[data-theme="dark"] { color-scheme: dark; }
* { box-sizing: border-box; }
body {
  margin: 0;
  color: var(--text);
  background: var(--card);
  font: 1.0625rem/1.55 system-ui, sans-serif;
  overflow-wrap: anywhere;
}

/* The menu: beside the page, or over it where there is no room. */
header { padding: 1.5rem 1rem; background: var(--soft); }
.server { display: flex; gap: .65rem; align-items: center; margin: 0; padding: 0 .75rem; font-weight: 700; }
.server .mark { flex: none; width: 1.65rem; height: 1.65rem; }
nav p { margin: 1.5rem 0 .25rem; padding: 0 .75rem; color: var(--muted); font-size: .94rem; font-weight: 600; }
nav ul { margin: 0; padding: 0; list-style: none; }
nav a { display: block; padding: .6rem .75rem; border-radius: .4rem; color: inherit; text-decoration: none; }
nav a:hover { text-decoration: underline; text-underline-offset: .2em; }
nav [aria-current] { background: var(--here); color: var(--accent); font-weight: 700; }
.who { display: flex; flex-wrap: wrap; gap: .6rem; align-items: center; padding: 0 .75rem; }
.who span { flex: 1 0 100%; }
.who strong { display: block; }
.who button { margin: 0; }
.version { margin: .75rem 0 0; padding: 0 .75rem; color: var(--muted); font-size: .875rem; }
.with-bar header { display: flex; justify-content: space-between; align-items: center; }
main { width: 100%; max-width: 56rem; padding: clamp(1.5rem, 5vw, 3.5rem) clamp(1rem, 5vw, 4rem) 4rem; }
.with-bar main { max-width: 46rem; margin: 0 auto; }
main:has(table) { max-width: 76rem; }
main > :last-child { margin-bottom: 0; }

/* To sign in: one box, in the middle of the window. */
.sign-in { display: grid; min-height: 100vh; min-height: 100svh; padding: 1rem; place-items: center; background: var(--soft); }
.sign-in header { position: absolute; top: 1rem; right: 1rem; padding: 0; background: none; }
.sign-in main {
  max-width: 27rem;
  padding: 2.5rem clamp(1.25rem, 6vw, 2.5rem);
  border: 1px solid var(--line);
  border-radius: .75rem;
  background: var(--card);
  text-align: center;
}
.sign-in .mark { width: 3.25rem; height: 3.25rem; margin-bottom: .75rem; }
.sign-in h1 { font-size: 1.65rem; }
.sign-in p { text-wrap: balance; }
.sign-in .button { display: block; }
/* No room beside the widest box for the theme's button: it goes above. */
@media (width < 42rem) {
  .sign-in { padding-top: 4.75rem; }
}

/* To let an app in: the same box, with more to read in it. */
.ask main { max-width: 34rem; text-align: left; }
.ask .mark { width: 2.25rem; height: 2.25rem; margin-bottom: .5rem; }
.ask p { text-wrap: wrap; }
.ask .note { margin: 1.25rem 0; }
/* What an app can't choose stands out more than its name. */
.host { font-size: 1.25rem; }
.reach { margin: 0; padding: 0; list-style: none; }
.reach li { display: flex; flex-wrap: wrap; gap: .4rem .75rem; align-items: center; margin-top: .25rem; }
.answers { display: flex; flex-wrap: wrap; gap: .75rem; margin-bottom: 1.25rem; }

@media (width >= 52rem) {
  /* As tall as the window whatever else is in the page: a password manager
     adds elements of its own, which would share a height given to the grid. */
  .with-menu { display: grid; grid-template-columns: 16rem minmax(0, 1fr); align-items: start; }
  .with-menu header { position: sticky; top: 0; display: flex; flex-direction: column; height: 100vh; overflow-y: auto; }
  .who { margin-top: auto; padding-top: 2rem; }
}
@media (width < 52rem) {
  .with-menu header { display: grid; grid-template-columns: 1fr auto; gap: .5rem 1rem; align-items: center; padding: 1rem .5rem; }
  nav { grid-column: 1 / -1; grid-row: 2; display: flex; flex-wrap: wrap; }
  nav p { display: none; }
  nav ul { display: contents; }
  .who { grid-row: 1; grid-column: 2; }
  .version { grid-column: 1 / -1; margin: 0; }
  .who span { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
}

h1 { margin: 0 0 1.25rem; font: 600 clamp(1.8rem, 5vw, 2.25rem)/1.15 var(--slab); text-wrap: balance; }
h2 { margin: 2.5rem 0 .5rem; padding-top: 2rem; border-top: 1px solid var(--line); font-size: 1.2rem; line-height: 1.3; }
h1 + h2 { margin-top: 0; padding-top: 0; border: 0; }
p { max-width: 42rem; margin: 0 0 1rem; }
form + p { margin-top: 1.25rem; }
a { color: var(--accent); }
:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }

/* The steps: a mark each, joined by a line. */
.steps {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  max-width: 34rem;
  margin: 0 0 2rem;
  padding: 0;
  list-style: none;
  counter-reset: step;
  color: var(--muted);
  font-size: clamp(.78rem, 3.4vw, .9rem);
  text-align: center;
  overflow-wrap: normal;
}
.steps li { position: relative; counter-increment: step; }
.steps li::before {
  content: counter(step);
  content: counter(step) / "";
  position: relative;
  z-index: 1;
  display: grid;
  place-items: center;
  width: 2rem;
  height: 2rem;
  margin: 0 auto .4rem;
  border: 2px solid var(--edge);
  border-radius: 50%;
  background: var(--card);
  font-weight: 650;
}
.steps li + li::after {
  content: "";
  position: absolute;
  top: calc(1rem - 1px);
  right: 50%;
  width: 100%;
  border-top: 2px solid var(--line);
}
.steps [aria-current] { color: var(--text); font-weight: 650; }
.steps [aria-current]::before { border-color: var(--accent); color: var(--accent); }
.steps .done::before { content: "✓"; content: "✓" / ""; color: var(--card); background: var(--good); border-color: var(--good); }
.steps .done + li::after { border-color: var(--good); }

/* Read aloud, and not seen. */
.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

/* How someone stands, or why they were refused. */
.note {
  position: relative;
  margin: 0 0 1.5rem;
  padding: 1rem 1rem 1rem 3.5rem;
  background: var(--soft);
  border-radius: .5rem;
}
.note::before {
  content: "i";
  content: "i" / "";
  position: absolute;
  top: 1rem;
  left: 1rem;
  display: grid;
  place-items: center;
  width: 1.55rem;
  height: 1.55rem;
  border: 2px solid currentColor;
  border-radius: 50%;
  font-size: .9rem;
  font-weight: 700;
  line-height: 1;
}
.good { background: var(--good-soft); }
.good::before { content: "✓"; content: "✓" / ""; color: var(--good); }
.problem { background: var(--problem-soft); }
.problem::before { content: "!"; content: "!" / ""; color: var(--problem); }

/* Forms. */
form { max-width: 34rem; }
label { display: block; font-weight: 600; margin: 1.25rem 0 .4rem; }
input[type="password"], input[type="text"], select {
  width: 100%;
  min-height: 2.75rem;
  padding: .5rem .75rem;
  font: inherit;
  color: inherit;
  background: var(--card);
  border: 1px solid var(--edge);
  border-radius: .4rem;
}
::placeholder { color: var(--muted); opacity: 1; }
button, .button {
  display: inline-block;
  min-height: 2.75rem;
  margin-top: 1rem;
  padding: .55rem 1.25rem;
  font: inherit;
  font-weight: 600;
  color: var(--on-accent);
  background: var(--accent);
  border: 1px solid transparent;
  border-radius: .4rem;
  text-decoration: none;
  white-space: nowrap;
  cursor: pointer;
}
button:hover, .button:hover { text-decoration: underline; text-underline-offset: .2em; }
button.quiet, .button.quiet, button.danger { color: inherit; background: none; border-color: var(--edge); }
button.danger { color: var(--danger); border-color: currentColor; }
summary { width: fit-content; padding: .35rem 0; color: var(--accent); cursor: pointer; }
.hint { margin: .75rem 0 0; color: var(--muted); font-size: .9rem; }

/* A user's budgets: a row each, with what they can do under it. */
.budgets { margin: 1.5rem 0 0; padding: 0; list-style: none; border-top: 1px solid var(--line); }
.budget { padding: 1.4rem 0; border-bottom: 1px solid var(--line); }
.title { display: flex; flex-wrap: wrap; gap: .4rem .75rem; align-items: center; }
.budget h2 { margin: 0; padding: 0; border: 0; font-size: 1.35rem; }
.badge { padding: .1rem .65rem; border-radius: 1rem; background: var(--soft); font-size: .94rem; white-space: nowrap; }
.badge.can-write { background: var(--accent); color: var(--on-accent); }
.budget .hint { margin: .2rem 0 .5rem; }
.budget .note { margin: .75rem 0; }
.choices { display: flex; flex-wrap: wrap; gap: 0 1.5rem; align-items: baseline; }
.choices details[open] { flex: 1 0 100%; }
/* What opens goes under the row, which stays as it was. */
@supports selector(::details-content) {
  .choices details { display: contents; }
  .choices details::details-content { display: none; }
  .choices details[open]::details-content { display: block; order: 1; flex: 1 0 100%; }
}
.choices details > :not(summary) { margin-top: .75rem; }
.choices details > :last-child { margin-bottom: .5rem; }
.choices label { margin-top: 0; }
.choices dt:first-child { margin-top: 0; }
.remove > summary { color: var(--danger); }
.next { display: flex; flex-wrap: wrap; gap: .75rem; max-width: none; }
.next .button { margin-top: 1.5rem; }

/* The budgets a key opens: a box each. */
.pick {
  margin: 1rem 0 0;
  padding: 1rem clamp(.75rem, 4vw, 1.25rem);
  border: 1px solid var(--edge);
  border-radius: .5rem;
}
.pick h3 { margin: 0; font-size: 1.05rem; line-height: 1.3; }
.pick form { margin-bottom: .25rem; }
.pick p:not(.hint) { margin: .5rem 0 0; }
.pick + p { margin-top: 1rem; }

/* What to read, and what to copy: one click selects all of a value. */
code { padding: .1rem .35rem; background: var(--soft); border-radius: .25rem; font-size: .925em; }
dl { margin: 0 0 1rem; }
dt { margin-top: 1rem; color: var(--muted); font-size: .9rem; }
dd { margin: 0; }
dd code { user-select: all; }
.copy-row { display: flex; gap: .5rem; align-items: center; }
.copy-row code { min-width: 0; }
.copy .copy-row { margin-top: .3rem; }
.copy .copy-row code { flex: 1; margin: 0; }
.icon-button { display: grid; place-items: center; flex: none; width: 2.75rem; margin: 0; padding: 0; }
.icon-button svg { width: 1.25rem; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
.icon-button svg path:nth-child(2) { fill: currentColor; stroke: none; }
.copy-said { color: var(--muted); font-size: .9rem; }
.copy dt { color: inherit; font-size: 1rem; font-weight: 600; }
.copy code {
  display: block;
  margin-top: .3rem;
  padding: .65rem .8rem;
  border: 1px solid var(--line);
  border-radius: .4rem;
}
/* Each AI app's details in a box of its own, so that several clients
   don't read as one long list. */
.client {
  margin: 1rem 0 0;
  padding: 1rem clamp(.75rem, 4vw, 1.25rem);
  border: 1px solid var(--edge);
  border-radius: .5rem;
}
.client h2 { margin: 0; padding: 0; border: 0; font-size: 1.1rem; }
.client dl { margin-bottom: 0; }
.client dt:first-child { margin-top: .75rem; }

/* The users: a table, or a block each where there is no room for one. */
.users { container-type: inline-size; margin-top: 1.5rem; }
/* An id is read whole: it is copied, and said to someone. */
.users code { white-space: nowrap; }
table { width: 100%; border-collapse: collapse; text-align: left; overflow-wrap: break-word; }
th, td { padding: .9rem 1.25rem .9rem 0; border-top: 1px solid var(--line); vertical-align: top; }
th:last-child, td:last-child { padding-right: 0; }
thead th { border-top: 0; color: var(--muted); font-size: .9rem; font-weight: 600; vertical-align: bottom; }
tbody th { font-size: 1.05rem; font-weight: 650; overflow-wrap: anywhere; }
tbody th code { font-weight: 400; font-size: .8rem; white-space: nowrap; }
.how { margin: .35rem 0 0; font-weight: 400; }
.when { min-width: 7.25rem; }
td p { margin: 0 0 .5rem; white-space: nowrap; }
.switched { display: flex; gap: .65rem; align-items: center; }
.switched form { flex: none; line-height: 0; }
/* The knob is a border, which forced colors keep. */
.switch {
  position: relative;
  width: 2.9rem;
  min-height: 0;
  height: 1.6rem;
  margin: 0;
  padding: 0;
  border: 1px solid var(--edge);
  border-radius: 1rem;
  background: var(--edge);
}
.switch::before { content: ""; position: absolute; top: .2rem; left: .2rem; border: .55rem solid var(--card); border-radius: 50%; }
.switch::after { content: ""; position: absolute; inset: -.6rem -.3rem; }
.switch[aria-checked="true"] { background: var(--accent); border-color: var(--accent); }
.switch[aria-checked="true"]::before { left: auto; right: .2rem; }
.writes { margin: 0; padding: 0; list-style: none; }
.writes li + li { margin-top: 1.25rem; }
.writes .switched { margin-top: .5rem; }
td summary { padding-top: 0; white-space: nowrap; }
td details button { margin-top: .5rem; }
@container (width < 54rem) {
  table, tbody, tr, th, td { display: block; }
  thead { display: none; }
  tr { padding: 1.25rem 0; border-top: 1px solid var(--line); }
  tbody th, td { padding: 0; border: 0; }
  td { margin-top: .75rem; }
  td[data-label]::before { content: attr(data-label); display: block; color: var(--muted); font-size: .9rem; }
}

/* Before someone is signed in: a passkey, a link, the recovery codes. */
.ask form { margin-bottom: 1rem; }
.ask details { margin: 1rem 0 0; }
.ask details .hint { margin-top: .25rem; }
.ask .answers .button, .ask .answers button { margin-top: 0; }
.ask form .answers { margin-top: 1rem; }
.sign-in .answers .button { display: inline-block; }
.codes { display: grid; grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr)); gap: .5rem; margin: 1.25rem 0; padding: 0; list-style: none; }
.codes code { display: block; padding: .6rem .8rem; border: 1px solid var(--line); border-radius: .4rem; font-size: 1.05rem; text-align: center; user-select: all; }
.check { display: flex; gap: .6rem; align-items: center; margin: 0; }
.check input { width: 1.25rem; height: 1.25rem; accent-color: var(--accent); }
main > .answers { margin-top: 1rem; }
[hidden] { display: none !important; }
`;
