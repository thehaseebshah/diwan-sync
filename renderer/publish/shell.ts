/** Shared public reading shell. Inputs are escaped HTML from the site builder. */
export function siteShell(p: {
  theme: string; title: string; siteTitle: string; searchLabel?: string;
  description?: string; nav: string[]; foot: string[]; aside: string; body: string; home?: boolean;
}): string {
  const label = (p.searchLabel || "Search notes").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
  return `<!doctype html>
<html lang="en"${p.theme}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${p.title}</title>
${p.description ? `<meta name="description" content="${p.description}">` : ""}
<link rel="stylesheet" href="/site.css">
<script src="/search.js" defer></script>
<link rel="alternate" type="application/atom+xml" title="${p.siteTitle}" href="/feed.xml">
${p.home ? "" : '<script src="/site.js"></script>'}
</head>
<body class="diwan-site${p.home ? " diwan-home" : ""}">
<a class="skip-link" href="#reading-pane">Skip to content</a>
<header class="masthead">
<div class="band"><p class="name" dir="auto"><a href="/" aria-label="Home"><img src="/favicon.ico" alt="" width="24" height="24">${p.siteTitle}</a></p></div>
${p.nav.length ? `<nav aria-label="Site"><div class="strip">${p.nav.join("")}</div></nav>` : ""}
<div class="site-search"><label class="visually-hidden" for="site-search">${label}</label><input id="site-search" type="search" placeholder="${label}…" autocomplete="off" aria-controls="search-results" aria-expanded="false"><div id="search-results" class="search-results" hidden aria-live="polite"></div></div>
</header>
<div class="page">
<main id="reading-pane" tabindex="-1"><div class="reading-content">${p.body}</div></main>
${p.aside}
</div>
${p.foot.length ? `<footer><p class="strip">${p.foot.join(' <span aria-hidden="true">·</span> ')}</p></footer>` : ""}
</body>
</html>
`;
}
