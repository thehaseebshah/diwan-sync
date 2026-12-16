/** Heading navigation and section embeds derive from the same safe rendered HTML. */
const heading = /<h([1-6])[^>]* id="([^"]+)"[^>]*>([\s\S]*?)<\/h\1>/g;

export function outline(html: string): string {
  const ownBody = html.replace(/<div class="note-embed">[\s\S]*?<\/div>/g, "");
  const headings = [...ownBody.matchAll(heading)].filter((h) => !h[2]!.startsWith("embed-"));
  if (!headings.length) return "";
  return `<details class="note-outline"><summary>On this page</summary><ul>${headings.map((h) =>
    `<li class="level-${h[1]}"><a href="#${h[2]}">${h[3]!.replace(/<[^>]*>/g, "")}</a></li>`).join("")}</ul></details>`;
}

export function section(html: string, id: string): string | null {
  const headings = [...html.matchAll(heading)];
  const start = headings.findIndex((h) => h[2] === id);
  if (start < 0) return null;
  const selected = headings[start]!;
  const next = headings.slice(start + 1).find((h) => Number(h[1]) <= Number(selected[1]));
  return html.slice(selected.index, next?.index ?? html.length);
}
