# Contributing to Diwan

This repository contains the desktop and mobile Obsidian plugin. Use a disposable vault with sample notes for development. Never attach private notes, device tokens, plugin data files or full sync logs to an issue.

## Report a problem

Include your operating system, Obsidian and Diwan versions, the smallest steps to reproduce the problem, and what you expected to happen. For sync issues, describe which device made each edit and whether it was online. Send security reports privately to support@haseebshah.com.

## Test a change

1. Install Node.js 24 and run `npm ci` from a clean checkout.
2. Run `npm run build` and `npm test`. Keep the lockfile in sync with any dependency changes.
3. Copy the root files `main.js`, `manifest.json` and `styles.css` to `.obsidian/plugins/diwan-independent/` inside your test vault. Enable Diwan and test your change.
4. For sync changes, try edits in both directions, a disconnected device and conflicting edits on the same file. Check that both versions remain recoverable.
5. Open a focused pull request describing the change and the checks you ran. Include screenshots for interface changes, with sample data only.

## Releases

Maintainers update the version in `manifest.json` and push a matching numeric tag without a prefix. GitHub Actions builds the tagged source twice, compares checksums, runs tests and creates provenance attestations before publishing the three installation files. Keep the plugin ID stable so existing vaults retain their settings.

To check a downloaded release, run `gh attestation verify main.js --repo thehaseebshah/diwan-sync` and repeat for the stylesheet and manifest. To compare a local build, check out the same tag in a clean directory and compare SHA-256 hashes after building.
