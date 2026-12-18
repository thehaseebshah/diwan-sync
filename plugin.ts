import { reviewNote } from "./publish.ts";
import { automatic, reusable, type Stamp } from "./policy.ts";
import { RozgoSuggest } from "./rozgo.ts";
import { DiwanRecentFiles } from "./vendor/recent-files/recentFiles.ts";
import { versions, restore, versionLabel, savedTime } from "./history.ts";
import { pull, pendingDeletion, rememberMove } from "./sync.ts";
import { portableDisk, logicalName, localName } from "./paths.ts";
import { syncSettings } from "./settings.ts";
import { setIcon, Platform, requireApiVersion } from "obsidian";
import { begin, redeem } from "./signin.ts";
import {
  Plugin,
  PluginSettingTab,
  Modal,
  Notice,
  Setting,
  TFile,
  requestUrl,
  type App,
} from "obsidian";
import { vault } from "./core.ts";
import { checkpoint } from "./checkpoint.ts";
import {
  remote,
  fingerprint,
  openSession,
  discover,
  type Transport,
} from "./remote.ts";
import {
  rebuildIndex,
  maxFile,
  sync,
  type Disk,
  type Decision,
  type MissingNote,
} from "./sync.ts";

declare const DIWAN_ORIGIN: string;
type Profile = {
  origin: string;
  id: string;
  scope: string;
  settings?: boolean;
  baseline?: Awaited<ReturnType<typeof syncSettings>>["base"];
  manualOnly?: boolean;
  minutes?: number;
};
const transport: Transport = async (url, init) => {
  const body = init.body;
  const result = await requestUrl({
    url,
    method: init.method,
    headers: init.headers as Record<string, string>,
    throw: false,
    body:
      typeof body === "string"
        ? body
        : body instanceof Uint8Array
          ? new Uint8Array(body).buffer
          : undefined,
  });
  return new Response(result.arrayBuffer, { status: result.status });
};
class Review extends Modal {
  private accepted = false;
  constructor(
    app: App,
    private title: string,
    private items: string[],
    private finish: (ok: boolean) => void,
  ) {
    super(app);
  }
  onOpen() {
    this.titleEl.setText(this.title);
    this.contentEl.createEl("p", {
      text: "Only approve if you recognise all these changes. Other sync services must be off.",
    });
    const list = this.contentEl.createEl("ul");
    for (const item of this.items) list.createEl("li", { text: item });
    new Setting(this.contentEl)
      .addButton((b) => b.setButtonText("Cancel").onClick(() => this.close()))
      .addButton((b) =>
        b
          .setWarning()
          .setButtonText("Confirm")
          .onClick(() => {
            this.accepted = true;
            this.close();
          }),
      );
  }
  onClose() {
    this.finish(this.accepted);
  }
}
class Connect extends Modal {
  constructor(
    app: App,
    private origin: string,
    private github: (origin: string) => Promise<void>,
    private connect: (url: string, token: string) => Promise<void>,
  ) {
    super(app);
  }
  onOpen() {
    this.titleEl.setText("Connect Diwan");
    this.contentEl.createEl("p", {
      text: "Turn off other sync services for this vault first. Diwan syncs visible files in both directions. The server can read them.",
    });
    this.contentEl.createEl("p", { text: "Server · " + this.origin });
    const manual = this.contentEl.createEl("details");
    manual.open = !this.origin;
    manual.createEl("summary", { text: "Server and manual sign-in" });
    const field = (label: string, secret: boolean) => {
      const input = manual
        .createEl("label", { text: label })
        .createEl("input", { type: secret ? "password" : "url" });
      input.autocomplete = "off";
      manual.createEl("br");
      return input;
    };
    const url = field("Server address ", false);
    url.value = this.origin;
    new Setting(this.contentEl).addButton((b) =>
      b
        .setButtonText("Sign in with GitHub")
        .setCta()
        .onClick(async () => {
          try {
            await this.github(url.value.trim());
            this.close();
          } catch {
            new Notice(
              "GitHub sign-in is unavailable. Check your server address or use manual credentials.",
            );
          }
        }),
    );

    const token = field("Device token ", true);
    new Setting(manual).addButton((b) =>
      b
        .setCta()
        .setButtonText("Check and connect")
        .onClick(async () => {
          b.setDisabled(true);
          try {
            await this.connect(url.value.trim(), token.value.trim());
            this.close();
          } catch {
            new Notice(
              "Connection failed. Check the HTTPS origin and device token.",
            );
            b.setDisabled(false);
          }
        }),
    );
  }
  onClose() {
    this.contentEl.empty();
  }
}
export default class Diwan extends Plugin {
  profile?: Profile;
  login?: Awaited<ReturnType<typeof begin>>;
  stopped = false;
  running = false;
  again = false;
  timer?: number;
  status!: HTMLElement;
  review?: Review;
  issues: string[] = [];
  pending: MissingNote[] = [];
  removed = new Set<string>();
  private moves = new Map<string, string>();
  private saveMoves() {
    if (this.profile)
      this.app.saveLocalStorage("diwan-moves-" + this.profile.id, [
        ...this.moves,
      ]);
  }
  dirty = new Set<string>();
  verified = new Map<
    string,
    { file: TFile; mtime: number; size: number; hash: string }
  >();
  lastWarning = "";
  nextPoll = 0;
  private generation = 0;
  private idle?: {
    cursor: number;
    files: number;
    generation: number;
    until: number;
  };
  private queue = "";
  private lastSuccess = 0;
  retryAt = 0;
  failures = 0;
  summary = "No completed sync this session";
  dates!: RozgoSuggest;
  recent = new DiwanRecentFiles(this);
  settingsDue = 0;
  settingsIssue = "";
  portableNames = Platform.isWin || Platform.isAndroidApp;
  mobileButton?: HTMLButtonElement;
  history: { time: Date; action: string; path: string }[] = [];
  statusLabel = "";
  diagnostics = "";
  refreshLog?: () => void;
  record(action: string, path: string) {
    this.history.unshift({ time: new Date(), action, path });
    if (this.history.length > 50) this.history.pop();
  }
  updateStatus(label: string) {
    const active = label.includes("syncing") || label.includes(" / ");
    this.statusLabel = label;
    this.refreshLog?.();
    const button = this.mobileButton;
    if (!button) {
      this.status.setText(label);
      return;
    }
    button.setAttribute("aria-label", label + " · Open sync log");
    button.dataset.syncState = active
      ? "active"
      : label === "Offline"
        ? "offline"
        : this.issues.length
          ? "attention"
          : "ready";
    setIcon(button, label === "Offline" ? "cloud-off" : "refresh-cw");
  }
  showLog() {
    const log = new Modal(this.app);
    log.setTitle("Sync log");
    const body = log.contentEl;
    body.addClass("diwan-log");
    const status = body.createEl("strong");
    const queue = body.createDiv();
    const checked = body.createDiv({ cls: "diwan-muted" });
    const alerts = body.createDiv();
    const heading = body.createEl("h4");
    const list = body.createDiv();
    const details = body.createEl("details");
    details.createEl("summary", { text: "Technical details" });
    const stats = details.createDiv();
    let newest: object | undefined;
    let renderedIssues: string[] | undefined;
    const render = () => {
      status.setText(
        this.statusLabel === "Diwan synced" ? "Up to date" : this.statusLabel,
      );
      checked.setText(
        this.issues.length && this.lastSuccess
          ? "Last successful sync " +
              new Date(this.lastSuccess).toLocaleString()
          : this.summary,
      );
      queue.setText(this.queue);
      details.hidden = !this.diagnostics;
      stats.setText(this.diagnostics);
      if (renderedIssues !== this.issues) {
        renderedIssues = this.issues;
        alerts.empty();
        if (this.issues.length) {
          alerts.createEl("h4", { text: "Needs attention" });
          for (const issue of this.issues)
            if (
              !this.pending.some(
                (item) =>
                  issue ===
                  pendingDeletion +
                    "a file missing from this device: " +
                    item.path,
              )
            )
              alerts.createDiv({ text: issue });
          for (const item of this.pending) {
            const row = new Setting(alerts)
              .setName(item.path)
              .setDesc(
                item.candidate
                  ? "Was this renamed to " + item.candidate + "?"
                  : "Missing on this device. A copy is still in Diwan.",
              );
            const button = (label: string, action: Decision["action"]) =>
              row.addButton((b) =>
                b.setButtonText(label).onClick(() => {
                  if (this.running) {
                    new Notice("Wait for sync to finish.");
                    return;
                  }
                  const apply = () => {
                    log.close();
                    void this.run(true, { ...item, action });
                  };
                  if (action !== "delete") return apply();
                  this.review = new Review(
                    this.app,
                    "Move to Recently Deleted on all devices?",
                    [item.path],
                    (ok) => {
                      if (ok) apply();
                    },
                  );
                  this.review.open();
                }),
              );
            if (item.candidate) {
              button("Same note", "rename");
              button("Separate notes", "separate");
            } else {
              button("Restore here", "restore");
              button("Delete everywhere", "delete");
            }
          }
        }
      }
      heading.setText(
        this.history.length
          ? "Recent changes on this device"
          : "No changes recorded this session",
      );
      if (newest === this.history[0]) return;
      newest = this.history[0];
      list.empty();
      for (const { time, action, path } of this.history) {
        const row = list.createDiv({ cls: "diwan-event" });
        const line = row.createDiv();
        line.createEl("strong", { text: action });
        line.createEl("time", {
          text: time.toLocaleString(undefined, {
            month: "short",
            day: "numeric",
            hour: "numeric",
            minute: "2-digit",
            second: "2-digit",
          }),
        });
        row.createDiv({ text: path, attr: { dir: "auto" } });
      }
    };
    this.refreshLog = render;
    log.onClose = () => {
      if (this.refreshLog === render) this.refreshLog = undefined;
    };
    render();
    log.open();
  }
  mountButton() {
    const button = (this.mobileButton = document.body.createEl("button", {
      cls: "diwan-mobile-sync",
      attr: { type: "button" },
    }));
    button.onclick = () => this.showLog();
    const position = () => {
      const height = window.innerHeight;
      let top = height;
      document
        .querySelectorAll(".mobile-navbar, .mobile-toolbar")
        .forEach((el) => {
          const b = el.getBoundingClientRect();
          if (b.height > 0 && b.bottom > height / 2) top = Math.min(top, b.top);
        });
      button.style.setProperty("--diwan-toolbar-offset", height - top + "px");
    };
    const observer = new ResizeObserver(position);
    this.app.workspace.onLayoutReady(() => {
      if (this.stopped) return;
      document
        .querySelectorAll(".mobile-navbar, .mobile-toolbar")
        .forEach((el) => observer.observe(el));
      position();
    });
    this.registerDomEvent(window, "resize", position);
    window.visualViewport?.addEventListener("resize", position);
    this.register(() => {
      observer.disconnect();
      button.remove();
      window.visualViewport?.removeEventListener("resize", position);
    });
  }
  private saveRemovals() {
    if (this.profile)
      this.app.saveLocalStorage("diwan-removed-" + this.profile.id, [
        ...this.removed,
      ]);
  }
  async onload() {
    this.profile = (await this.loadData()) ?? undefined;
    if (this.profile && !this.profile.scope?.startsWith("managed-v2:")) {
      new Notice(
        "This vault uses an older storage format. Back it up and migrate it before connecting.",
      );
      return;
    }
    if (this.profile) {
      const moves = this.app.loadLocalStorage("diwan-moves-" + this.profile.id);
      if (Array.isArray(moves))
        for (const pair of moves)
          if (
            Array.isArray(pair) &&
            typeof pair[0] === "string" &&
            typeof pair[1] === "string"
          )
            this.moves.set(pair[0], pair[1]);
      const pending = this.app.loadLocalStorage(
        "diwan-removed-" + this.profile.id,
      );
      if (Array.isArray(pending))
        this.removed = new Set(pending.filter((p) => typeof p === "string"));
    }
    this.dates = new RozgoSuggest(this.app);
    this.registerEditorSuggest(this.dates);
    this.recent.register();
    this.addSettingTab(new SyncSettings(this.app, this));
    if (Platform.isMobile) this.mountButton();
    else this.status = this.addStatusBarItem();
    this.updateStatus(this.profile ? "Diwan ready" : "Diwan disconnected");
    this.registerObsidianProtocolHandler(
      "diwan-independent",
      async ({ grant }) => {
        const login = this.login;
        if (!login || this.stopped || login.expires < Date.now() || !grant) {
          new Notice("Start GitHub sign-in from this vault.");
          return;
        }
        try {
          const result = await redeem(
            login.origin,
            login.verifier,
            grant,
            transport,
          );
          if (this.login !== login || this.stopped) return;
          this.login = undefined;
          await this.connect(login.origin, result.token);
        } catch {
          new Notice("Could not complete sign-in. Start again in Diwan.");
        }
      },
    );
    this.addCommand({
      id: "review-active-note",
      name: "Publish or update this note",
      callback: () => void this.reviewActive(),
    });
    this.addCommand({
      id: "unpublish-active-note",
      name: "Unpublish this note",
      callback: () => void this.reviewActive(true),
    });
    this.registerEvent(
      this.app.workspace.on("file-menu", (menu, file) => {
        if (
          file instanceof TFile &&
          file.extension.toLowerCase() === "md" &&
          file === this.app.workspace.getActiveFile()
        )
          menu.addItem((item) =>
            item
              .setTitle("Publish with Diwan…")
              .setIcon("globe")
              .onClick(() => void this.reviewActive()),
          );
      }),
    );
    for (const [id, name] of [
      ["publish", "Bulk publishing and site settings in browser"],
      ["comments", "Manage comments"],
    ] as const)
      this.addCommand({
        id,
        name,
        callback: () => {
          if (!this.profile) return this.setup();
          window.open(
            this.profile.origin + "/#" + id,
            "_blank",
            "noopener,noreferrer",
          );
        },
      });
    for (const [id, name] of [
      ["history", "Version history"],
      ["deleted", "Recently deleted"],
      ["conflicts", "Resolve conflicts"],
    ] as const)
      this.addCommand({ id, name, callback: () => void this.openVersions(id) });
    this.addCommand({
      id: "connect",
      name: "Connect or renew device credentials",
      callback: () => this.setup(),
    });
    this.addCommand({
      id: "sync",
      name: "Sync now",
      callback: () => void this.run(true),
    });
    this.addCommand({
      id: "repair-sync",
      name: "Repair sync",
      callback: () => {
        if (this.running) {
          new Notice("Wait for sync to finish.");
          return;
        }
        void this.run(true, undefined, true);
      },
    });
    this.addCommand({
      id: "review",
      name: "Open sync log",
      callback: () => this.showLog(),
    });
    this.addCommand({
      id: "web",
      name: "Open web editor and revision history",
      callback: () => {
        if (this.profile)
          window.open(
            this.profile.origin + "/?app=1",
            "_blank",
            "noopener,noreferrer",
          );
      },
    });
    this.app.workspace.onLayoutReady(() => {
      if (this.stopped) return;
      if (!this.profile) this.setup();
      else void this.run(false);
      {
        const resume = () => {
          if (
            !this.stopped &&
            !this.running &&
            this.profile &&
            !document.hidden
          ) {
            this.retryAt = 0;
            void this.run(false);
          }
        };
        this.registerDomEvent(document, "visibilitychange", resume);
        this.registerDomEvent(window, "online", resume);
      }
      const change = (file: { path: string }) => {
        this.generation++;
        if (this.app.vault.getFileByPath(file.path)) this.dirty.add(file.path);
        else this.dirty.delete(file.path);
        this.verified.delete(file.path);
        window.clearTimeout(this.timer);
        this.timer = window.setTimeout(() => void this.run(false), 3000);
      };
      const v = this.app.vault;
      this.registerEvent(v.on("modify", change));
      this.registerEvent(v.on("create", change));
      const logical = (path: string) =>
        this.portableNames ? logicalName(path) : path;
      this.registerEvent(
        v.on("rename", (file, oldPath) => {
          if (file instanceof TFile && this.profile) {
            this.verified.delete(oldPath);
            this.dirty.delete(oldPath);
            rememberMove(this.moves, logical(oldPath), logical(file.path));
            this.saveMoves();
          }
          change(file);
        }),
      );
      this.registerEvent(
        v.on("delete", (file) => {
          if (file instanceof TFile && this.profile) {
            const path = logical(file.path);
            this.removed.add(path);
            if (this.moves.size) {
              for (const [source, target] of this.moves)
                if (target === path) this.moves.delete(source);
              this.saveMoves();
            }
            this.saveRemovals();
          }
          change(file);
        }),
      );
      this.registerEvent(
        v.on("create", (file) => {
          if (
            file instanceof TFile &&
            this.removed.delete(
              this.portableNames ? logicalName(file.path) : file.path,
            )
          )
            this.saveRemovals();
        }),
      );
      this.registerInterval(
        window.setInterval(() => {
          if (Date.now() >= this.nextPoll) void this.run(false);
        }, 15000),
      );
    });
  }
  onunload() {
    this.stopped = true;
    window.clearTimeout(this.timer);
    this.review?.close();
  }
  setup() {
    new Connect(
      this.app,
      this.profile?.origin ??
        ((typeof DIWAN_ORIGIN === "string" && DIWAN_ORIGIN) ||
          "https://diwan.haseebshah.com"),
      async (origin) => {
        if (this.profile && this.profile.origin !== origin) throw Error();
        const login = await begin(origin, "plugin");
        const options = await transport(origin + "/api/options", {
          method: "GET",
        });
        if (!options.ok || !(await options.json()).github) throw Error();
        this.login = login;
        window.open(login.url, "_blank", "noopener,noreferrer");
      },
      (origin, token) => this.connect(origin, token),
    ).open();
  }
  async connect(origin: string, token: string) {
    if (this.running || this.stopped) throw Error();
    if (
      origin.startsWith("http:") &&
      !/^http:\/\/127\.0\.0\.1:\d+$/.test(origin)
    )
      throw Error("Only loopback permits HTTP");
    const scope = await discover(origin, token, transport);
    if (
      this.profile &&
      (scope !== this.profile.scope || origin !== this.profile.origin)
    )
      throw Error("Use a new vault");
    const api = remote(origin, token, scope, transport);
    const first = await api.page("heads", 0);
    const client = await vault();
    for (const r of first) await client.metadata(r);
    const id = this.profile?.id ?? crypto.randomUUID();
    if (this.stopped) throw Error();

    this.app.secretStorage.setSecret("diwan-token-" + id, token);
    this.profile = { ...this.profile, origin, id, scope };
    this.retryAt = 0;
    await this.saveData(this.profile);
    this.login = undefined;
    void this.run(false);
  }
  async openVersions(mode: "history" | "deleted" | "conflicts") {
    if (!this.profile) return this.setup();
    const { id, origin, scope } = this.profile;
    const token = this.app.secretStorage.getSecret("diwan-token-" + id);
    if (!token) return this.setup();
    const api = remote(origin, token, scope, transport),
      client = await vault();
    const dialog = new Modal(this.app),
      panel = dialog.contentEl;
    dialog.setTitle(
      mode === "deleted"
        ? "Recently deleted"
        : mode === "history"
          ? "Version history"
          : "Resolve conflicts",
    );
    dialog.open();
    const report = (e: unknown) =>
      new Notice(e instanceof Error ? e.message : "Could not load history.");
    const action = (fn: () => Promise<void>) => () => void fn().catch(report);
    const show = async (file: string) => {
      const { list, heads } = await versions(client, api, file);
      panel.empty();
      const current = list[0];
      if (!current) throw Error("No saved versions yet.");
      const title = (await client.metadata(current)).path;
      panel.createEl("h3", { text: title.replace(/\.md$/i, "") }).dir = "auto";
      if (heads.length > 1)
        panel.createEl("p", {
          text: "Compare the current versions before choosing one. Earlier versions stay in history.",
        });
      const choices = panel.createDiv(),
        preview = panel.createDiv();
      for (const [index, row] of list.entries()) {
        const { blocks, path } = await client.metadata(row);
        const label = versionLabel(
          index,
          list.length,
          heads.includes(row.id),
          heads.length > 1,
        );
        const time = savedTime(row.savedAt);
        if (!blocks) {
          choices.createEl("p", {
            text: [label, "Deleted", time].filter(Boolean).join(" · "),
          });
          continue;
        }
        new Setting(choices)
          .setName(label)
          .setDesc(time)
          .addButton((b) =>
            b.setButtonText("Preview").onClick(
              action(async () => {
                const bytes = await client.read(api, row);
                if (!bytes) return;
                preview.empty();
                preview.createEl("h4", { text: label + " · " + path });
                if (/\.md$/i.test(path)) {
                  const pre = preview.createEl("pre", {
                    text: new TextDecoder().decode(bytes),
                  });
                  pre.dir = "auto";
                  pre.style.whiteSpace = "pre-wrap";
                  pre.style.maxHeight = "32vh";
                  pre.style.overflow = "auto";
                } else preview.createEl("p", { text: bytes.length + " bytes" });
                if (heads.length !== 1 || heads[0] !== row.id) {
                  const confirm = new Setting(preview).setDesc(
                    "Save this version as the current copy. Earlier versions will stay in history.",
                  );
                  confirm.addButton((b) =>
                    b
                      .setButtonText(
                        heads.length > 1
                          ? "Use this version"
                          : "Restore version",
                      )
                      .setCta()
                      .onClick(
                        action(async () => {
                          if (
                            this.running ||
                            this.stopped ||
                            this.profile?.id !== id
                          )
                            throw Error(
                              "Wait for sync to finish and try again.",
                            );
                          b.setDisabled(true);
                          try {
                            const physical = this.portableNames
                              ? localName(path)
                              : path;
                            const existing =
                              this.app.vault.getAbstractFileByPath(physical);
                            const check = await checkpoint(id);
                            try {
                              const base = check.state.local.get(file);
                              if (existing && (!base || base.path !== path))
                                throw Error(
                                  "Another file uses this path. Rename it first.",
                                );
                              if (base) {
                                const data = await this.disk().read(
                                  this.portableNames
                                    ? localName(base.path)
                                    : base.path,
                                );
                                if (
                                  data &&
                                  (await fingerprint(data)) !== base.hash
                                )
                                  throw Error(
                                    "There are unsynced local edits. Save a copy first.",
                                  );
                              }
                            } finally {
                              check.close();
                            }
                            await restore(client, api, row, heads);
                            dialog.close();
                            await this.run(true);
                          } finally {
                            b.setDisabled(false);
                          }
                        }),
                      ),
                  );
                }
                preview.scrollIntoView({ block: "nearest" });
              }),
            ),
          );
      }
    };
    try {
      panel.setText("Loading…");
      const store = await checkpoint(id);
      const state = store.state;
      store.close();
      await pull(client, api, state);
      if (mode === "history") {
        const active = this.app.workspace.getActiveFile();
        const path =
          active &&
          (this.portableNames ? logicalName(active.path) : active.path);
        const item = [...state.heads].find(([, hs]) =>
          hs.some((h) => h.path === path),
        );
        if (!item) throw Error("Open a synced file first.");
        await show(item[0]);
        return;
      }
      const items = [...state.heads]
        .filter(([, hs]) =>
          mode === "deleted"
            ? hs.length === 1 && hs[0]!.deleted
            : hs.length > 1,
        )
        .reverse();
      panel.empty();
      if (!items.length) {
        panel.setText(
          mode === "deleted" ? "No deleted files." : "No conflicts.",
        );
        return;
      }
      for (const [file, hs] of items)
        new Setting(panel)
          .setName(hs[0]!.path)
          .addButton((b) =>
            b.setButtonText("Preview").onClick(action(() => show(file))),
          );
    } catch (e) {
      dialog.close();
      report(e);
    }
  }
  async reviewActive(remove = false) {
    const file = this.app.workspace.getActiveFile();
    const profile = this.profile;
    if (!file || file.extension.toLowerCase() !== "md" || !profile) {
      new Notice("Connect Diwan and open a Markdown note first.");
      return;
    }
    const dialog = new Modal(this.app),
      body = dialog.contentEl;
    dialog.setTitle(remove ? "Unpublish note" : "Publish note");
    body.createEl("p", { text: "Preparing a preview…" });
    dialog.open();
    const message = (err: unknown) =>
      err instanceof Error ? err.message : "Could not prepare publication.";
    try {
      const token = this.app.secretStorage.getSecret(
        "diwan-token-" + profile.id,
      );
      if (!token) throw Error("Sign in to Diwan first.");
      const session = await openSession(profile.origin, token, transport);
      if (!session.canPublish || session.scope !== profile.scope)
        throw Error(
          "Open Settings → Account in the web editor to set up publishing first.",
        );
      const api = remote(profile.origin, token, profile.scope, transport);
      const client = await vault();
      const store = await checkpoint(profile.id);
      const state = store.state;
      store.close();
      const path = this.portableNames ? logicalName(file.path) : file.path;
      const match = [...state.local.entries()].find(([, b]) => b.path === path);
      if (!match) throw Error("Sync this note first.");
      const check = async () => {
        if (
          this.stopped ||
          this.profile?.id !== profile.id ||
          (this.portableNames ? logicalName(file.path) : file.path) !== path ||
          match[1].hash !==
            (await fingerprint(
              new Uint8Array(await this.app.vault.readBinary(file)),
            ))
        )
          throw Error("The note changed. Sync and review it again.");
      };
      await check();
      await pull(client, api, state);
      const plan = await reviewNote(
        api,
        client,
        session,
        [...state.heads.values()].flat(),
        match[0] + "." + match[1].revision,
        remove,
      );
      body.empty();
      body.createEl("p", {
        text: remove
          ? "Remove this note from " + session.publicOrigin + "?"
          : "Anyone can read this copy on " + session.publicOrigin + ".",
      });
      const list = body.createEl("ul");
      for (const line of plan.review)
        list.createEl("li", { text: line }).dir = "auto";
      if (!remove) {
        const preview = body.createEl("pre", { text: plan.source });
        preview.dir = "auto";
        preview.style.cssText =
          "white-space:pre-wrap;max-height:36vh;overflow:auto";
      }
      const status = body.createEl("p");
      new Setting(body)
        .addButton((b) =>
          b.setButtonText("Cancel").onClick(() => dialog.close()),
        )
        .addButton((b) =>
          b
            .setButtonText(remove ? "Unpublish" : "Publish")
            .setCta()
            .onClick(async () => {
              b.setDisabled(true);
              status.setText("Updating the site…");
              try {
                await check();
                if (!body.isConnected) return;
                await plan.commit();
                dialog.close();
                new Notice(remove ? "Note unpublished." : "Note published.");
              } catch (err) {
                status.setText(message(err));
              }
            }),
        );
    } catch (err) {
      body.empty();
      body.createEl("p", { text: message(err) });
    }
  }
  disk(stamps = new Map<string, Stamp>()): Disk {
    const v = this.app.vault;
    const guard = () => {
      if (this.stopped) throw Error("Stopped");
    };
    const read = async (path: string) => {
      guard();
      const f = v.getFileByPath(path);
      if (!f) return null;
      if (f.stat.size > maxFile) throw Error("File above 96 MiB: " + path);
      const mtime = f.stat.mtime,
        size = f.stat.size;
      const bytes = new Uint8Array(await v.readBinary(f));
      const hash = await fingerprint(bytes);
      if (f.path !== path || mtime !== f.stat.mtime || size !== f.stat.size)
        throw Error("File changed during scan");
      this.dirty.delete(path);
      stamps.set(path, { mtime, size, hash, at: Date.now() });
      this.verified.set(path, { file: f, mtime, size, hash });
      return bytes;
    };
    return {
      dirty: (path) => this.dirty.has(path),
      modified: (path) => v.getFileByPath(path)?.stat.mtime ?? 0,
      tooLarge: (path) => (v.getFileByPath(path)?.stat.size ?? 0) > maxFile,
      unchanged: (path, hash) => {
        const entry = this.verified.get(path),
          file = v.getFileByPath(path);
        if (
          this.dirty.has(path) ||
          !file ||
          !reusable(stamps.get(path), file.stat, hash)
        )
          return false;
        return (
          !entry ||
          (!!entry &&
            !!file &&
            entry.file === file &&
            entry.hash === hash &&
            entry.mtime === file.stat.mtime &&
            entry.size === file.stat.size)
        );
      },
      list: () =>
        v
          .getFiles()
          .map((f) => f.path)
          .filter((p) => !p.split("/").some((x) => x.startsWith("."))),
      read,
      async renameCase(from, to, hash) {
        const file = v.getFileByPath(from);
        const bytes = await read(from);
        if (!file || !bytes || (await fingerprint(bytes)) !== hash)
          throw Error("File changed during rename");
        guard();
        const other = v.getAbstractFileByPath(to);
        if ((other && other !== file) || file.path !== from)
          throw Error("Rename blocked: " + to);
        await v.rename(file, to);
        if (file.path !== to) throw Error("Rename did not finish: " + to);
      },
      async replace(path, expected, data) {
        guard();
        const file = v.getAbstractFileByPath(path);
        if (expected === null) {
          if (file || !data) throw Error("Path occupied: " + path);
          const parent = path.split("/").slice(0, -1).join("/");
          if (parent && !v.getAbstractFileByPath(parent))
            await v.createFolder(parent);
          guard();
          await v.createBinary(path, new Uint8Array(data).buffer);
          return;
        }
        const latest = await read(path);
        if (
          !(file instanceof TFile) ||
          !latest ||
          (await fingerprint(latest)) !== expected ||
          file.path !== path
        )
          throw Error("Concurrent edit: " + path);
        guard();
        if (data === null) {
          await v.trash(file, false);
          return;
        }
        if (file.extension.toLowerCase() === "md") {
          const decode = (a: Uint8Array) =>
            new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
              a,
            );
          const old = decode(latest),
            next = decode(data);
          await v.process(file, (current) => {
            guard();
            if (current !== old || file.path !== path)
              throw Error("Concurrent edit");
            return next;
          });
        } else await v.modifyBinary(file, new Uint8Array(data).buffer);
      },
    };
  }
  async run(manual: boolean, decision?: Decision, repair = false) {
    if (this.stopped) return;
    if (!this.profile) {
      if (manual) this.setup();
      return;
    }
    if (!manual && (this.profile.manualOnly || Date.now() < this.retryAt))
      return;
    if (this.running) {
      this.again = true;
      return;
    }
    this.running = true;
    const started = Date.now();
    const generation = this.generation;
    let requests = 0;
    let changes = 0;
    const record = (action: string, path: string) => {
      changes++;
      this.record(action, path);
    };
    let failure: string | undefined;
    this.nextPoll = started + (this.profile.minutes ?? 1) * 60000;
    if (manual && !decision) this.verified.clear();
    const { origin, id, scope } = this.profile;
    let store: Awaited<ReturnType<typeof checkpoint>> | undefined;
    try {
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        this.issues = [];
        this.updateStatus("Offline");
        return;
      }
      this.updateStatus(repair ? "Rebuilding sync index…" : "Diwan syncing…");
      const token = this.app.secretStorage.getSecret("diwan-token-" + id);
      if (!token || !scope.startsWith("managed-v2:"))
        throw Error("Reconnect device");
      const client = await vault();
      const api = remote(origin, token, scope, async (url, options) => {
        if (this.stopped) throw Error("Stopped");
        // Android may interrupt a read while switching apps. Never replay a write here.
        const attempts =
          options.method === "GET" && url.includes("/api/changes?") ? 3 : 1;
        for (let attempt = 1; ; attempt++) {
          if (this.stopped) throw Error("Stopped");
          requests++;
          try {
            const response = await transport(url, options);
            if (
              attempt >= attempts ||
              ![502, 503, 504].includes(response.status)
            )
              return response;
          } catch {
            if (attempt >= attempts)
              throw Error(
                "Network unavailable. Check your connection and server address.",
              );
          }
          await new Promise((done) => window.setTimeout(done, attempt * 500));
        }
      });
      await navigator.locks.request(
        "diwan-" + id,
        { ifAvailable: true },
        async (lock) => {
          if (!lock) throw Error("Already syncing");
          const profile = this.profile!;
          if (repair) {
            store = await checkpoint(id);
            const index = await rebuildIndex(client, api, store.state);
            if (this.stopped) throw Error("Stopped");
            await store.replaceIndex(index);
            this.verified.clear();
            this.idle = undefined;
            return;
          }
          if (profile.settings && (manual || Date.now() >= this.settingsDue)) {
            try {
              const result = await syncSettings(
                this.app.vault.adapter,
                this.app.vault.configDir,
                api,
                profile.baseline,
                Platform.isMobile,
                requireApiVersion,
                () => {
                  if (this.stopped || !profile.settings)
                    throw Error("Settings sync stopped");
                },
              );
              this.settingsIssue = "";
              if (result.sent)
                record("Settings uploaded", result.sent + " updated");
              if (result.received)
                record("Settings downloaded", result.received + " updated");
              profile.baseline = result.base;
              await this.saveData(profile);
              this.settingsDue = Date.now() + 300000;
              if (result.received)
                new Notice(
                  "Settings restored. Reload Obsidian to apply changes.",
                );
            } catch (error) {
              this.settingsIssue =
                "Settings: " +
                (error instanceof Error ? error.message : "Retry pending");
              this.settingsDue = Date.now() + 60000;
            }
          }
          // While idle, ask for changes without reopening thousands of local
          // records. A foreground edit, failure or periodic scan bypasses this.
          const idle = this.idle;
          if (
            !manual &&
            idle &&
            idle.generation === generation &&
            started < idle.until &&
            !this.failures &&
            !this.issues.length &&
            !(await api.page("changes", idle.cursor)).length &&
            this.generation === generation
          )
            return;
          this.idle = undefined;
          store = await checkpoint(id);
          if (manual && !decision) store.stamps.clear();
          const disk = this.disk(store.stamps);
          const pending: MissingNote[] = [];
          this.issues = await sync(
            client,
            api,
            this.portableNames ? portableDisk(disk) : disk,
            store.state,
            store.save,
            async (direction, paths) => {
              if (this.stopped) return false;
              if (
                automatic(
                  direction,
                  paths,
                  this.removed,
                  store!.state.local.size,
                )
              )
                return true;
              if (!manual || decision) return false;
              return new Promise<boolean>((resolve) => {
                this.review = new Review(
                  this.app,
                  direction === "upload"
                    ? "Send local deletions to other devices?"
                    : "Move deleted files to local trash?",
                  paths,
                  resolve,
                );
                this.review.open();
              });
            },
            (done, total) =>
              this.updateStatus("Diwan · " + done + " / " + total),
            record,
            this.moves,
            {
              removed: this.removed,
              pending,
              decision,
              queue: (uploads, downloads) => {
                this.queue = [
                  uploads ? uploads + " to upload" : "",
                  downloads ? downloads + " to download" : "",
                ]
                  .filter(Boolean)
                  .join(" · ");
              },
            },
          );
          this.pending = pending;
          if (
            this.issues.some((issue) =>
              issue.startsWith("Local index mismatch"),
            )
          )
            store.stamps.clear();
          // Events received during a scan may still need the next pass.
          if (this.removed.size || this.moves.size) {
            const tracked = new Set(
              [...store.state.local.values()].map((b) => b.path),
            );
            for (const source of this.moves.keys())
              if (!tracked.has(source)) this.moves.delete(source);
            this.saveMoves();
            for (const path of this.removed)
              if (
                !tracked.has(path) ||
                this.app.vault.getFileByPath(
                  this.portableNames ? localName(path) : path,
                )
              )
                this.removed.delete(path);
            this.saveRemovals();
          }
          for (const path of store.stamps.keys())
            if (!this.app.vault.getFileByPath(path)) store.stamps.delete(path);
          await store.persist();
          if (!this.issues.length && generation === this.generation)
            this.idle = {
              cursor: store.state.cursor,
              files: store.state.local.size,
              generation,
              until: Date.now() + 300000,
            };
        },
      );
      if (repair) {
        this.failures = 0;
        this.retryAt = 0;
        this.updateStatus("Sync index rebuilt");
        new Notice("Sync index rebuilt. Your notes were left untouched.");
        return;
      }
      if (this.settingsIssue) this.issues.push(this.settingsIssue);
      this.failures = 0;
      this.retryAt = 0;
      if (!this.issues.length) this.lastSuccess = Date.now();
      this.summary =
        (this.issues.length ? "Last checked " : "Last successful sync ") +
        new Date().toLocaleString() +
        " · " +
        (changes
          ? changes + (changes === 1 ? " change" : " changes")
          : this.issues.length
            ? "Review needed"
            : "No changes");
      this.diagnostics =
        requests +
        " requests · " +
        ((Date.now() - started) / 1000).toFixed(1) +
        " s";
      const label = this.issues.length
        ? "Diwan · " + this.issues.length + " to review"
        : "Diwan synced";
      this.updateStatus(label);
      // Pending removals stay in the sync log until the user initiates review.
      const warnings = manual
        ? this.issues
        : this.issues.filter((issue) => !issue.startsWith(pendingDeletion));
      const message = warnings.join("\n");
      if (manual || (message && this.lastWarning !== message))
        new Notice(message || label, 10000);
      this.lastWarning = message;
    } catch (err) {
      const cause = err instanceof Error ? err.message : "Unavailable";
      const delay = Math.min(300, 15 * 2 ** Math.min(5, this.failures++));
      this.nextPoll = this.retryAt = Date.now() + delay * 1000;
      const message = cause.includes("Relay returned 401")
        ? "Credentials expired or revoked. Reconnect this device."
        : cause.includes("Relay returned 429")
          ? "Request limit reached. Wait before syncing again."
          : cause.includes("Relay returned 503")
            ? "Relay unavailable. Check service health and daily limits."
            : cause;
      failure = /^Relay returned [0-9]{3}$/.test(cause)
        ? cause
        : cause.startsWith("Network unavailable")
          ? "network"
          : cause === "Reconnect device"
            ? "session"
            : cause === "Gap in revision history"
              ? "history"
              : cause === "Already syncing"
                ? "busy"
                : "local";
      this.pending = [];
      this.issues = [message];
      this.updateStatus("Diwan paused");
      if (!this.stopped && (manual || this.lastWarning !== message))
        new Notice("Diwan paused. " + message);
      this.lastWarning = message;
    } finally {
      if (!this.stopped && this.manifest?.dir) {
        const summary = {
          updatedAt: Date.now(),
          files: store?.state.local.size ?? this.idle?.files,
          cursor: store?.state.cursor ?? this.idle?.cursor,
          lastSuccess: this.lastSuccess,
          issues: this.issues.length,
          failures: this.failures,
          failure,
          requests,
        };
        await this.app.vault.adapter
          .write(
            this.manifest.dir + "/sync-status.json",
            JSON.stringify(summary),
          )
          .catch(() => {});
      }
      store?.close();
      this.running = false;
      if (this.again) {
        this.again = false;
        void this.run(false);
      }
    }
  }
}

class SyncSettings extends PluginSettingTab {
  constructor(
    app: App,
    private diwan: Diwan,
  ) {
    super(app, diwan);
  }
  display() {
    const host = this.containerEl,
      p = this.diwan;
    host.empty();
    new Setting(host)
      .setName("Connection")
      .setDesc(p.profile?.origin ?? "No connection")
      .addButton((b) =>
        b
          .setButtonText(p.profile ? "Reconnect" : "Connect")
          .onClick(() => p.setup()),
      );
    new Setting(host)
      .setName("Show Recent Files in the sidebar")
      .addToggle((t) =>
        t
          .setValue(p.recent.showInSidebar)
          .onChange((v) => p.recent.setShowInSidebar(v)),
      );
    const profile = p.profile;
    if (!profile) return;
    new Setting(host)
      .setName("Sync settings")
      .setDesc(
        "Restore settings, hotkeys, themes, snippets and compatible plugins from your server. Only enable this if you trust all connected devices to install plugin code. Local replacements are backed up.",
      )
      .addToggle((t) =>
        t.setValue(!!profile.settings).onChange(async (value) => {
          profile.settings = value;
          p.settingsIssue = "";
          p.settingsDue = 0;
          await p.saveData(profile);
          if (value) void p.run(true);
        }),
      );
    new Setting(host)
      .setName("Automatic sync")
      .setDesc(
        "Turning this off leaves the current sync running. Manual sync remains available.",
      )
      .addToggle((t) =>
        t.setValue(!profile.manualOnly).onChange(async (value) => {
          profile.manualOnly = !value;
          await p.saveData(profile);
          if (value) void p.run(false);
        }),
      );
    new Setting(host).setName("Check for remote changes").addDropdown((d) =>
      d
        .addOptions({
          "1": "Every minute",
          "2": "Every 2 minutes",
          "5": "Every 5 minutes",
          "15": "Every 15 minutes",
        })
        .setValue(String(profile.minutes ?? 1))
        .onChange(async (v) => {
          profile.minutes = Number(v);
          p.nextPoll = Date.now() + profile.minutes * 60000;
          await p.saveData(profile);
        }),
    );
    new Setting(host)
      .setName("Last completed sync")
      .setDesc(p.summary)
      .addButton((b) =>
        b
          .setButtonText("Sync now")
          .setDisabled(p.running)
          .onClick(async () => {
            await p.run(true);
            this.display();
          }),
      );
    if (p.issues.length) {
      host.createEl("h3", { text: "Needs review" });
      for (const item of p.issues)
        host.createEl("p", { text: item, attr: { dir: "auto" } });
    }
    new Setting(host)
      .setName("Site, comments, devices and usage")
      .setDesc("Sign in separately in your browser.")
      .addButton((b) =>
        b.setButtonText("Open notebook").onClick(() => {
          window.open(
            profile.origin + "/?app=1",
            "_blank",
            "noopener,noreferrer",
          );
        }),
      );
  }
}
