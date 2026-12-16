/// <reference path="./footnote.d.ts" />
/**
 * A Note as a page. Runs on Devices, not the Worker, because of its 10 ms CPU limit.
 *
 * The public must never learn what isn't published, so a link only becomes a link
 * when the resolver says its target is public. Everything else is plain text or
 * nothing, and raw HTML never passes through.
 */
import slugify from "@sindresorhus/slugify";
import MarkdownIt from "markdown-it";
import footnote from "markdown-it-footnote";
import { noteBody } from "./address.ts";

export type Resolved = { kind: "note"; address: string } | { kind: "file"; address: string; type: string; path: string };

/** What a link's target is, if it's public. Null for anything that isn't. */
export type Resolver = (target: string) => Resolved | null;

export interface RenderedNote {
  html: string;
  /** Vault paths of the Attachments this page shows or links to. */
  files: string[];
}

const escapeHtml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const isExternal = (href: string) => /^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith("//");
/** Nastaliq needs tall lines: a whole block's worth if it's mostly Urdu, some if it holds a little. */
export function urduClass(text: string): string | null {
  const letters = text.match(/\p{L}/gu)?.length ?? 0;
  const urdu = text.match(/\p{Script=Arabic}/gu)?.filter((c) => /\p{L}/u.test(c)).length ?? 0;
  if (urdu === 0) return null;
  return urdu * 2 >= letters ? "nastaliq" : "mixed";
}

const baseName = (target: string) => target.split("/").pop()!.replace(/\.md$/i, "");

/** Obsidian comments are notes to self. They go before anything else, except inside code. */
function stripComments(text: string): string {
  const parts = text.split(/(^(?:```|~~~)[^\n]*\n[\s\S]*?^(?:```|~~~)[ \t]*$|`[^`\n]*`)/m);
  return parts.map((part, i) => (i % 2 === 1 ? part : part.replace(/%%[\s\S]*?%%\r?\n?/g, (match) => (/[\r\n]$/.test(match) && match.includes("\n") && /^%%\s*\n/.test(match) ? "" : match.replace(/%%[\s\S]*?%%/, ""))))).join("");
}

interface Env {
  resolve: Resolver;
  files: Set<string>;
  headings: Map<string, number>;
  docId?: string;
  prefix?: string;
  resolveDrawing?: (target: string) => Resolved | null;
  embedNote?: (address: string, fragment: string) => RenderedNote | null;
}

function linkFor(target: string, label: string, env: Env): string {
  const [name, heading] = target.split("#");
  const found = name ? env.resolve(name.trim().replace(/\.md$/i, "")) : null;
  if (!found) return escapeHtml(label);
  if (found.kind === "file") {
    env.files.add(found.path);
    return `<a href="${escapeHtml(found.address)}">${escapeHtml(label)}</a>`;
  }
  const anchor = heading ? `#${slugify(heading)}` : "";
  return `<a href="${escapeHtml(found.address)}${anchor}">${escapeHtml(label)}</a>`;
}

function embedFor(target: string, size: string | undefined, alt: string, env: Env): string {
  const [name, fragment = ""] = target.split("#");
  const found = env.resolveDrawing?.(name!.trim()) ?? env.resolve(name!.trim().replace(/\.md$/i, ""));
  if (!found) return "";
  if (found.kind === "note") {
    const link = `<a href="${escapeHtml(found.address + (fragment ? "#" + slugify(fragment) : ""))}">${escapeHtml(baseName(name!))}</a>`;
    const note = env.embedNote?.(found.address, fragment);
    if (!note) return link;
    note.files.forEach((file) => env.files.add(file));
    return `<div class="note-embed"><p class="embed-source">${link}</p>${note.html}</div>`;
  }
  env.files.add(found.path);
  const src = escapeHtml(found.address);
  if (found.type.startsWith("image/")) {
    const width = size && /^\d+$/.test(size) ? ` width="${size}"` : "";
    return `<img src="${src}" alt="${escapeHtml(alt)}" loading="lazy"${width}>`;
  }
  if (found.type === "application/pdf") return `<iframe class="pdf-embed" title="${escapeHtml(alt)}" src="${src}?inline=1" loading="lazy"></iframe><a href="${src}">Open ${escapeHtml(alt)}</a>`;
  if (found.type.startsWith("audio/")) return `<audio controls preload="none" src="${src}"></audio>`;
  if (found.type.startsWith("video/")) return `<video controls preload="none" src="${src}"></video>`;
  return `<a href="${src}">${escapeHtml(baseName(target))}</a>`;
}

function createRenderer() {
  const md = new MarkdownIt({ html: false, linkify: true, breaks: true }).use(footnote);
  const fence = md.renderer.rules.fence!;
  md.renderer.rules.fence = (tokens, i, options, env, self) => {
    const token = tokens[i]!;
    if (token.info.trim() !== "mermaid") return fence(tokens, i, options, env, self);
    return `<pre class="diagram-source"><code>${escapeHtml(token.content)}</code></pre>\n`;
  };

  // [[links]] and ![[embeds]]
  md.inline.ruler.before("link", "wikilink", (state, silent) => {
    const start = state.pos;
    const bang = state.src.charCodeAt(start) === 0x21;
    const open = bang ? start + 1 : start;
    if (state.src.slice(open, open + 2) !== "[[") return false;
    const close = state.src.indexOf("]]", open + 2);
    if (close < 0) return false;
    const inner = state.src.slice(open + 2, close);
    if (inner.includes("\n")) return false;
    if (!silent) {
      const bar = inner.indexOf("|");
      const target = bar >= 0 ? inner.slice(0, bar) : inner;
      const alias = bar >= 0 ? inner.slice(bar + 1) : undefined;
      const env = state.env as unknown as Env;
      const token = state.push("html_inline", "", 0);
      if (bang) token.content = embedFor(target, alias, baseName(target), env);
      else token.content = linkFor(target, alias ?? baseName(target.split("#")[0]!), env);
    }
    state.pos = close + 2;
    return true;
  });

  // ==highlight==
  md.inline.ruler.before("emphasis", "highlight", (state, silent) => {
    const start = state.pos;
    if (state.src.slice(start, start + 2) !== "==") return false;
    const close = state.src.indexOf("==", start + 2);
    if (close <= start + 2 || state.src.slice(start + 2, close).includes("\n")) return false;
    if (!silent) {
      const max = state.posMax;
      state.push("mark_open", "mark", 1);
      state.pos = start + 2;
      state.posMax = close;
      state.md.inline.tokenize(state);
      state.posMax = max;
      state.push("mark_close", "mark", -1);
    }
    state.pos = close + 2;
    return true;
  });

  // A link or image pointing into the Vault is only kept if its target is public.
  md.core.ruler.after("inline", "vault-links", (state) => {
    const env = state.env as unknown as Env;
    for (const block of state.tokens) {
      if (block.type !== "inline" || !block.children) continue;
      const children = block.children;
      for (let i = 0; i < children.length; i++) {
        const token = children[i]!;
        if (token.type === "image") {
          const src = String(token.attrGet("src") ?? "");
          if (isExternal(src)) continue;
          token.type = "html_inline";
          token.tag = "";
          token.content = embedFor(safeDecode(src), undefined, token.content, env);
          token.attrs = null;
          token.children = null;
        } else if (token.type === "link_open") {
          const href = String(token.attrGet("href") ?? "");
          if (isExternal(href) || href.startsWith("#")) continue;
          const close = children.findIndex((c, at) => at > i && c.type === "link_close");
          const label = children.slice(i + 1, close).map((c) => c.content).join("");
          const replacement = new state.Token("html_inline", "", 0);
          replacement.content = linkFor(safeDecode(href), label, env);
          children.splice(i, close - i + 1, replacement);
        }
      }
    }
  });

  // Tasks, callouts, ids and direction.
  md.core.ruler.push("page-marks", (state) => {
    const env = state.env as unknown as Env;
    const tokens = state.tokens;
    for (let i = 0; i < tokens.length; i++) {
      if (tokens[i]?.type === "paragraph_open" && tokens[i + 2]?.type === "paragraph_close") {
        const children = tokens[i + 1]?.children;
        const content = children?.length === 1 ? children[0]?.content : undefined;
        if (content && /^<(div class="note-embed"|iframe class="pdf-embed")/.test(content)) {
          const block = new state.Token("html_block", "", 0);
          block.content = content + "\n";
          tokens.splice(i, 3, block);
        }
      }
      const token = tokens[i]!;
      if (token.type === "paragraph_open" || token.type === "heading_open" || token.type === "list_item_open" || token.type === "th_open" || token.type === "td_open") {
        token.attrSet("dir", "auto");
        const inline = token.type === "list_item_open" ? tokens[i + 2] : tokens[i + 1];
        const urdu = inline?.type === "inline" ? urduClass(inline.content) : null;
        if (urdu) token.attrJoin("class", urdu);
      }
      if (token.type === "heading_open") {
        const text = tokens[i + 1]?.children?.map((c) => c.content).join("") ?? "";
        const base = slugify(text) || "section";
        const seen = env.headings.get(base) ?? 0;
        env.headings.set(base, seen + 1);
        token.attrSet("id", (env.prefix ?? "") + (seen === 0 ? base : `${base}-${seen}`));
      }
      if (token.type === "list_item_open" && tokens[i + 1]?.type === "paragraph_open") {
        // A tight list's paragraph isn't printed, so the item is what carries the text.
        const inline = tokens[i + 2];
        const first = inline?.children?.[0];
        const match = first?.type === "text" ? /^\[( |x|X)\]\s+/.exec(first.content) : null;
        if (match && inline && first) {
          first.content = first.content.slice(match[0].length);
          const box = new state.Token("html_inline", "", 0);
          box.content = `<input type="checkbox" disabled${match[1] === " " ? "" : " checked"}> `;
          inline.children!.unshift(box);
          token.attrJoin("class", "task");
        }
      }
      if (token.type === "blockquote_open" && tokens[i + 1]?.type === "paragraph_open") {
        const inline = tokens[i + 2];
        const first = inline?.children?.[0];
        const match = first?.type === "text" ? /^\[!([a-zA-Z-]+)\][+-]?\s*(.*)$/.exec(first.content) : null;
        if (match && inline && first) {
          token.attrSet("class", `callout callout-${slugify(match[1]!)}`);
          const title = match[2] || match[1]!.charAt(0).toUpperCase() + match[1]!.slice(1);
          first.content = "";
          const heading = new state.Token("html_inline", "", 0);
          heading.content = `<strong class="callout-title">${escapeHtml(title)}</strong>`;
          inline.children!.unshift(heading);
        }
      }
    }
  });

  return md;
}

const safeDecode = (href: string) => {
  try {
    return decodeURI(href);
  } catch {
    return href;
  }
};

const renderer = createRenderer();

export function renderNote(text: string, resolve: Resolver, options: Pick<Env, "embedNote" | "prefix" | "resolveDrawing"> = {}): RenderedNote {
  const env: Env = { resolve, files: new Set(), headings: new Map(), ...options, docId: options.prefix };
  const html = renderer.render(stripComments(noteBody(text)).replace(/^\s*\n/, ""), env as never);
  return { html, files: [...env.files] };
}
