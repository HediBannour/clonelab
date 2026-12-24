/** The stylesheet of an invented product, "Kelp", with the habits of a real one: variables, a dark part, and greys that are too pale. */
export const demoStylesheet = (): string => `
:root { --ink: #2b1d3a; --paper: #fffdf8; --shell: #f6f0e6; --main: #e4572e; --quiet: #a99fb0; --edge: #e7dfd3; --quick: 160ms; }
@media (prefers-color-scheme: dark) { :root { --ink: #f4ecff; --paper: #171020; --shell: #21182c; } }
body { margin: 0; background: var(--paper); color: var(--ink); font-family: "Nunito Sans", sans-serif; font-size: 17px; line-height: 1.6; }
h1 { font-family: Fraunces, serif; font-size: 52px; font-weight: 600; line-height: 1.05; letter-spacing: -1.04px; margin: 0 0 20px; }
h2 { font-family: Fraunces, serif; font-size: 33px; font-weight: 600; line-height: 1.15; margin: 40px 0 15px; }
h3 { font-size: 26.5px; line-height: 1.2; margin: 0 0 10px; }
.lead { font-size: 21px; color: var(--ink); }
.meta, .caption, footer { font-size: 13.5px; color: var(--quiet); }
.button { background: var(--main); color: #fffdf8; padding: 10px 20px; border-radius: 10px; transition: background-color var(--quick) ease-out; }
.button:hover { background: #c8431d; }
.link { color: var(--main); transition: color var(--quick) ease-out; }
.card { background: var(--shell); border: 1px solid var(--edge); border-radius: 18px; padding: 25px; gap: 15px; box-shadow: 0 6px 20px rgba(43, 29, 58, 0.12); }
.input { border: 1px solid var(--edge); border-radius: 10px; padding: 10px 15px; background: var(--paper); transition: border-color 200ms ease-out; }
.grid { display: grid; gap: 25px; padding: 60px 40px; }
.drawer { transition: transform 320ms cubic-bezier(0.2, 0.8, 0.2, 1); }
@media (min-width: 900px) { .grid { gap: 40px; } }
`;
