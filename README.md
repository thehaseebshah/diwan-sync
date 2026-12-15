# Diwan for Obsidian

Install through BRAT with `thehaseebshah/diwan-independent` and select Latest. Enable Diwan, open its settings and connect to a compatible Diwan server. You need your own server URL and an authorized account. This repository contains the desktop and mobile plug-in only. Existing independent installations retain their connection. Disable other sync engines for the same vault.

Diwan checks for changes every minute while Obsidian is active. Use Sync now to recheck all files. In the command palette, search for Diwan to review conflicts, browse version history or recover recently deleted files. Diwan merges separate Markdown edits automatically. Small observed deletions propagate automatically. Review larger batches before approving them.

Settings sync is optional and can install code from other connected devices. Enable it only on trusted vaults. It includes portable Obsidian preferences, themes, snippets, hotkeys and compatible plug-ins. Device credentials and workspaces stay local.

## Build

Use Node.js 24. Run `npm ci` then `npm run build`. Files are written to `dist/Knowledge/.obsidian/plugins/diwan-independent/`. See LICENSE and the generated NOTICE.txt for GPLv3 and third-party credits, including Recent Files, Rozgo and jsdiff.
