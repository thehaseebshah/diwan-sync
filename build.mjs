import { build } from "esbuild";
import { readFile } from "node:fs/promises";

const manifest = JSON.parse(await readFile("manifest.json", "utf8"));
const notices = await Promise.all(
  [
    "node_modules/diff/LICENSE",
    "node_modules/@sindresorhus/slugify/license",
    "node_modules/@sindresorhus/transliterate/license",
    "node_modules/@sindresorhus/transliterate/node_modules/escape-string-regexp/license",
    "node_modules/argparse/LICENSE",
    "node_modules/entities/LICENSE",
    "node_modules/escape-string-regexp/license",
    "node_modules/linkify-it/LICENSE",
    "node_modules/lodash.deburr/LICENSE",
    "node_modules/markdown-it/LICENSE",
    "node_modules/markdown-it-footnote/LICENSE",
    "node_modules/mdurl/LICENSE",
    "node_modules/punycode.js/LICENSE-MIT.txt",
    "node_modules/uc.micro/LICENSE.txt",

    "vendor/recent-files/LICENSE",
    "vendor/rozgo-editor/LICENSE",
    "vendor/diwan-adapters-LICENSE",
  ].map((p) => readFile(p, "utf8")),
);
// Obsidian distributes only the bundle, stylesheet and manifest.
const credits = [
  "Diwan " + manifest.version + " | GPL-3.0",
  "Recent Files 1.7.9 by Tony Grosinger, adapted for Diwan",
  "Rozgo date resolver e4b03e4",
  "Diwan desktop integrations adapted from the LiveSync fork",
  ...notices,
].join("\n\n").replace(/\r\n?|[\u2028\u2029]/g, "\n");

await build({
  entryPoints: ["plugin.ts"],
  outfile: "main.js",
  bundle: true,
  define: { DIWAN_ORIGIN: '""' },
  external: ["obsidian", "node:https"],
  format: "cjs",
  target: "es2022",
  footer: { js: credits.split("\n").map(line => "// " + line).join("\n") },
});
