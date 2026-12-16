import { DIWAN_CSS } from "./diwan-theme.ts";
/**
 * The Site's look: a page of text, as a person's site looked before 2015. Why: docs/adr/0024.
 * Sizes are in rem so a reader's own browser setting still counts. The folders wrap below the
 * text by themselves on a phone. The one width query hides the list that stands in for them there.
 */
const RANGE = "U+0600-06FF, U+0750-077F, U+08A0-08FF, U+FB50-FDFF, U+FE70-FEFF";

const LABEL = 'Verdana, Geneva, "DejaVu Sans", "Noto Sans", sans-serif';

const DARK = "--paper: #1d201e; --ink: #dfe0da; --quiet: #a9aca4; --rule: #4d554f; --tint: #272c28; --wash: #26302a; --band: #15382a; --band-ink: #f2f4ec; --green: #9ccf9c; --warm: #d9a074; --link: #9ccf9c; --visited: #c9a9d6; --mark: #5c5320; --picked: #35543f; color-scheme: dark;";

export const SITE_CSS = `@font-face { font-family: "Noto Nastaliq Urdu"; src: url("/fonts/nastaliq-400.woff2") format("woff2"); font-weight: 400; font-display: swap; unicode-range: ${RANGE}; }
@font-face { font-family: "Noto Nastaliq Urdu"; src: url("/fonts/nastaliq-600.woff2") format("woff2"); font-weight: 600; font-display: swap; unicode-range: ${RANGE}; }
:root { --paper: #ffffff; --ink: #1a1a1a; --quiet: #555555; --rule: #bcc8bd; --tint: #f1f1f1; --wash: #edf3ec; --band: #1b4d38; --band-ink: #ffffff; --green: #1b5e40; --warm: #8f4a1d; --link: #006633; --visited: #663366; --mark: #fff2a8; --picked: #cfe4cf; color-scheme: light; }
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { ${DARK} } }
:root[data-theme="dark"] { ${DARK} }
html { font-size: clamp(100%, 94% + 0.35vw, 106.25%); -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }
body { display: flex; flex-direction: column; min-height: 100vh; min-height: 100dvh; margin: 0; padding: 0; background: var(--paper); color: var(--ink); font-family: Georgia, "Noto Nastaliq Urdu", "Noto Serif", "Droid Serif", "DejaVu Serif", "Times New Roman", serif; line-height: 1.55; }
::selection { background: var(--picked); }
.name, .strip, .page { box-sizing: border-box; max-width: 49rem; margin-inline: auto; padding-inline: 1rem; }
/* The page takes up the slack, so the footer stays at the foot of a short page and doesn't stop halfway. */
.page { flex: 1 0 auto; width: 100%; display: flex; flex-wrap: wrap; gap: 2rem 3rem; align-items: flex-start; }
main { flex: 1 1 28rem; min-width: 0; max-width: 32rem; }
aside { flex: 0 0 12rem; box-sizing: border-box; padding: 0.7rem 0.8rem 0.8rem; background: var(--wash); border: 1px solid var(--rule); border-top: 3px solid var(--green); font-family: ${LABEL}; font-size: 0.8rem; line-height: 1.5; }
aside h2 { margin: 0 0 0.35rem; font-size: 0.8rem; color: var(--ink); }
aside ul { margin: 0; padding: 0; list-style: none; }
aside li { margin: 0.15rem 0; color: var(--quiet); }
a { color: var(--link); }
a:visited { color: var(--visited); }
a:hover, a:active { color: var(--ink); background: var(--mark); }
.masthead { margin-bottom: 2rem; }
.band { background: var(--band); padding: 1.35rem 0 1.1rem; }
.name { margin-block: 0; font-size: 1.85rem; font-weight: bold; line-height: 1.2; color: var(--band-ink); }
.name a, .name a:visited, .name a:hover { color: var(--band-ink); text-decoration: none; background: none; }
.masthead nav { background: var(--wash); border-bottom: 1px solid var(--rule); font-family: ${LABEL}; font-size: 0.8rem; line-height: 1; padding: 0.55rem 0; color: var(--quiet); }
.masthead nav a:visited { color: var(--link); }
main { overflow-wrap: break-word; }
h1, h2, h3, h4, h5, h6 { font-weight: bold; line-height: 1.25; margin: 1.5em 0 0.4em; }
h1 { font-size: 1.95rem; font-weight: normal; margin-top: 0; }
.meta ~ h1 { font-size: 1.45rem; margin-top: 1.5em; }
h2 { font-size: 1.25rem; color: var(--green); }
h3 { font-size: 1.05rem; }
h4, h5 { font-size: 1rem; }
h6 { font-size: 1rem; font-style: italic; }
h2 + h3, h3 + h4 { margin-top: 0.6em; }
li::marker { color: var(--green); }
p, blockquote, table, pre { margin: 0 0 1rem; }
ul, ol { margin: 0 0 0.6rem; padding-inline-start: 1.6rem; }
li { margin: 0.2rem 0; }
li > ul, li > ol { margin-bottom: 0; }
.meta { margin: 0 0 1.5rem; padding-bottom: 0.6rem; border-bottom: 1px dotted var(--rule); color: var(--quiet); font-family: ${LABEL}; font-size: 0.75rem; }
.nastaliq { line-height: 2.2; font-size: 1.15em; }
.mixed { line-height: 2; }
.nastaliq em, .mixed em { font-style: normal; }
h1.nastaliq, h2.nastaliq, h3.nastaliq, h4.nastaliq, h5.nastaliq, h6.nastaliq { line-height: 1.9; font-style: normal; }
h1.nastaliq { font-size: 2rem; }
h2.nastaliq { font-size: 1.5rem; }
h3.nastaliq { font-size: 1.3rem; }
li.nastaliq { list-style-position: inside; }
time { color: var(--warm); white-space: nowrap; }
.rows li { margin: 0.35rem 0; line-height: 1.35; }
.rows time { font-family: ${LABEL}; font-size: 0.7rem; }
.latest { margin-bottom: 1.1rem; padding: 0; list-style: none; }
.latest li { margin: 0 0 1rem; padding-bottom: 0.9rem; border-bottom: 1px dotted var(--rule); }
.latest > li > a { font-size: 1.1rem; font-weight: bold; }
.excerpt { margin: 0.3rem 0 0; font-size: 0.95rem; line-height: 1.5; color: var(--ink); }
.excerpt.nastaliq { margin-top: 0.8rem; font-size: 1.05rem; line-height: 2.3; }
.excerpt.mixed { margin-top: 0.8rem; line-height: 2.2; }
.contents { margin-bottom: 1.5rem; }
@media (min-width: 48rem) { .contents { display: none; } }
.also { margin-top: 2rem; padding-top: 0.7rem; border-top: 1px dotted var(--rule); font-size: 0.95rem; }
blockquote { margin-inline: 0; padding: 0.15rem 0 0.15rem 1rem; border-inline-start: 3px solid var(--green); font-style: italic; }
blockquote > :last-child { margin-bottom: 0; }
.callout { margin-inline: 0; padding: 0.6rem 0.8rem; font-style: normal; background: var(--wash); border: 1px solid var(--rule); border-inline-start: 3px solid var(--green); }
.callout > :last-child { margin-bottom: 0; }
.callout-title { display: block; }
.callout-title + br { display: none; }
code, pre { font-family: Menlo, Consolas, "DejaVu Sans Mono", monospace; font-size: 0.85rem; }
pre { padding: 0.6rem 0.8rem; background: var(--tint); border: 1px solid var(--rule); overflow-x: auto; line-height: 1.4; }
pre code { font-size: 1em; }
img, video { box-sizing: border-box; max-width: 100%; height: auto; }
main img { padding: 3px; background: var(--paper); border: 1px solid var(--rule); }
audio { display: block; width: 100%; }
table { display: block; overflow-x: auto; border-collapse: collapse; font-size: 0.95rem; line-height: 1.4; }
th, td { padding: 0.3rem 0.5rem; border: 1px solid var(--rule); text-align: start; vertical-align: top; }
th { background: var(--wash); font-family: ${LABEL}; font-size: 0.8rem; }
hr { border: 0; margin: 1.75rem 0; text-align: center; color: var(--green); }
hr::after { content: "* * *"; letter-spacing: 0.4em; }
mark { background: var(--mark); color: inherit; }
.task { list-style: none; margin-inline-start: -1.3rem; }
footer { margin-top: 3rem; padding: 1rem 0 2.5rem; background: var(--wash); border-top: 3px solid var(--band); font-family: ${LABEL}; font-size: 0.8rem; color: var(--quiet); }
footer p.strip { margin-block: 0; }
@media print { .masthead nav, .also, .comments, aside, footer { display: none; } }
` + DIWAN_CSS;
