// The page's style sheet: no script, no font and no picture goes with it,
// and the page's policy would refuse one. So a mark is a character.
//
// Colors: a dark band behind the top of a card, and one accent for what can
// be pressed. Text has a contrast of 4.5:1 with what is behind it, and the
// edge of a field or a mark 3:1, in both schemes. Each is a light-dark(),
// even one that is the same in both: a browser without it drops them all,
// and shows its own colors, never ours on its own.

export const STYLE = `:root {
  color-scheme: light dark;
  --band: light-dark(#1b3048, #16283c);
  --on-band: light-dark(#f2f6fa, #f2f6fa);
  --ground: light-dark(#e9eef3, #0e161f);
  --card: light-dark(#fff, #1a2632);
  --soft: light-dark(#f1f5f8, #223140);
  --line: light-dark(#d3dce5, #34475a);
  --edge: light-dark(#6f8192, #8296a9);
  --text: light-dark(#17242f, #e8eef4);
  --muted: light-dark(#516170, #a9b8c6);
  --accent: light-dark(#6d2bb5, #cda8f7);
  --on-accent: light-dark(#fff, #23103a);
  --tint: light-dark(#f5effc, #2e2a45);
  --good: light-dark(#17694a, #7fd6ae);
  --good-soft: light-dark(#e8f5ee, #1b3a33);
  --problem: light-dark(#8f4a00, #f5bd75);
  --problem-soft: light-dark(#fdf3e3, #3b3022);
  --danger: light-dark(#a61b1b, #ffa3a3);
}
* { box-sizing: border-box; }
body {
  margin: 0;
  padding-bottom: 4rem;
  color: var(--text);
  background: var(--ground);
  font: 1rem/1.55 system-ui, sans-serif;
  overflow-wrap: anywhere;
  accent-color: var(--accent);
}

/* The band, and the card that lies over its lower edge. */
header {
  display: flex;
  flex-wrap: wrap;
  gap: .5rem 1.5rem;
  align-items: center;
  padding: 1rem max(1rem, 50% - 33rem) 7rem;
  color: var(--on-band);
  background: var(--band);
}
.server { margin: 0 auto 0 0; font-weight: 650; }
nav { display: flex; gap: 1.25rem; }
header a { color: inherit; padding: .5rem 0; text-underline-offset: .3em; }
header button.quiet { margin: 0; color: inherit; border-color: currentColor; }
@media (width < 40rem) {
  .server, header span { flex: 1 0 100%; }
  nav { margin-right: auto; }
}
main {
  width: min(100% - 2rem, 38rem);
  margin: -5rem auto 0;
  padding: clamp(1.25rem, 5vw, 2.5rem);
  background: var(--card);
  border: 1px solid var(--line);
  border-radius: .75rem;
}
main:has(table) { max-width: 66rem; width: calc(100% - 2rem); }
main > :last-child { margin-bottom: 0; }

h1 { margin: 0 0 1.5rem; font-size: 1.75rem; line-height: 1.2; letter-spacing: -.015em; text-wrap: balance; }
h2 { margin: 2.5rem 0 .5rem; padding-top: 2rem; border-top: 1px solid var(--line); font-size: 1.2rem; line-height: 1.3; }
p { margin: 0 0 1rem; }
form + p { margin-top: 1.25rem; }
a { color: var(--accent); }
:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
header :focus-visible { outline-color: var(--on-band); }

/* The steps: a mark each, joined by a line. */
.steps {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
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
label { display: block; font-weight: 600; margin: 1.25rem 0 .4rem; }
input[type="password"], input[type="text"] {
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
fieldset { min-width: 0; margin: 1rem 0; padding: 0; border: 0; }
legend { padding: 0; font-weight: 600; }
label.choice {
  display: flex;
  gap: .75rem;
  align-items: center;
  min-height: 3rem;
  margin: .5rem 0 0;
  padding: .6rem .9rem;
  border: 1px solid var(--edge);
  border-radius: .4rem;
  font-weight: 400;
  cursor: pointer;
}
label.choice:has(:checked) { border-color: var(--accent); background: var(--tint); }
.choice input { flex: none; width: 1.15rem; height: 1.15rem; margin: 0; }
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
button.quiet, button.danger { color: inherit; background: none; border-color: var(--edge); }
button.danger { color: var(--danger); border-color: currentColor; }
summary { width: fit-content; padding: .35rem 0; color: var(--accent); cursor: pointer; }
.hint { margin: .75rem 0 0; color: var(--muted); font-size: .9rem; }

/* A person's budgets, and those a key opens: a box each. */
.budgets { margin: 1rem 0 0; padding: 0; list-style: none; }
.budget, .pick {
  margin: 1rem 0 0;
  padding: 1rem clamp(.75rem, 4vw, 1.25rem);
  border: 1px solid var(--edge);
  border-radius: .5rem;
}
.budget h3, .pick h3 { margin: 0; font-size: 1.05rem; line-height: 1.3; }
.budget .note { margin: .75rem 0 0; }
.budget dl { margin: 0 0 .5rem; }
.budget dt:first-of-type { margin-top: .75rem; }
.budget details form, .pick form { margin-bottom: .25rem; }
.pick p:not(.hint) { margin: .5rem 0 0; }
.pick + p { margin-top: 1rem; }

/* What to read, and what to copy: one click selects all of a value. */
code { padding: .1rem .35rem; background: var(--soft); border-radius: .25rem; font-size: .925em; }
dl { margin: 0 0 1rem; }
dt { margin-top: 1rem; color: var(--muted); font-size: .9rem; }
dd { margin: 0; }
dd code { user-select: all; }
.copy dt { color: inherit; font-size: 1rem; font-weight: 600; }
.copy code {
  display: block;
  margin-top: .3rem;
  padding: .65rem .8rem;
  border: 1px solid var(--line);
  border-radius: .4rem;
}
/* Each AI client's details in a box of its own, so that several clients
   don't read as one long list. */
.client {
  margin: 1rem 0 0;
  padding: 1rem clamp(.75rem, 4vw, 1.25rem);
  border: 1px solid var(--edge);
  border-radius: .5rem;
}
.client h3 { margin: 0; font-size: 1.05rem; line-height: 1.3; }
.client dl { margin-bottom: 0; }
.client dt:first-child { margin-top: .75rem; }

/* The people: a table, or a block each where there is no room for one. */
.people { container-type: inline-size; margin-top: 1.5rem; }
/* An id is read whole: it is copied, and said to someone. */
.people code { white-space: nowrap; }
table { width: 100%; border-collapse: collapse; text-align: left; overflow-wrap: break-word; }
th, td { padding: .9rem 1.25rem .9rem 0; border-top: 1px solid var(--line); vertical-align: top; }
th:last-child, td:last-child { padding-right: 0; }
thead th { border-top: 0; color: var(--muted); font-size: .9rem; font-weight: 600; vertical-align: bottom; }
tbody th { font-size: 1.05rem; font-weight: 650; overflow-wrap: anywhere; }
tbody th code { font-weight: 400; font-size: .8rem; white-space: nowrap; }
.when { min-width: 7.25rem; }
.actions { display: flex; flex-wrap: wrap; gap: .5rem; }
.actions button, td details button, .writes button { min-height: 2.5rem; margin: 0; padding: .4rem .8rem; }
.writes { margin: 0; padding: 0; list-style: none; }
.writes li + li { margin-top: .75rem; }
.writes form { margin-top: .35rem; }
td details { margin-top: .35rem; }
@container (width < 54rem) {
  table, tbody, tr, th, td { display: block; }
  thead { display: none; }
  tr { padding: 1.25rem 0; border-top: 1px solid var(--line); }
  tbody th, td { padding: 0; border: 0; }
  td { margin-top: .75rem; }
  td[data-label]::before { content: attr(data-label); display: block; color: var(--muted); font-size: .9rem; }
}
`;
