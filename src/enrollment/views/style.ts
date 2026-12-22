// The page's style sheet: no script, no font and no picture goes with it.

export const STYLE = `:root {
  color-scheme: light dark;
  --line: light-dark(#cbd2d9, #3e4c59);
  --soft: light-dark(#f5f7fa, #1f2933);
  --accent: light-dark(#1f5fa8, #8bbcf2);
  --on-accent: light-dark(#fff, #10202f);
  --danger: light-dark(#a61b1b, #ff9b9b);
}
* { box-sizing: border-box; }
body {
  margin: 0 auto;
  padding: 2rem 1rem 4rem;
  max-width: 44rem;
  font: 1rem/1.5 system-ui, sans-serif;
  overflow-wrap: anywhere;
}
h1 { font-size: 1.5rem; line-height: 1.2; }
h2 { font-size: 1.15rem; margin-top: 2.5rem; }
a { color: var(--accent); }
header, footer { display: flex; flex-wrap: wrap; gap: 1rem; align-items: center; }
header { justify-content: space-between; border-bottom: 1px solid var(--line); padding-bottom: 1rem; }
label { display: block; font-weight: 600; margin-top: 1rem; }
label.choice { font-weight: 400; margin-top: .5rem; }
fieldset { border: 1px solid var(--line); border-radius: .4rem; margin: 1rem 0; }
input[type="text"], input[type="password"] {
  width: 100%;
  font: inherit;
  padding: .5rem;
  border: 1px solid var(--line);
  border-radius: .4rem;
}
button, .button {
  display: inline-block;
  margin-top: 1rem;
  padding: .5rem 1rem;
  font: inherit;
  color: var(--on-accent);
  background: var(--accent);
  border: 1px solid transparent;
  border-radius: .4rem;
  text-decoration: none;
  cursor: pointer;
}
button.quiet, button.danger { color: inherit; background: none; border-color: var(--line); }
button.danger { color: var(--danger); }
:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
code { background: var(--soft); padding: .1rem .3rem; border-radius: .25rem; }
.note { background: var(--soft); border-left: 4px solid var(--accent); padding: .75rem 1rem; }
.problem { border-left-color: var(--danger); }
dt { font-weight: 600; margin-top: .75rem; }
dd { margin: 0; }
.person { border: 1px solid var(--line); border-radius: .4rem; padding: 0 1rem 1rem; margin: 1rem 0; }
.actions { display: flex; flex-wrap: wrap; gap: .5rem; }
`;
