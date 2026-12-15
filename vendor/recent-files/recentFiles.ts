// Adapted from Tony Grosinger's Recent Files 1.7.9. See LICENSE and README.md here.
import { ItemView, Keymap, Menu, Notice, setIcon, setTooltip, type Plugin,
    type TAbstractFile, type TFile, type WorkspaceLeaf } from "obsidian";
import type { PaneType } from "obsidian";


interface FilePath {
    path: string;
    basename: string;
}

interface RecentFilesData {
    recentFiles: FilePath[];
}

const RecentFilesListViewType = "diwan-recent-files";
const showKey = "diwan-recent-files-show";
const historyKey = "diwan-recent-files-history";
const basePluginId = "recent-files-obsidian";
const defaultMaxLength = 50;

declare module "obsidian" {
    interface App {
        dragManager: {
            dragFile(event: DragEvent, file: TFile | null): unknown;
            onDragStart(event: DragEvent, dragData: unknown): void;
        };
    }
}

class RecentFilesListView extends ItemView {
  private readonly plugin: DiwanRecentFiles;
  private readonly data: RecentFilesData;

  constructor(
    leaf: WorkspaceLeaf,
    plugin: DiwanRecentFiles,
    data: RecentFilesData,
  ) {
    super(leaf);

    this.plugin = plugin;
    this.data = data;
  }

  override async onOpen(): Promise<void> {
    this.redraw();
  }

  override getViewType(): string {
    return RecentFilesListViewType;
  }

  override getDisplayText(): string {
    return 'Recent files';
  }

  override getIcon(): string {
    return 'clock';
  }

  override onPaneMenu(menu: Menu): void {
    menu
      .addItem((item) => {
        item
          .setTitle('Clear list')
          .setIcon('eraser')
          .onClick(async () => {
            this.data.recentFiles = [];
            this.plugin.saveData();
            this.redraw();
          });
      })
      .addItem((item) => {
        item
          .setTitle('Close')
          .setIcon('cross')
          .onClick(() => {
            this.app.workspace.detachLeavesOfType(RecentFilesListViewType);
          });
      });
  }

  public readonly redraw = (): void => {
    const openFile = this.app.workspace.getActiveFile();

    const rootEl = createDiv({ cls: 'nav-folder mod-root' });
    const childrenEl = rootEl.createDiv({ cls: 'nav-folder-children' });

    this.data.recentFiles.forEach((currentFile) => {
      const navFile = childrenEl.createDiv({
        cls: 'tree-item nav-file recent-files-file',
      });
      const navFileTitle = navFile.createDiv({
        cls: 'tree-item-self is-clickable nav-file-title recent-files-title',
      });
      const navFileTitleContent = navFileTitle.createDiv({
        cls: 'tree-item-inner nav-file-title-content',
      });
      const navFileTag = navFileTitle.createDiv({
        cls: 'nav-file-tag',
      });
      navFileTitle.createDiv({
        cls: 'tree-item-spacer',
      });

      navFileTitleContent.setText(currentFile.basename);

      const tFile = this.app.vault.getFileByPath(currentFile.path);
      const extension = tFile?.extension;
      if (extension && extension !== 'md') {
        navFileTag.setText(extension);
      }

      setTooltip(navFile, currentFile.path);

      if (openFile && currentFile.path === openFile.path) {
        navFileTitle.addClass('is-active');
      }

      navFileTitle.setAttr('draggable', 'true');
      navFileTitle.addEventListener('dragstart', (event: DragEvent) => {
        if (!currentFile?.path) return;

        const file = this.app.metadataCache.getFirstLinkpathDest(
          currentFile.path,
          '',
        );

        const { dragManager } = this.app;
        const dragData = dragManager.dragFile(event, file);
        dragManager.onDragStart(event, dragData);
      });

      navFileTitle.addEventListener('mouseover', (event: MouseEvent) => {
        if (!currentFile?.path) return;

        this.app.workspace.trigger('hover-link', {
          event,
          source: RecentFilesListViewType,
          hoverParent: rootEl,
          targetEl: navFile,
          linktext: currentFile.path,
        });
      });

      navFileTitle.addEventListener('contextmenu', (event: MouseEvent) => {
        if (!currentFile?.path) return;

        const menu = new Menu();
        menu.addItem((item) =>
          item
            .setSection('action')
            .setTitle('Open in new tab')
            .setIcon('file-plus')
            .onClick(() => {
              this.focusFile(currentFile, 'tab');
            }),
        );
        const file = this.app.vault.getAbstractFileByPath(currentFile?.path);
        this.app.workspace.trigger(
          'file-menu',
          menu,
          file,
          'link-context-menu',
        );
        menu.showAtPosition({ x: event.clientX, y: event.clientY });
      });

      navFileTitle.addEventListener('click', (event: MouseEvent) => {
        if (!currentFile) return;

        const newLeaf = Keymap.isModEvent(event);
        this.focusFile(currentFile, newLeaf);
      });

      navFileTitle.addEventListener('mousedown', (event: MouseEvent) => {
        if (!currentFile) return;

        if (event.button === 1) {
          event.preventDefault();
          this.focusFile(currentFile, 'tab');
        }
      });

      const navFileDelete = navFileTitle.createDiv({
        cls: 'recent-files-file-delete menu-item-icon',
      });
      setIcon(navFileDelete, 'lucide-x');
      navFileDelete.addEventListener('click', (event) => {
        event.stopPropagation();
        void (async (): Promise<void> => {
          await this.removeFile(currentFile);
          this.redraw();
        })();
      });
    });

    this.contentEl.setChildrenInPlace([rootEl]);
  };

  private readonly removeFile = async (file: FilePath): Promise<void> => {
    this.data.recentFiles = this.data.recentFiles.filter(
      (currFile) => currFile.path !== file.path,
    );
    this.plugin.saveData();
  };

  /**
   * Open the provided file in the most recent leaf.
   *
   * @param shouldSplit Whether the file should be opened in a new split, or in
   * the most recent split. If the most recent split is pinned, this is set to
   * true.
   */
  private readonly focusFile = (
    file: FilePath,
    newLeaf: boolean | PaneType,
  ): void => {
    const targetFile = this.app.vault.getFileByPath(file.path);

    if (targetFile) {
      const leaf = this.app.workspace.getLeaf(newLeaf);
      void leaf.openFile(targetFile);
    } else {
      new Notice('Cannot find a file with that name');
      this.data.recentFiles = this.data.recentFiles.filter(
        (fp) => fp.path !== file.path,
      );
      this.plugin.saveData();
      this.redraw();
    }
  };
}


export class DiwanRecentFiles {
    private readonly data: RecentFilesData = { recentFiles: [] };
    private layoutReady = false;
    private unloaded = false;

    constructor(private readonly host: Plugin) {}

    private get app() { return this.host.app; }

    private standaloneEnabled(): boolean {
        try {
            return Reflect.get(this.app,"plugins")?.enabledPlugins?.has(basePluginId) === true;
        } catch {
            return false;
        }
    }

    get showInSidebar(): boolean {
        const value=this.app.loadLocalStorage(showKey); return value !== false && value !== "hidden";
    }

    async setShowInSidebar(show: boolean): Promise<void> {
        this.app.saveLocalStorage(showKey, show ? "visible" : "hidden");
        await this.applySidebarVisibility();
    }

    register(): void {
        this.host.registerView(RecentFilesListViewType, (leaf) => new RecentFilesListView(leaf, this, this.data));
        this.host.registerHoverLinkSource(RecentFilesListViewType, { display: "Recent Files", defaultMod: true });
        this.host.registerEvent(this.app.workspace.on("file-open", this.onFileOpen));
        this.host.registerEvent(this.app.vault.on("rename", this.handleRename));
        this.host.registerEvent(this.app.vault.on("delete", this.handleDelete));
        this.host.register(() => {
            this.unloaded = true;
            this.app.workspace.detachLeavesOfType(RecentFilesListViewType);
        });
        this.app.workspace.onLayoutReady(() => {
            void this.initialise().catch((error: unknown) => console.warn("Diwan Recent Files:", error));
        });
    }

    private async initialise(): Promise<void> {
        if (this.unloaded) return;
        let saved: unknown = this.app.loadLocalStorage(historyKey);
        if (saved == null) {
            try {
                const path = `${this.app.vault.configDir}/plugins/${basePluginId}/data.json`;
                const previous: unknown = JSON.parse(await this.app.vault.adapter.read(path));
                saved = previous && typeof previous === "object" && "recentFiles" in previous ? previous.recentFiles : [];
            } catch {
                saved = [];
            }
        }
        if (this.unloaded) return;
        if (Array.isArray(saved)) {
            this.data.recentFiles = saved.filter((entry: unknown): entry is FilePath =>
                !!entry && typeof entry === "object" && "path" in entry && typeof entry.path === "string" &&
                "basename" in entry && typeof entry.basename === "string"
            ).slice(0, defaultMaxLength);
        }
        this.layoutReady = true;
        if (!this.standaloneEnabled()) {
            this.saveData();
            this.onFileOpen(this.app.workspace.getActiveFile());
        }
        await this.applySidebarVisibility();
    }

    private async applySidebarVisibility(): Promise<void> {
        if (!this.layoutReady || this.unloaded) return;
        const workspace = this.app.workspace;
        if (!this.showInSidebar || this.standaloneEnabled()) {
            workspace.detachLeavesOfType(RecentFilesListViewType);
            return;
        }
        const leaf = await workspace.ensureSideLeaf(RecentFilesListViewType, "left", { reveal: false });
        if (this.unloaded || !this.showInSidebar || this.standaloneEnabled()) leaf?.detach();
    }

    public saveData(): void {
        this.app.saveLocalStorage(historyKey, this.data.recentFiles);
    }

    private redrawView(): void {
        for (const leaf of this.app.workspace.getLeavesOfType(RecentFilesListViewType)) {
            if (leaf.view instanceof RecentFilesListView) leaf.view.redraw();
        }
    }

    private readonly onFileOpen = (file: TFile | null): void => {
        if (!file || !this.layoutReady || this.standaloneEnabled()) return;
        this.data.recentFiles = this.data.recentFiles.filter((recent) => recent.path !== file.path);
        this.data.recentFiles.unshift({ basename: file.basename, path: file.path });
        this.data.recentFiles.splice(defaultMaxLength);
        this.saveData();
        this.redrawView();
    };

    private readonly handleRename = (file: TAbstractFile, oldPath: string): void => {
        if (!this.layoutReady || this.standaloneEnabled()) return;
        const entry = this.data.recentFiles.find((recent) => recent.path === oldPath);
        if (!entry) return;
        entry.path = file.path;
        entry.basename = file.name.replace(/\.[^/.]+$/, "");
        this.saveData();
        this.redrawView();
    };

    private readonly handleDelete = (file: TAbstractFile): void => {
        if (!this.layoutReady || this.standaloneEnabled()) return;
        const length = this.data.recentFiles.length;
        this.data.recentFiles = this.data.recentFiles.filter((recent) => recent.path !== file.path);
        if (length !== this.data.recentFiles.length) {
            this.saveData();
            this.redrawView();
        }
    };
}
