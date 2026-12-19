# Diwan

Sync notes and attachments between desktop and mobile, review conflicting edits and recover earlier versions. Diwan connects Obsidian to a compatible Diwan server. You need a network connection and an authorized account to sync.

## Hosted service and privacy

The plugin is free. The [hosted Diwan service](https://diwan.haseebshah.com/) requires GitHub sign-in. Public access is coming soon. During the private beta, invited testers can start a 14-day trial without a card. See the [setup guide](https://diwan.haseebshah.com/docs). Continued hosted sync requires a paid subscription after the trial. Check [pricing](https://diwan.haseebshah.com/pricing) and checkout availability before relying on continued access. You can keep using your local files when sync stops.

GitHub handles sign-in through your browser. The configured server receives file contents, paths, attachments, revisions and any settings you choose to sync. **Sync is not end-to-end encrypted.** Use a server you trust. The hosted service uses Cloudflare for storage, recovery and search, and records usage and account activity for limits and aggregate reporting. Read the [privacy policy](https://diwan.haseebshah.com/privacy-policy) for details. This repository contains the desktop and mobile plugin only.

## Connect your vault

1. Back up your files. Disable other sync engines for the same vault.
2. Open **Settings → Community plugins → Browse**, find [Diwan](https://community.obsidian.md/plugins/diwan-independent), then choose **Install** and **Enable**. Check for updates in Community plugins. Existing installations keep their connection.
3. Go to **Settings → Diwan → Connect** and sign in with GitHub. New installations default to `https://diwan.haseebshah.com`. For another server, expand **Server and manual sign-in** first.
4. Let the first sync finish. On your next device, open an empty vault and connect with the same account.

## Sync and recovery

Diwan checks for changes every minute while Obsidian is active. Use Sync now to recheck all files. Open sync log shows the latest 50 changes in this session, including file paths. These entries stay in memory on this device. In the command palette, search for Diwan to review conflicts, browse version history or recover recently deleted files. Diwan merges separate Markdown edits automatically. Diwan syncs recorded deletions automatically. If a file disappears without a deletion event, check the sync log.

Open **Diwan → Open sync log** to check the last successful sync in this session, queued transfers and missing files. If a single new Markdown note appears while one disappears without a recorded rename or deletion, Diwan holds that upload for review. Choose **Same note** to keep its history, or **Separate notes** to upload the new one independently. For a missing file, **Restore here** downloads the saved copy. **Delete everywhere** moves the saved copy to Recently Deleted.

**Repair sync** rebuilds the device's list of server revisions from verified metadata. It leaves the local files and their edit history alone. Finish interrupted transfers first. The next sync checks local content again.

Settings sync is optional and can install code from other connected devices. Enable it only on trusted vaults. It includes portable Obsidian preferences, themes, snippets, hotkeys and compatible plug-ins. Device credentials and workspaces stay local.

## Build

Use Node.js 24. Run `npm ci`, `npm run build` and `npm test`. Copy `main.js`, `manifest.json` and `styles.css` from the repository root into a test vault. The JavaScript bundle includes third-party license notices. See [CONTRIBUTING.md](CONTRIBUTING.md) for release verification and [LICENSE](LICENSE) for the GPLv3 terms.

## Publishing and history

With a compatible server and publishing permission, sync the note, then choose **Publish or update this note** or **Unpublish this note**. Review the public destination, note and attachment changes before confirming. A public copy may be downloaded by anyone. Bulk publishing and settings open in your browser. New history entries show when the server accepted each change in your local time. Older entries may have no time recorded.
