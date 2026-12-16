/** One cacheable search asset, built exclusively from already-Published Note bodies. */
export function searchScript(notes: { address: string; title: string; html: string; links?: string[] }[]): string {
  const text = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, " ").trim();
  const data = JSON.stringify(notes.map((n) => ({ url: n.address, title: n.title, text: text(n.html), links: n.links ?? [] }))).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
  return `(() => {\nconst notes = ${data};\n` + SEARCH_RUNTIME + DISCOVERY_RUNTIME + "\n})();\n";
}

const SEARCH_RUNTIME = `
const input = document.getElementById('site-search');
const results = document.getElementById('search-results');
if (!input || !results) return;
const fold = s => s.normalize('NFKC').toLowerCase();
const indexed = notes.map(n => ({...n, titleKey: fold(n.title), key: fold(n.title + ' ' + n.text)}));
const close = () => { results.hidden = true; input.setAttribute('aria-expanded', 'false'); };
function search() {
  const query = fold(input.value.trim());
  results.replaceChildren();
  if (!query) { close(); return; }
  const words = query.split(/\\s+/);
  const found = indexed.filter(n => words.every(word => n.key.includes(word))).sort((a,b) => Number(b.titleKey.includes(query)) - Number(a.titleKey.includes(query)));
  const status = document.createElement('p');
  status.className = 'search-status';
  status.textContent = found.length ? (found.length > 10 ? 'Showing 10 of ' + found.length + ' notes' : found.length + (found.length === 1 ? ' note' : ' notes')) : 'No notes found.';
  results.append(status);
  const list = document.createElement('ul');
  for (const note of found.slice(0,10)) {
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.href = note.url;
    const title = document.createElement('strong'); title.textContent = note.title; title.dir = 'auto';
    const snippet = document.createElement('span'); snippet.dir = 'auto';
    const at = fold(note.text).indexOf(words[0]);
    const start = Math.max(0, at - 45);
    snippet.textContent = (start ? '…' : '') + note.text.slice(start,start+150) + (note.text.length>start+150 ? '…' : '');
    a.append(title,snippet); li.append(a); list.append(li);
  }
  results.append(list); results.hidden = false; input.setAttribute('aria-expanded','true');
}
input.addEventListener('input', search);
input.addEventListener('focus', () => { if (input.value.trim()) search(); });
input.addEventListener('keydown', event => {
  if (event.key === 'Escape') { input.value = ''; close(); }
  if (event.key === 'ArrowDown' && !results.hidden) { event.preventDefault(); results.querySelector('a')?.focus(); }
});
document.addEventListener('pointerdown', event => { if (!input.closest('.site-search').contains(event.target)) close(); });
`;

const DISCOVERY_RUNTIME = `
const byUrl = new Map(notes.map(note => [note.url, note]));
const preview = document.createElement('aside');
preview.className = 'link-preview';
preview.hidden = true;
preview.setAttribute('role', 'tooltip');
preview.id = 'link-preview';
document.body.append(preview);
for (const link of document.querySelectorAll('main a[href]')) {
  const url = new URL(link.href, location.href);
  const note = url.origin === location.origin && byUrl.get(url.pathname);
  if (!note || !note.text || url.pathname === location.pathname) continue;
  function show() {
    if (!link.matches(':focus-visible') && !matchMedia('(hover: hover)').matches) return;
    const title = document.createElement('strong');
    title.textContent = note.title;
    const excerpt = document.createElement('p');
    excerpt.textContent = note.text.slice(0, 200) + (note.text.length > 200 ? '…' : '');
    preview.replaceChildren(title, excerpt);
    preview.dir = 'auto';
    preview.hidden = false;
    link.setAttribute('aria-describedby', preview.id);
  }
  function hide() {
    preview.hidden = true;
    link.removeAttribute('aria-describedby');
  }
  link.addEventListener('pointerenter', show);
  link.addEventListener('pointerleave', hide);
  link.addEventListener('focus', show);
  link.addEventListener('blur', hide);
  link.addEventListener('keydown', event => { if (event.key === 'Escape') hide(); });
}

for (const container of document.querySelectorAll('[data-graph]')) {
  const root = container.dataset.graph;
  const selected = root
    ? notes.filter(n => n.url === root || n.links.includes(root) || byUrl.get(root)?.links.includes(n.url))
    : notes;
  const canvas = container.querySelector('canvas');
  const list = container.querySelector('.graph-links');
  const points = new Map();
  for (const note of selected) {
    const item = document.createElement('li');
    const link = document.createElement('a');
    link.href = note.url;
    link.textContent = note.title;
    link.dir = 'auto';
    item.append(link);
    list.append(item);
    link.addEventListener('focus', () => draw(note.url));
    link.addEventListener('blur', () => draw());
  }
  function draw(active) {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    const ratio = Math.min(devicePixelRatio || 1, 2);
    canvas.width = w * ratio; canvas.height = h * ratio;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(ratio, ratio);
    const colors = getComputedStyle(container);
    const others = selected.filter(note => note.url !== root);
    points.clear();
    others.forEach((note, i) => {
      const angle = i * 2 * Math.PI / others.length - Math.PI / 2;
      const radial = root ? 1 : 0.65 + (i % 3) * 0.16;
      points.set(note.url, [w / 2 + Math.cos(angle) * (w / 2 - 22) * radial, h / 2 + Math.sin(angle) * (h / 2 - 22) * radial]);
    });
    if (root) points.set(root, [w / 2, h / 2]);
    for (const note of selected) {
      const point = points.get(note.url);
      if (!point) continue;
      for (const target of note.links) {
        const to = points.get(target);
        if (!to) continue;
        ctx.strokeStyle = colors.getPropertyValue(active === note.url || active === target ? '--link' : '--quiet');
        ctx.globalAlpha = active === note.url || active === target ? 1 : 0.28;
        ctx.beginPath(); ctx.moveTo(...point); ctx.lineTo(...to); ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    for (const [url, point] of points) {
      ctx.fillStyle = colors.getPropertyValue(url === root || url === active ? '--link' : '--quiet');
      ctx.beginPath(); ctx.arc(...point, url === root || url === active ? 7 : 4, 0, Math.PI * 2); ctx.fill();
    }
  }
  function target(event) {
    const x = event.offsetX, y = event.offsetY;
    return [...points].find(([, point]) => Math.hypot(x - point[0], y - point[1]) < 11)?.[0];
  }
  canvas.addEventListener('pointermove', event => {
    const url = target(event);
    canvas.title = byUrl.get(url)?.title ?? '';
    canvas.classList.toggle('graph-target', Boolean(url));
    draw(url);
  });
  canvas.addEventListener('pointerleave', () => draw());
  canvas.addEventListener('click', event => {
    const url = target(event);
    if (url) location.assign(url);
  });
  new ResizeObserver(() => draw()).observe(canvas);
}

for (const code of document.querySelectorAll('.diagram-source > code')) {
  const frame = document.createElement('iframe');
  frame.className = 'mermaid-frame';
  frame.title = 'Mermaid diagram';
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.height = '1';
  frame.classList.add('mermaid-loading');
  const source = code.textContent;
  const onMessage = event => {
    if (event.source !== frame.contentWindow) return;
    if (event.data === 'diagram-ready') {
      frame.contentWindow.postMessage({ source, dark: getComputedStyle(document.documentElement).colorScheme === 'dark' }, '*');
    } else if (typeof event.data?.height === 'number') {
      frame.height = String(Math.min(1600, Math.max(80, Number(event.data.height) || 80)));
      code.parentElement.hidden = true;
      frame.classList.remove('mermaid-loading');
      window.removeEventListener('message', onMessage);
    } else if (event.data === 'diagram-error') {
      frame.remove();
      window.removeEventListener('message', onMessage);
    }
  };
  window.addEventListener('message', onMessage);
  frame.src = '/_diwan/diagram/';
  code.parentElement.after(frame);
}
`;
