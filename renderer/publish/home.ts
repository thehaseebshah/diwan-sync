interface HomeCard {
  link: string;
  date: string;
  excerpt: string;
  topic: string;
  image: string;
}

import { siteShell } from "./shell.ts";
/**
 * The public Diwan homepage and the separate visual garden at /garden/.
 * The garden keeps its complete HTML fallback and existing scene assets (ADR 0025).
 * Home uses the notebook palette and loads no scene assets (ADR 0029).
 */
export { HOME_JS } from "./home/garden.gen.ts";

export interface HomeParts {
  /** ` data-theme="dark"`, or nothing. */
  theme: string;
  /** All of these are HTML already, escaped by the caller. */
  title: string;
  /** "nastaliq" or "mixed" when the Site's name has Urdu in it, so it gets the taller lines. */
  titleKind: string;
  description: string;
  intro: string;
  nav: string[];
  foot: string[];
  /** One recently tended Note each: its link, its date, and its opening words if it has any. */
  searchLabel?: string;
  portrait: string;
  featured: HomeCard[];
  projects: HomeCard[];
  latest: HomeCard[];
  recent: { link: string; date: string; excerpt: string }[];
  /** The Owner's line of verse, as a paragraph, with whose it is under it if he said, or nothing. */
  verse: string;
  all: string;
  /** The folders, each a link and a count. */
  folders: string[];
  /** Every Note for the garden to plant, as JSON. */
  notes: string;
  aside: string;
}

export function gardenHtml(p: HomeParts): string {
  const folders = p.folders.length === 0 ? "" : `<aside aria-label="Folders">\n<h2>Folders</h2>\n<ul>\n${p.folders.map((f) => `<li>${f}</li>`).join("\n")}\n</ul>\n</aside>\n`;
  const recent = p.recent.length === 0 ? "" : `<ol class="walk">\n${p.recent.map((r) => `<li>${r.link} ${r.date}${r.excerpt}</li>`).join("\n")}\n</ol>\n`;
  return `<!doctype html>
<html lang="en"${p.theme}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${p.title}</title>
${p.description ? `<meta name="description" content="${p.description}">\n` : ""}<link rel="stylesheet" href="/home.css">
<link rel="alternate" type="application/atom+xml" title="${p.title}" href="/feed.xml">
<script src="/home.js" defer></script>
</head>
<body>
<header class="top">
<nav aria-label="Site"><a href="/" aria-label="Home"><img src="/favicon.ico" alt="" width="20" height="20"></a>${p.nav.join(" ")}</nav>
</header>
<main>
<div class="gate">
<h1 dir="auto"${p.titleKind ? ` class="${p.titleKind}"` : ""}>${p.title}</h1>
${p.intro}
</div>
<h2 id="recent">Recently tended</h2>
${recent}${p.verse ? `${p.verse}\n` : ""}<p class="all">${p.all}</p>
</main>
${folders}<footer>
<p class="strip">${[...p.foot, '<a href="/feed.xml">Feed</a>'].join(" | ")}</p>
</footer>
<script type="application/json" id="garden">${p.notes}</script>
</body>
</html>
`;
}

/** The public Diwan is an ordinary page; the scene is only on /garden/. */
export function homeHtml(p: HomeParts): string {
  const group = (title: string, cards: HomeCard[]) => cards.length ? `<section class="home-group">
<h2>${title}</h2>
<div class="home-cards">${cards.map((card) => `<article class="home-card">${card.image}${card.topic ? `<p class="card-topic" dir="auto">${card.topic}</p>` : ""}<h3>${card.link}</h3>${card.excerpt}${card.date}</article>`).join("\n")}</div>
</section>` : "";
  return siteShell({
    theme: p.theme, title: p.title, siteTitle: p.title, description: p.description, searchLabel: p.searchLabel,
    nav: p.nav, foot: p.foot, aside: p.aside, home: true,
    body: `<header class="home-intro">${p.portrait}<div><h1 dir="auto"${p.titleKind ? ` class="${p.titleKind}"` : ""}>${p.title}</h1>${p.intro}</div></header>
${group("Featured notes", p.featured)}
${group("Projects", p.projects)}
${group("Recently tended", p.latest)}
${p.featured.length ? "" : "<p>No notes published yet.</p>"}`,
  });
}

/** JSON that can sit inside a script element whatever a Note is called. */
export function gardenJson(notes: unknown[]): string {
  return JSON.stringify(notes).replace(/[<>&\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

/* ---------- The drawing that stands in for the garden ---------- */

interface Palette {
  zenith: string;
  horizon: string;
  ground: string;
  far: string;
  water: string;
  tree: string;
  stone: string;
  /** The moon or the sun, as a path. */
  disc: string;
  light: string;
  glow: string;
  lamp: string;
}

/**
 * The view from the gate, as flat shapes: what a reader sees before the garden is drawn, and
 * all they see without it. It is a background image in the stylesheet, so it costs no request.
 */
function poster(c: Palette): string {
  const H = 560;
  const F = 1150;
  const trees: string[] = [];
  for (const depth of [66, 52, 40, 31, 23, 16.5]) {
    const h = (10.5 / depth) * F;
    const base = H + (1.5 / depth) * F;
    const w = h * 0.2;
    for (const side of [-1, 1]) {
      const x = 800 + side * (6.6 / depth) * F;
      const n = (v: number) => v.toFixed(0);
      // A cypress: pointed at the top, widest low down.
      trees.push(`M${n(x)} ${n(base)}Q${n(x - w)} ${n(base - h * 0.3)} ${n(x)} ${n(base - h)}Q${n(x + w)} ${n(base - h * 0.3)} ${n(x)} ${n(base)}z`);
    }
  }
  const arches = [-2, -1, 0, 1, 2].map((i) => `M${794 + i * 22} ${H}v-14q6-10 12 0v14z`).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice">
<defs>
<linearGradient id="s" x2="0" y2="1"><stop offset="0" stop-color="${c.zenith}"/><stop offset="1" stop-color="${c.horizon}"/></linearGradient>
<linearGradient id="g" x2="0" y2="1"><stop offset="0" stop-color="${c.far}"/><stop offset="1" stop-color="${c.ground}"/></linearGradient>
<linearGradient id="w" x2="0" y2="1"><stop offset="0" stop-color="${c.horizon}"/><stop offset="1" stop-color="${c.water}"/></linearGradient>
<radialGradient id="m"><stop offset="0" stop-color="${c.glow}" stop-opacity=".5"/><stop offset="1" stop-color="${c.glow}" stop-opacity="0"/></radialGradient>
</defs>
<rect width="1600" height="${H}" fill="url(#s)"/>
<circle cx="1010" cy="330" r="280" fill="url(#m)"/>
<path d="${c.disc}" fill="${c.light}"/>
<rect y="${H}" width="1600" height="${1000 - H}" fill="url(#g)"/>
<path d="M0 ${H}v-9q200-9 400-3t400-2 400 4 400-5v15z" fill="${c.tree}"/>
<path d="M745 ${H}v-30h110v30zM782 ${H - 30}q18-34 36 0z" fill="${c.stone}"/>
<path d="${arches}" fill="${c.lamp}"/>
<path d="M776 ${H}h48l330 440H446z" fill="url(#w)"/>
<path d="M776 ${H}L446 1000h-64L771 ${H}zM824 ${H}l330 440h64L829 ${H}z" fill="${c.stone}" opacity=".6"/>
<path d="${trees.join("")}" fill="${c.tree}"/>
</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg.replace(/\n/g, ""))}")`;
}

const NIGHT: Palette = { zenith: "#020a0e", horizon: "#0d2a2b", ground: "#030a07", far: "#0a1f17", water: "#04100f", tree: "#020806", stone: "#3c4a47", disc: "M1010 300a30 30 0 1 1-26 45 24 24 0 1 0 26-45z", light: "#fffbe8", glow: "#8fc4b8", lamp: "#ffb057" };
const DAY: Palette = { zenith: "#7fa6cf", horizon: "#ece6d4", ground: "#3d6a32", far: "#86a074", water: "#7f9fb4", tree: "#1f4029", stone: "#ddd6c6", disc: "M980 330a30 30 0 1 0 60 0a30 30 0 1 0-60 0z", light: "#fffaf0", glow: "#fff0c8", lamp: "#4a3d36" };

const RANGE = "U+0600-06FF, U+0750-077F, U+08A0-08FF, U+FB50-FDFF, U+FE70-FEFF";
const LABEL = 'Verdana, Geneva, "DejaVu Sans", "Noto Sans", sans-serif';
const DARK = `--ground: #06110e; --ink: #f3f0e4; --quiet: #b7c2b4; --leaf: #50cd2d; --warm: #f0b877; --line: rgba(243, 240, 228, 0.2); --veil: rgba(4, 13, 11, 0.74); --wash: rgba(4, 13, 11, 0.5); --halo: rgba(3, 10, 8, 0.9); --poster: ${poster(NIGHT)}; color-scheme: dark;`;
/** The whole layout over the garden, for a browser that will draw it. `.g-flat` is the script saying it can't. */
const GARDEN = "@media (scripting: enabled) and (prefers-reduced-motion: no-preference)";
const G = "html:not(.g-flat)";

export const HOME_CSS = `@font-face { font-family: "Noto Nastaliq Urdu"; src: url("/fonts/nastaliq-400.woff2") format("woff2"); font-weight: 400; font-display: swap; unicode-range: ${RANGE}; }
@font-face { font-family: "Noto Nastaliq Urdu"; src: url("/fonts/nastaliq-600.woff2") format("woff2"); font-weight: 600; font-display: swap; unicode-range: ${RANGE}; }
:root { --ground: #f4f3ea; --ink: #14241a; --quiet: #44524a; --leaf: #1e6e10; --warm: #8a4317; --line: rgba(20, 36, 26, 0.22); --veil: rgba(246, 245, 236, 0.8); --wash: rgba(246, 245, 236, 0.62); --halo: rgba(246, 245, 236, 0.95); --poster: ${poster(DAY)}; color-scheme: light; }
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { ${DARK} } }
:root[data-theme="dark"] { ${DARK} }
html { font-size: clamp(100%, 94% + 0.35vw, 112.5%); -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }
body { margin: 0; background: var(--ground); color: var(--ink); font-family: Georgia, "Noto Nastaliq Urdu", "Noto Serif", "Droid Serif", "DejaVu Serif", "Times New Roman", serif; line-height: 1.55; overflow-wrap: break-word; }
::selection { background: var(--leaf); color: var(--ground); }
a { color: inherit; text-decoration-color: var(--leaf); text-decoration-thickness: 0.07em; text-underline-offset: 0.2em; }
a:hover, a:active { color: var(--leaf); }
a:focus-visible { outline: 2px solid var(--leaf); outline-offset: 3px; }
.nastaliq { line-height: 2.2; }
.mixed { line-height: 2; }
.top { position: absolute; z-index: 2; inset: 0 0 auto; padding: 1.2rem max(1.25rem, 50% - 36rem); font-family: ${LABEL}; font-size: 0.72rem; letter-spacing: 0.14em; text-transform: uppercase; text-shadow: 0 0 0.2rem var(--halo), 0 0 0.5rem var(--halo), 0 0 1rem var(--halo); }
.top a { margin-inline-end: 1.3rem; text-decoration: none; white-space: nowrap; }
.top a:hover { text-decoration: underline; }
.top nav { display: flex; flex-wrap: wrap; align-items: center; row-gap: 0.4rem; }
.top nav img { display: block; }
.gate { position: relative; box-sizing: border-box; min-height: min(80vh, 44rem); padding: clamp(5.5rem, 15vh, 9rem) max(1.25rem, 50% - 36rem) 3rem; background: var(--ground) var(--poster) center / cover no-repeat; overflow: hidden; text-shadow: 0 0 0.25rem var(--halo), 0 0 0.6rem var(--halo), 0 0 1.4rem var(--halo); }
.gate > * { position: relative; z-index: 1; }
h1 { margin-block: 0 1.1rem; font-size: clamp(2.7rem, 1.2rem + 7.4vw, 7.6rem); font-weight: normal; line-height: 1.02; letter-spacing: -0.018em; text-wrap: balance; }
h1.nastaliq, h1.mixed { line-height: 1.7; letter-spacing: 0; }
.intro { max-width: 33rem; margin-block: 0; font-size: clamp(1.1rem, 1rem + 0.5vw, 1.4rem); line-height: 1.5; font-style: italic; }
.intro.nastaliq, .intro.mixed { font-style: normal; line-height: 2.2; }
canvas.garden { display: block; position: absolute; z-index: 0; inset: 0; width: 100%; height: 100%; max-width: none; }
h2 { margin: 0; font-family: ${LABEL}; font-size: 0.72rem; font-weight: normal; letter-spacing: 0.16em; text-transform: uppercase; color: var(--leaf); }
#recent, .walk, .verse, .verse-by, .all, aside, .strip { box-sizing: border-box; max-width: 40rem; margin-inline: auto; padding-inline: 1.25rem; }
#recent { margin-top: 3.2rem; }
.walk { margin-block: 0.9rem 0; padding-block: 0; list-style: none; }
.walk li { display: flex; flex-direction: column; padding: 1.15rem 0 1.25rem; border-top: 1px solid var(--line); }
.walk time { order: -1; margin-bottom: 0.3rem; font-family: ${LABEL}; font-size: 0.68rem; letter-spacing: 0.1em; text-transform: uppercase; color: var(--warm); }
.walk li > a { font-size: 1.45rem; line-height: 1.22; text-decoration: none; text-wrap: balance; }
.walk li > a:hover { text-decoration: underline; }
.walk li > a.nastaliq { font-size: 1.6rem; line-height: 1.9; }
.walk li > a.mixed { line-height: 1.8; }
.excerpt { margin: 0.45rem 0 0; color: var(--quiet); }
.excerpt.nastaliq { font-size: 1.08rem; line-height: 2.3; }
.excerpt.mixed { line-height: 2.1; }
.verse { margin-block: 2.2rem 0; font-size: 1.3rem; text-align: center; color: var(--quiet); }
.verse.nastaliq { font-size: min(1.3rem, 5vw); white-space: nowrap; }
.verse-by { margin-block: 0.5rem 0; text-align: center; font-family: ${LABEL}; font-size: 0.7rem; letter-spacing: 0.12em; text-transform: uppercase; color: var(--quiet); }
.all { margin-block: 1.6rem 3rem; padding-top: 1.6rem; border-top: 1px solid var(--line); font-size: 1.45rem; }
aside ul { display: flex; flex-wrap: wrap; gap: 0.35rem 1.5rem; margin: 0.8rem 0 0; padding: 0; list-style: none; font-family: ${LABEL}; font-size: 0.82rem; color: var(--quiet); }
aside a { color: var(--ink); }
footer { margin-top: 3.5rem; padding: 1.4rem 0 3rem; border-top: 1px solid var(--line); font-family: ${LABEL}; font-size: 0.75rem; line-height: 2; color: var(--quiet); }
.strip { margin-block: 0; }
.tag[hidden], .hint[hidden] { display: none; }
.tools { position: relative; width: max-content; max-width: 100%; margin-top: 0.8rem; text-shadow: none; }
.tools summary, .tools button { box-sizing: border-box; margin: 0; padding: 0.45rem 0.7rem; background: var(--wash); border: 1px solid var(--line); color: var(--ink); font: inherit; letter-spacing: inherit; text-transform: inherit; text-align: start; cursor: pointer; }
.tools summary { list-style: none; }
.tools summary::-webkit-details-marker { display: none; }
.tools[open] summary { background: var(--leaf); border-color: var(--leaf); color: var(--ground); }
.tools summary:hover, .tools button:hover { border-color: var(--leaf); }
.tools summary:focus-visible, .tools button:focus-visible, .tools input:focus-visible { outline: 2px solid var(--leaf); outline-offset: 2px; }
.tools button[aria-pressed="true"] { border-inline-start: 0.4rem solid var(--leaf); }
.menu { display: flex; flex-direction: column; gap: 0.3rem; width: 13rem; max-width: 80vw; margin-top: 0.3rem; padding: 0.5rem; background: var(--ground); border: 1px solid var(--line); }
.menu input { box-sizing: border-box; width: 100%; margin: 0 0 0.2rem; padding: 0.45rem 0.6rem; background: var(--ground); border: 1px solid var(--line); color: var(--ink); font-family: Georgia, "Noto Nastaliq Urdu", serif; font-size: 1rem; letter-spacing: 0; text-transform: none; }
.finds { margin: 0; padding: 0; list-style: none; font-family: Georgia, "Noto Nastaliq Urdu", serif; font-size: 0.95rem; letter-spacing: 0; text-transform: none; line-height: 1.35; }
.finds li { margin: 0 0 0.35rem; color: var(--quiet); }
${GARDEN} {
${G} body { background: var(--ground); }
${G} body::before { content: ""; position: fixed; z-index: -2; inset: 0 0 auto; height: 100%; height: 100lvh; background: var(--ground) var(--poster) center / cover no-repeat; }
${G} canvas.garden { position: fixed; z-index: -1; inset: 0 0 auto; height: 100lvh; opacity: 0; transition: opacity 1.6s ease-out; }
${G}.g-on canvas.garden { opacity: 1; }
${G} .gate { min-height: 100vh; min-height: 100svh; background: none; overflow: visible; }
${G} .gate::after { content: ""; position: absolute; inset: auto auto 1.6rem 50%; width: 1px; height: 3.2rem; background: var(--leaf); transform-origin: top; animation: stem 2.6s ease-in-out infinite; }
${G} #recent { margin-top: 0; padding-top: 12vh; text-align: center; text-shadow: 0 0 0.9rem var(--halo); }
${G} .walk { max-width: none; margin-top: 0; padding-inline: 0; }
${G} .walk li { box-sizing: border-box; justify-content: flex-end; min-height: 94vh; min-height: 94svh; max-width: 30rem; margin-inline: auto; padding: 0 1.4rem 13vh; border: 0; text-shadow: 0 0 0.5rem var(--halo), 0 0 1.3rem var(--halo); background: linear-gradient(to bottom, transparent 36%, var(--veil) 64%, var(--veil) 86%, transparent); }
${G} .walk li > a { font-size: clamp(1.75rem, 1.3rem + 2vw, 2.7rem); line-height: 1.12; }
${G} .walk li > a.nastaliq { font-size: clamp(1.8rem, 1.4rem + 2vw, 2.7rem); line-height: 1.9; }
${G} .walk li > a.mixed { line-height: 1.7; }
${G} .excerpt { color: var(--ink); font-size: 1.05rem; }
${G} .walk time { margin-bottom: 0.7rem; }
${G}.g-on .walk li > * { transition: opacity 0.9s ease-out, transform 0.9s ease-out; }
${G}.g-on .walk li:not(.seen) > * { opacity: 0; transform: translateY(1.1rem); }
${G}.g-on .walk li.seen > .excerpt { transition-delay: 0.12s; }
${G} .verse { width: max-content; max-width: 100%; margin-block: 80vh 0; color: var(--ink); text-shadow: 0 0 1.4rem var(--halo), 0 0 0.3rem var(--halo); }
${G} .verse.nastaliq { font-size: min(1.6rem, 5.6vw); }
${G} .verse-by { width: max-content; max-width: 100%; margin-block: 0.2rem 1.6rem; color: var(--ink); text-shadow: 0 0 0.8rem var(--halo), 0 0 0.2rem var(--halo); }
${G} .verse ~ .all { margin-block-start: 0; }
${G} .all { max-width: none; margin-block: 80vh 0; padding-block: 0 0.8rem; border: 0; text-align: center; font-size: clamp(2rem, 1.3rem + 3.4vw, 4rem); line-height: 1.1; text-shadow: 0 0 1.4rem var(--halo), 0 0 0.3rem var(--halo); }
${G} .all a { text-decoration-thickness: 0.04em; }
${G} aside { max-width: none; padding-block: 1.6rem 0; background: linear-gradient(to bottom, transparent, var(--wash) 55%); text-align: center; text-shadow: 0 0 0.8rem var(--halo), 0 0 0.2rem var(--halo); }
${G} aside ul { justify-content: center; color: var(--ink); }
${G} footer { margin-top: 0; padding: 2rem 0 4.4rem; background: var(--wash); border: 0; text-align: center; color: var(--ink); text-shadow: 0 0 0.8rem var(--halo), 0 0 0.2rem var(--halo); }
${G} .tag { position: fixed; z-index: 3; inset: 0 auto auto 0; display: flex; flex-direction: column; gap: 0.1rem; padding: 0.45rem 0.7rem 0.5rem; background: var(--veil); border-bottom: 2px solid var(--leaf); font-size: 1rem; line-height: 1.3; text-decoration: none; white-space: nowrap; }
${G} .tag[hidden] { display: none; }
${G} .tag.near { padding: 0.2rem 0.5rem 0.25rem; border-bottom-width: 1px; font-size: 0.85rem; }
${G} body { touch-action: pan-y pinch-zoom; }
${G} .tools { position: fixed; z-index: 4; inset: auto 0.75rem 0.75rem auto; margin: 0; }
${G} .menu { position: absolute; inset: auto 0 100% auto; margin: 0 0 0.3rem; max-height: 70vh; overflow-y: auto; }
${G} .hint { position: fixed; z-index: 4; inset: auto 0.75rem 3.6rem 0.75rem; margin: 0; padding: 0.4rem 0.65rem; background: var(--wash); font-family: ${LABEL}; font-size: 0.7rem; line-height: 1.5; }
${G}.g-look body { cursor: grabbing; }
${G}.g-on main, ${G}.g-on footer, ${G}.g-on .top nav { transition: opacity 0.5s ease-out; }
${G}.g-on.g-roam main, ${G}.g-on.g-roam footer, ${G}.g-on.g-roam .top nav, ${G}.g-on.g-seek main, ${G}.g-on.g-seek footer { opacity: 0; pointer-events: none; }
${G}.g-roam body { overflow: hidden; touch-action: none; }
${G} .tag time { font-family: ${LABEL}; font-size: 0.62rem; letter-spacing: 0.1em; text-transform: uppercase; color: var(--warm); }
${G}.g-hot body { cursor: pointer; }
${G}.g-beds aside h2 { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
${G}.g-beds aside ul { display: block; height: 0; margin: 0; }
${G}.g-beds aside { padding: 0; background: none; }
${G}.g-beds footer { padding-top: 2.6rem; background: linear-gradient(to bottom, transparent, var(--wash) 50%); }
${G}.g-beds aside li { position: fixed; z-index: 1; inset: 0 auto auto 0; padding: 0.1rem 0.45rem 0.15rem; background: var(--wash); text-shadow: none; font-size: 0.74rem; letter-spacing: 0.12em; text-transform: uppercase; white-space: nowrap; }
${G}.g-beds aside li[hidden] { display: none; }
@media (min-width: 56rem) {
${G} .hint { inset: auto auto 0.9rem 0.75rem; max-width: 46%; }
${G} .tools { inset: 0.9rem max(1.25rem, 50% - 36rem) auto auto; }
${G} footer { padding-bottom: 1.6rem; }
${G} .menu { inset: 100% 0 auto auto; margin: 0.3rem 0 0; }
${G} .walk li { justify-content: center; min-height: 82vh; max-width: 27rem; padding: 0 1.4rem; background: radial-gradient(closest-side, var(--veil), transparent); }
${G} .walk li:nth-child(odd) { margin-inline: auto 7vw; }
${G} .walk li:nth-child(even) { margin-inline: 7vw auto; }
}
}
@keyframes stem { 0%, 100% { transform: scaleY(0.25); opacity: 0.4; } 50% { transform: scaleY(1); opacity: 1; } }
@media print { .top, canvas.garden, .tag { display: none; } .gate { min-height: 0; background: none; } }
`;
