import { build } from "esbuild";
import { mkdir, cp, copyFile, readFile, writeFile } from "node:fs/promises";
const plugin = "dist/Knowledge/.obsidian/plugins/diwan-independent";
await mkdir(plugin, { recursive: true });
const manifest = JSON.parse(await readFile("manifest.json", "utf8"));
const tag = process.env.DIWAN_RELEASE_TAG;
if (tag !== undefined) {
  if (!/^independent-v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(tag))
    throw Error("Invalid independent release tag");
  manifest.version = tag.slice("independent-v".length);
}
await writeFile(
  plugin + "/manifest.json",
  JSON.stringify(manifest, null, 2) + "\n",
);
await copyFile("styles.css", plugin + "/styles.css");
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
await writeFile(
  plugin + "/NOTICE.txt",
  [
    "Diwan independent Obsidian plugin " +
      manifest.version +
      " | GPL-3.0\nRecent Files 1.7.9 by Tony Grosinger, adapted for Diwan\nRozgo date resolver e4b03e4\nDiwan desktop integrations adapted from the LiveSync fork",
    ...notices,
  ].join("\n\n"),
);

const pluginOnly = process.argv.includes("--plugin-only");
if (!pluginOnly) await cp("site", "dist/site", { recursive: true });
for (const [input, outfile] of [
  ["web", "dist/site/web.js"],
  ["worker", "dist/worker.js"],
  ["plugin", plugin + "/main.js"],
]) {
  if (pluginOnly && input !== "plugin") continue;
  await build({
    entryPoints: [input + ".ts"],
    outfile,
    bundle: true,
    nodePaths: [process.cwd() + "/node_modules"],
    alias: { "@diwan/core": process.cwd() + "/../../packages/core/src" },
    define: { DIWAN_ORIGIN: JSON.stringify(process.env.DIWAN_ORIGIN ?? "") },
    external: ["obsidian"],
    format: input === "plugin" ? "cjs" : "esm",
    target: "es2022",
  });
}
if (pluginOnly) process.exit(0);
await copyFile(
  "../../packages/web/icons/notebook.ico",
  "dist/site/notebook.ico",
);
await mkdir("dist/site/fonts", { recursive: true });
for (const weight of [400, 600]) {
  await copyFile(
    `node_modules/@fontsource/noto-nastaliq-urdu/files/noto-nastaliq-urdu-arabic-${weight}-normal.woff2`,
    `dist/site/fonts/nastaliq-${weight}.woff2`,
  );
}
await cp("../../packages/web/site-diagram", "dist/site/site/diagram", {
  recursive: true,
});
await copyFile(
  "node_modules/mermaid/dist/mermaid.min.js",
  "dist/site/site/diagram/mermaid.js",
);
await copyFile(
  "../../packages/web/icons/site.ico",
  "dist/site/site/favicon.ico",
);
await copyFile(
  "../../packages/web/icons/site-180.png",
  "dist/site/site/apple-touch-icon.png",
);

// Preserve notices alongside the distributed font and diagram assets.
for (const [pkg, target] of [
  ["@fontsource/noto-nastaliq-urdu", "fonts/OFL.txt"],
  ["mermaid", "site/diagram/mermaid-license.txt"],
]) {
  await copyFile("node_modules/" + pkg + "/LICENSE", "dist/site/" + target);
}
