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
