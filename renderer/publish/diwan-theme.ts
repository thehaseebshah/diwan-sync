/** Obsidian reading surfaces, shared by Home, Notes and individual Published Notes. */
const DARK = `--paper:#1e1e1e;--ink:#dadada;--quiet:#a3a3a3;--rule:#303030;--tint:#242424;--wash:#181818;--band:#181818;--band-ink:#dadada;--green:#50cd2d;--link:#50cd2d;--visited:#50cd2d;--picked:#334b2d;--mark:#2c3829;--selected:#2b2b2b;color-scheme:dark;`;
export const DIWAN_CSS = `
:root { --paper:#fff;--ink:#222;--quiet:#666;--rule:#e4e4e4;--tint:#f5f5f5;--wash:#f6f6f6;--band:#f6f6f6;--band-ink:#222;--green:#26780f;--link:#26780f;--visited:#26780f;--picked:#cde8c5;--mark:#e6efdf;--selected:#e8e8e8; }
@media(prefers-color-scheme:dark) { :root:not([data-theme="light"]) { ${DARK} } }
:root[data-theme="dark"] { ${DARK} }
* { box-sizing:border-box; }
html { font-size:100%; }
body.diwan-site { margin:0; background:var(--paper); font-family:ui-sans-serif,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Inter,"Noto Nastaliq Urdu",sans-serif; line-height:1.65; }
.diwan-site .name,.diwan-site .strip,.diwan-site .page { max-width:none; margin:0; padding:0; }
.diwan-site .masthead { display:flex; align-items:stretch; margin:0; min-height:2.75rem; background:var(--wash); border-bottom:1px solid var(--rule); }
.diwan-site .band { display:flex; align-items:center; flex:0 0 16rem; padding:.7rem 1.1rem; border-inline-end:1px solid var(--rule); }
.diwan-site .name { font-size:.9375rem; font-weight:600; }
.diwan-site .masthead nav { flex:1; min-width:0; padding:.35rem .5rem 0; border:0; background:var(--wash); font:inherit; }
.diwan-site .masthead .strip { display:flex; height:100%; gap:.25rem; align-items:stretch; }
.diwan-site .masthead nav a { display:flex; align-items:center; gap:.6rem; min-width:8rem; padding:.5rem 1rem; border-radius:.45rem .45rem 0 0; color:var(--quiet); text-decoration:none; font-size:.875rem; }
.diwan-site .masthead nav a[aria-current="page"] { background:var(--paper); color:var(--ink); box-shadow:0 1px var(--paper); }
.diwan-site .masthead nav a:hover { background:var(--selected); color:var(--ink); }
.diwan-site .page { flex:1; display:flex; flex-direction:row; flex-wrap:nowrap; align-items:flex-start; gap:4rem; width:100%; max-width:74rem; margin-inline:auto; padding:2.75rem 2rem 0; }
.diwan-site main { flex:1; width:0; max-width:none; min-width:0; padding:0; }
.reading-content { width:100%; margin:0; padding:0 0 4rem; }
.diwan-site h1 { font-size:2rem; font-weight:700; letter-spacing:-.025em; margin:0 0 1.25rem; line-height:1.3; }
.diwan-site h2 { font-size:1.35rem; font-weight:650; color:var(--ink); }
.diwan-site h3 { font-size:1.125rem; }
.diwan-site .meta { font-family:inherit; font-size:.875rem; border:0; margin-top:-.5rem; margin-bottom:2rem; }
.diwan-site a { text-underline-offset:.18em; }
.diwan-site a:hover { background:transparent; }
.diwan-site aside { flex:0 0 15rem; width:15rem; position:sticky; top:2rem; margin-top:0; padding:0; border:0; background:none; font:inherit; font-size:.9375rem; line-height:1.65; }
.sidebar-section { margin-bottom:2rem; padding-bottom:1.75rem; border-bottom:1px solid var(--rule); }
.sidebar-section:last-child { border-bottom:0; padding-bottom:0; }
.diwan-site aside h2 { margin:0 0 .8rem; color:var(--ink); font-size:1rem; font-weight:650; }
.diwan-site aside p { margin:0; color:var(--quiet); }
.diwan-site aside ul { list-style:none; padding:0; margin:0; }
.diwan-site aside li { margin:0; }
.diwan-site aside a,.diwan-site aside a:visited { color:var(--quiet); text-decoration:none; }
.diwan-site aside a:hover { color:var(--link); text-decoration:underline; }
.topic-list { list-style:none; margin:0; padding:0; }
.topic-list li { display:flex; justify-content:space-between; align-items:baseline; gap:1rem; padding:.55rem 0; border-bottom:1px solid var(--rule); }
@media(min-width:44.001rem) {
  .diwan-site aside {
    max-height:calc(100dvh - 8rem);
    overflow-y:auto;
    overscroll-behavior-y:contain;
    padding-inline:.25rem .75rem;
  }
}
.topic-list a { flex:1; }
.folder-count { color:var(--quiet); font-size:.875rem; font-variant-numeric:tabular-nums; }
.sidebar-links li a { display:inline-block; padding:.3rem 0; }
.diwan-site .rows { list-style:none; padding:0; margin:0 0 1.75rem; }
.diwan-site .rows li { display:flex; justify-content:space-between; gap:1rem; padding:.55rem 0; border-bottom:1px solid var(--rule); margin:0; }
.diwan-site .rows a { font-size:1rem; }
.diwan-site .rows time,.diwan-site .latest time { font-family:inherit; font-size:.875rem; font-variant-numeric:tabular-nums; color:var(--quiet); white-space:nowrap; }
.diwan-site .contents { display:none; }
.diwan-site .intro { color:var(--quiet); max-width:60ch; }

.diwan-site #recent { margin:2rem 0 .75rem; font-size:1.125rem; }
.diwan-site .latest { list-style:none; padding:0; margin:0; }
.diwan-site .latest li { margin:0; padding:1rem 0; border-bottom:1px solid var(--rule); }
.note-row { display:flex; align-items:baseline; justify-content:space-between; gap:.5rem 1rem; }
.note-row a { color:var(--ink); font-size:1rem; font-weight:600; text-decoration:none; }
.note-row a:visited { color:var(--ink); }
.note-row a:hover { color:var(--link); }
.diwan-site .excerpt { margin:.4rem 0 0; color:var(--quiet); font-size:.9375rem; }
.diwan-site .nastaliq,.diwan-site .mixed { font-family:"Noto Nastaliq Urdu",ui-sans-serif,sans-serif; letter-spacing:normal; }
.diwan-site .nastaliq { line-height:2.3; }
.diwan-site .mixed { line-height:2.1; }
.diwan-site footer { display:flex; justify-content:space-between; align-items:center; gap:1rem; margin:0; padding:.4rem 1rem; border-top:1px solid var(--rule); background:var(--wash); color:var(--quiet); font:inherit; font-size:.875rem; }
.diwan-site footer .strip { display:flex; flex-wrap:wrap; gap:.6rem; }
.diwan-site footer a { color:var(--quiet); text-decoration:none; }
.diwan-site footer a:hover { color:var(--link); }
.skip-link { position:absolute; top:-5rem; z-index:10; padding:.5rem 1rem; background:var(--paper); }
.skip-link:focus { top:.5rem; }
.site-search { position:relative; width:18rem; max-width:100%; margin:.4rem 1rem; align-self:center; }
.site-search input { width:100%; padding:.45rem .75rem; border:1px solid var(--rule); border-radius:.35rem; background:var(--paper); color:var(--ink); font:inherit; font-size:.9375rem; }
.site-search input::placeholder { color:var(--quiet); }
.search-results { position:absolute; z-index:20; top:calc(100% + .5rem); right:0; width:26rem; max-width:calc(100vw - 2rem); max-height:65vh; overflow:auto; border:1px solid var(--rule); border-radius:.35rem; background:var(--paper); box-shadow:0 .5rem 1.5rem #0003; }
.search-results[hidden] { display:none; }
.search-results .search-status { padding:.75rem 1rem; margin:0; color:var(--quiet); font-size:.875rem; }
.search-results ul { list-style:none; padding:0; margin:0; }
.search-results li { margin:0; border-top:1px solid var(--rule); }
.search-results a { display:block; padding:.75rem 1rem; text-decoration:none; }
.search-results a:hover,.search-results a:focus { background:var(--tint); }
.search-results strong { display:block; color:var(--ink); font-size:.9375rem; }
.search-results span { display:block; color:var(--quiet); font-size:.875rem; margin-top:.25rem; }
.visually-hidden { position:absolute; width:1px; height:1px; padding:0; margin:-1px; overflow:hidden; clip-path:inset(50%); white-space:nowrap; }
:focus-visible { outline:2px solid var(--green); outline-offset:3px; }
@media(max-width:60rem) { .diwan-site .page { gap:2.5rem; padding-inline:1.75rem; } .diwan-site aside { flex-basis:13rem; width:13rem; } .note-row { flex-wrap:wrap; } }
@media(max-width:44rem) {
 .diwan-site .masthead { flex-wrap:wrap; }
 .diwan-site .band { flex-basis:100%; border:0; padding:.75rem 1rem .25rem; }
 .diwan-site .masthead nav { padding-inline:.75rem; }
 .site-search { width:100%; margin:.75rem 1rem; }
 .search-results { width:100%; max-width:100%; }
 .diwan-site .masthead nav a { min-width:7rem; }
 .diwan-site .page { flex-direction:column; gap:0; padding:1.75rem 1.25rem 0; }
 .diwan-site main { width:100%; }
 .reading-content { padding-bottom:2rem; }
 .diwan-site h1 { font-size:1.8rem; }
 .diwan-site aside { position:static; width:100%; flex:auto; margin:0; padding:1.5rem 0 0; border-top:1px solid var(--rule); }
 .diwan-site .rows li,.note-row { flex-direction:column; gap:.15rem; }
 .diwan-site footer { align-items:flex-start; }
}
@media print { .diwan-site .masthead,.diwan-site aside,.diwan-site footer,.skip-link { display:none; } .diwan-site .page { display:block; } .diwan-site main { width:100%; } .reading-content { padding:0; } }

.diwan-site .masthead { justify-content:space-between; min-height:4rem; }
.diwan-site .band { border:0; flex:0 1 auto; }
.diwan-site .name a { display:inline-flex; align-items:center; gap:.7rem; }
.diwan-site .name img { object-fit:contain; }
.diwan-site .masthead nav { flex:1; padding:0; }
.diwan-site .masthead nav a { min-width:0; border-radius:0; }
.diwan-site .masthead nav a[aria-current="page"] { background:none; box-shadow:none; text-decoration:underline; }
.home-intro { display:flex; align-items:center; gap:2rem; padding:clamp(2rem, 7vw, 6rem) 0; }
.home-intro h1 { font-size:clamp(2rem, 4vw, 3.4rem); margin-bottom:1rem; }
.home-intro .intro { font-size:1.125rem; margin-bottom:0; }
.intro-portrait { flex:none; width:clamp(5rem, 13vw, 10rem); aspect-ratio:1; object-fit:cover; border-radius:50%; }
.home-group { margin-bottom:3.5rem; }
.diwan-site .home-group h2 { margin-top:0; padding-bottom:.9rem; border-bottom:1px solid var(--rule); }
.home-cards { display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:1.75rem; }
.home-card { min-width:0; padding:.8rem 0 1rem; }
.diwan-site .home-card h3 { margin:.25rem 0 .5rem; }
.home-card img { width:100%; aspect-ratio:16/10; object-fit:cover; padding:0; border:0; border-radius:.4rem; }
.home-card .card-topic { margin:0; color:var(--link); font-size:.875rem; }
.home-card time { display:block; margin-top:.6rem; color:var(--quiet); font-size:.875rem; }
.file-tree ul,.note-outline ul { list-style:none; padding-inline-start:1rem; }
.file-tree > ul { padding-inline-start:0; }
.file-tree li { margin-block:.5rem; }
.file-tree ul ul { margin:.45rem 0 1rem; padding-inline-start:1.25rem; border-inline-start:1px solid var(--rule); }
.tree-folder { font-weight:650; }
.note-outline summary,.note-graph summary { cursor:pointer; font-weight:600; }
.note-outline { margin-bottom:1.5rem; padding:.75rem 1rem; background:var(--tint); border-radius:.4rem; }
.note-outline .level-3,.note-outline .level-4,.note-outline .level-5,.note-outline .level-6 { margin-inline-start:1rem; }
.note-embed { margin:1rem 0; padding:1rem 1.2rem; border-inline-start:3px solid var(--rule); background:var(--tint); }
.embed-source { font-size:.875rem; }
.pdf-embed { display:block; width:100%; height:min(70vh, 43rem); border:1px solid var(--rule); }
.mermaid-frame { width:100%; border:0; }
.mermaid-loading { position:absolute; visibility:hidden; pointer-events:none; }
.note-graph canvas { width:100%; height:clamp(15rem, 40vw, 30rem); background:var(--tint); border:1px solid var(--rule); border-radius:.4rem; }
.local-graph canvas { height:12rem; }
.local-graph .graph-links { columns:auto; margin-top:.5rem; }
.graph-target { cursor:pointer; }
.graph-links { columns:2 13rem; }
.diwan-site .link-preview { position:fixed; inset:auto 1rem 1rem auto; z-index:30; width:min(24rem, calc(100% - 2rem)); margin:0; padding:1rem; background:var(--tint); border:1px solid var(--rule); border-radius:.4rem; pointer-events:none; }
.link-preview[hidden] { display:none; }
@media(max-width:44rem) {
  .home-cards { grid-template-columns:1fr; gap:.5rem; }
  .home-intro { padding-top:1rem; gap:1rem; }
  .diwan-site .masthead nav { display:flex; justify-content:flex-end; }
}
`;
