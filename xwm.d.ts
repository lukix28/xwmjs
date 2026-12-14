export declare const XWM_VERSION: string;
export declare const STORAGE_VERSION: number;
export declare const XWM_THEMES: readonly ThemeName[];
export declare const XWM_DESIGNS: readonly DesignName[];
export declare const SYSTEM_APP_IDS: Readonly<{
  SETTINGS: 'xwm:settings';
  APP_MANAGER: 'xwm:app-manager';
}>;

export type WindowMode = 'normal' | 'minimized' | 'maximized';

export type SnapZone =
  | 'left'
  | 'right'
  | 'top'
  | 'bottom'
  | 'top-left'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-right'
  | 'center'
  | 'maximize';

export type TileStrategy =
  | 'grid'
  | 'horizontal'
  | 'vertical'
  | 'master-stack'
  | 'bsp';
export type TilingMode = 'floating' | 'grid' | 'master-stack' | 'bsp';
export type WorkspaceConfig =
  | number
  | {
      count?: number;
      labels?: string[];
      showPager?: boolean;
      filterTaskbar?: boolean;
    };
export interface ShortcutOptions {
  allowInInputs?: boolean;
  description?: string;
  priority?: number;
}
export interface ShortcutContext {
  wm: XWindowManager;
  focusedWinId: string | null;
  focusedHandle: WindowHandle | null;
  combo: string;
  fromIframe: boolean;
}
export type ShortcutHandler = (
  ev: KeyboardEvent | null,
  context: ShortcutContext
) => boolean | void;
export interface ShortcutSummary {
  combo: string;
  description: string;
  allowInInputs: boolean;
}
export interface ShortcutConfig {
  enabled?: boolean;
  closeShortcut?: boolean;
}
export interface TileOptions {
  gap?: number;
  masterRatio?: number;
  respectFloating?: boolean;
}
export interface IframeBridgeOptions {
  allowIframeAtoms?: boolean;
  syncTitle?: boolean;
  onNavigate?: (data: { url?: string; title?: string }) => void;
  onMessage?: (type: string, data: Record<string, unknown>) => void;
}
export type ThemeName = 'dark' | 'light' | 'high-contrast';
export type DesignName =
  | 'industrial'
  | 'classic'
  | 'minimal'
  | 'terminal'
  | 'fluent'
  | 'macos'
  | 'retro-cde'
  | 'nyancat';
export type PanelPosition = 'bottom' | 'top';
export type ClockFormat = '24h' | '12h';
export type ContextMenuKind = 'desktop' | 'window' | 'panel' | 'icon';
export type BackgroundFit = 'cover' | 'contain' | 'tile' | 'center' | 'stretch';
export type IconArrangeStrategy = 'column' | 'row';

export interface DesktopBackgroundState {
  color: string | null;
  image: string | null;
  fit: BackgroundFit;
}

export interface DesktopBackgroundUpdate {
  color?: string | null;
  image?: string | null;
  fit?: BackgroundFit;
}

export type DesktopIconsOption =
  | boolean
  | {
      show?: boolean;
      includeSystem?: boolean;
      arrange?: IconArrangeStrategy;
      cellWidth?: number;
      cellHeight?: number;
    };

export interface DesktopIconEntry {
  appId: string;
  label: string;
  x: number;
  y: number;
  icon: string;
  visible: boolean;
  pinned: boolean;
}

export interface ContextMenuItem {
  type?: 'item' | 'separator';
  id?: string;
  label?: string;
  shortcut?: string;
  checked?: boolean;
  role?: 'menuitem' | 'menuitemradio';
  danger?: boolean;
  disabled?: boolean;
  onSelect?: (wm: XWindowManager) => void;
}

export type ContextMenuBuilder = (context: {
  kind: ContextMenuKind;
  winId: string | null;
  appId: string | null;
  defaultItems: ContextMenuItem[];
  wm: XWindowManager;
}) => ContextMenuItem[] | void;

export type SystemAppsOption =
  | boolean
  | {
      settings?: boolean;
      appManager?: boolean;
    };

export interface WindowRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface StorageAdapter {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface WindowState extends WindowRect {
  id: string;
  appId: string;
  title: string;
  zIndex: number;
  mode: WindowMode;
  prevMode: 'normal' | 'maximized';
  restoreRect: WindowRect;
  workspace: number;
  sticky: boolean;
  shaded: boolean;
  alwaysOnTop: boolean;
  transientFor: string | null;
  frameless: boolean;
  floating: boolean;
}

export interface ResizeMetrics {
  width: number;
  height: number;
  mode: WindowMode;
}

export interface PopOutOptions {
  width?: number;
  height?: number;
  disallowReturnToOpener?: boolean;
}

export interface DisplayInfo {
  id: string;
  label: string;
  left: number;
  top: number;
  width: number;
  height: number;
  availWidth: number;
  availHeight: number;
  isPrimary: boolean;
  isInternal: boolean;
  devicePixelRatio: number;
}

export type TitlebarSlotRenderer = (
  slotEl: HTMLElement,
  handle: WindowHandle,
  ctx: MountContext<any, any>
) => void | (() => void);

export interface TrayBadgeConfig {
  label?: string;
  telemetryKey: string;
  initialValue?: string | number;
  format?: (value: unknown) => string;
}

export interface TrayActionConfig {
  id?: string;
  label: string;
  title?: string;
  onClick?: (wm: XWindowManager, event: MouseEvent) => void;
}

export interface WebAppConfig {
  url: string;
  title?: string;
  category?: string;
  icon?: string;
  useProxy?: boolean;
  open?: boolean;
  defaultRect?: Partial<WindowRect>;
}

export interface WebAppEntry {
  id: string;
  url: string;
  title: string;
  category: string;
  icon: string | null;
  useProxy: boolean;
}

export interface XWindowManagerOptions {
  root?: HTMLElement;
  workspace: HTMLElement;
  desktopIconsEl?: HTMLElement | null;
  panel?: HTMLElement | null;
  taskbar?: HTMLElement | null;
  startBtn?: HTMLElement | null;
  startMenu?: HTMLElement | null;
  tray?: HTMLElement | null;
  trayMenuBtn?: HTMLElement | null;
  trayMenu?: HTMLElement | null;
  clockEl?: HTMLElement | null;
  announcer?: HTMLElement | null;
  storageKey?: string;
  storage?: StorageAdapter | null;
  minWidth?: number;
  minHeight?: number;
  cascadeOffset?: number;
  keyboardStep?: number;
  saveDebounceMs?: number;
  theme?: ThemeName;
  design?: DesignName;
  panelPosition?: PanelPosition;
  fullscreen?: boolean;
  systemApps?: SystemAppsOption;
  desktopIcons?: DesktopIconsOption;
  desktopBackground?: DesktopBackgroundUpdate;
  proxyUrl?: string | null;
  clockFormat?: ClockFormat;
  defaultApps?: string[];
  onResetLayout?: (wm: XWindowManager) => void;
  contextMenu?: boolean | ContextMenuBuilder;
  showPopOutButton?: boolean;
  workspaces?: WorkspaceConfig;
  shortcuts?: boolean | ShortcutConfig;
  tilingMode?: TilingMode;
  masterRatio?: number;
  tilingGap?: number;
}

export interface MountDesktopOptions
  extends Omit<XWindowManagerOptions, 'workspace'> {
  startLabel?: string;
  showStartButton?: boolean;
  showTaskbar?: boolean;
  showTray?: boolean;
  showTrayMenu?: boolean;
  showClock?: boolean;
  trayBadges?: TrayBadgeConfig[];
  trayActions?: TrayActionConfig[];
}

export interface TelemetryBindOptions<T = unknown> {
  format?: (value: T) => string;
}

export interface MountContext<TProps = unknown, TState = unknown> {
  readonly winId: string;
  readonly appId: string;
  readonly wm: XWindowManager;
  readonly el: HTMLElement;
  readonly body: HTMLElement;
  readonly props: TProps | null;
  readonly savedState: TState | null;
  readonly signal: AbortSignal;
  setTitle(title: string): void;
  close(options?: { force?: boolean }): boolean;
  focus(): boolean;
  minimize(): void;
  maximize(): void;
  restore(): void;
  setRect(rect: Partial<WindowRect>): void;
  getRect(): WindowRect | null;
  setAtom(
    key: string,
    value: unknown,
    options?: { persist?: boolean }
  ): boolean;
  getAtom<T = unknown>(key: string): T | undefined;
  hasAtom(key: string): boolean;
  deleteAtom(key: string): boolean;
  getAtoms(): Record<string, unknown>;
  mountTitlebarSlot(
    slotId: string,
    renderFn: TitlebarSlotRenderer
  ): () => void;
  unmountTitlebarSlot(slotId: string): boolean;
  setWindowDrawer(
    elementOrNull: Node | DocumentFragment | null,
    options?: { open?: boolean }
  ): boolean;
  toggleWindowDrawer(forceOpen?: boolean): boolean;
  isWindowDrawerOpen(): boolean;
  popOut(options?: PopOutOptions): Promise<Window>;
  redock(): boolean;
  isPoppedOut(): boolean;
  moveToWorkspace(index: number): boolean;
  setSticky(sticky: boolean): boolean;
  setShaded(shaded: boolean): boolean;
  toggleShade(): boolean;
  setAlwaysOnTop(enabled: boolean): boolean;
  setFloating(floating: boolean): boolean;
  sendWindowMessage(type: string, payload?: unknown): boolean;
  sendMessage(type: string, payload?: unknown): boolean;
  attachIframeBridge(
    iframeEl: HTMLIFrameElement,
    options?: IframeBridgeOptions
  ): () => void;
  bindTelemetry<T = unknown>(
    key: string,
    element: Element,
    options?: TelemetryBindOptions<T>
  ): () => void;
  pushTelemetry(key: string, value: unknown): void;
  onResize(handler: (body: HTMLElement, metrics: ResizeMetrics) => void): void;
  onFocus(
    handler: (body: HTMLElement, ctx: MountContext<TProps, TState>) => void
  ): void;
  onBlur(
    handler: (body: HTMLElement, ctx: MountContext<TProps, TState>) => void
  ): void;
  onBeforeClose(
    handler: (
      body: HTMLElement,
      ctx: MountContext<TProps, TState>
    ) => boolean | void
  ): void;
  onDestroy(
    handler: (body: HTMLElement, ctx: MountContext<TProps, TState>) => void
  ): void;
}

export interface AppDefinition<TProps = unknown, TState = unknown> {
  id: string;
  title: string;
  category?: string;
  icon?: string | null;
  system?: boolean;
  desktopIcon?:
    | boolean
    | {
        show?: boolean;
        label?: string;
        x?: number;
        y?: number;
      };
  url?: string | null;
  defaultRect?: Partial<WindowRect>;
  minWidth?: number;
  minHeight?: number;
  maxWidth?: number;
  maxHeight?: number;
  singleton?: boolean;
  resizable?: boolean;
  draggable?: boolean;
  closable?: boolean;
  minimizable?: boolean;
  maximizable?: boolean;
  popOutable?: boolean;
  sticky?: boolean;
  alwaysOnTop?: boolean;
  frameless?: boolean;
  floating?: boolean;
  allowIframeAtoms?: boolean;
  defaultAtoms?: Record<string, unknown>;
  serializeState?: (
    body: HTMLElement,
    ctx: MountContext<TProps, TState>
  ) => TState;
  onMount?: (
    body: HTMLElement,
    ctx: MountContext<TProps, TState>
  ) => void | (() => void);
  onResize?: (body: HTMLElement, metrics: ResizeMetrics) => void;
  onFocus?: (body: HTMLElement, ctx: MountContext<TProps, TState>) => void;
  onBlur?: (body: HTMLElement, ctx: MountContext<TProps, TState>) => void;
  onBeforeClose?: (
    body: HTMLElement,
    ctx: MountContext<TProps, TState>
  ) => boolean | void;
  onDestroy?: (body: HTMLElement, ctx: MountContext<TProps, TState>) => void;
}

export interface AppSummary {
  id: string;
  title: string;
  category: string;
  icon: string | null;
  system: boolean;
  singleton: boolean;
  popOutable: boolean;
  defaultRect: WindowRect;
}

export interface OpenWindowOverrides<TProps = unknown, TState = unknown>
  extends Partial<WindowRect> {
  id?: string;
  title?: string;
  mode?: WindowMode;
  prevMode?: 'normal' | 'maximized';
  restoreRect?: Partial<WindowRect>;
  props?: TProps;
  savedState?: TState;
  atoms?: Record<string, unknown>;
  persistedAtomKeys?: string[];
  workspace?: number;
  sticky?: boolean;
  shaded?: boolean;
  alwaysOnTop?: boolean;
  transientFor?: string | null;
  frameless?: boolean;
  floating?: boolean;
}

export interface WindowHandle {
  readonly winId: string;
  readonly appId: string;
  readonly app: AppDefinition<any, any>;
  readonly state: WindowState;
  readonly el: HTMLElement;
  readonly header: HTMLElement;
  readonly titleEl: HTMLElement;
  readonly titlebarSlots: HTMLElement;
  readonly drawerEl: HTMLElement;
  readonly body: HTMLElement;
  focus(): boolean;
  close(options?: { force?: boolean }): boolean;
  minimize(): void;
  maximize(): void;
  restore(): void;
  setMode(mode: WindowMode): void;
  setTitle(title: string): void;
  setRect(rect: Partial<WindowRect>): void;
  getRect(): WindowRect | null;
  snap(zone: SnapZone): void;
  setAtom(
    key: string,
    value: unknown,
    options?: { persist?: boolean }
  ): boolean;
  getAtom<T = unknown>(key: string): T | undefined;
  hasAtom(key: string): boolean;
  deleteAtom(key: string): boolean;
  getAtoms(): Record<string, unknown>;
  mountTitlebarSlot(
    slotId: string,
    renderFn: TitlebarSlotRenderer
  ): () => void;
  unmountTitlebarSlot(slotId: string): boolean;
  setWindowDrawer(
    elementOrNull: Node | DocumentFragment | null,
    options?: { open?: boolean }
  ): boolean;
  toggleWindowDrawer(forceOpen?: boolean): boolean;
  isWindowDrawerOpen(): boolean;
  popOut(options?: PopOutOptions): Promise<Window>;
  redock(): boolean;
  isPoppedOut(): boolean;
  moveToWorkspace(index: number): boolean;
  setSticky(sticky: boolean): boolean;
  setShaded(shaded: boolean): boolean;
  toggleShade(): boolean;
  setAlwaysOnTop(enabled: boolean): boolean;
  setFloating(floating: boolean): boolean;
  sendWindowMessage(type: string, payload?: unknown): boolean;
  sendMessage(type: string, payload?: unknown): boolean;
  attachIframeBridge(
    iframeEl: HTMLIFrameElement,
    options?: IframeBridgeOptions
  ): () => void;
}

export interface SavedWindowEntry
  extends Partial<
      Pick<
        WindowState,
        | 'workspace'
        | 'sticky'
        | 'shaded'
        | 'alwaysOnTop'
        | 'transientFor'
        | 'frameless'
        | 'floating'
      >
    >,
    Omit<
      WindowState,
      | 'workspace'
      | 'sticky'
      | 'shaded'
      | 'alwaysOnTop'
      | 'transientFor'
      | 'frameless'
      | 'floating'
    > {
  savedState?: unknown;
  atoms?: Record<string, unknown>;
  persistedAtomKeys?: string[];
}

export interface LayoutPayload {
  version: number;
  activeWorkspace?: number;
  workspaceCount?: number;
  tilingMode?: TilingMode;
  masterRatio?: number;
  tilingGap?: number;
  windows: SavedWindowEntry[];
  appRects?: Record<string, WindowRect & { mode?: 'normal' | 'maximized' }>;
}

export interface DesktopSnapshotWindow {
  id: string;
  appId: string;
  title: string;
  x: number;
  y: number;
  w: number;
  h: number;
  zIndex: number;
  mode: WindowMode;
  prevMode: 'normal' | 'maximized';
  focused: boolean;
  workspace: number;
  sticky: boolean;
  shaded: boolean;
  alwaysOnTop: boolean;
  transientFor: string | null;
  frameless: boolean;
  floating: boolean;
  drawerOpen: boolean;
  poppedOut: boolean;
  atoms: Record<string, unknown>;
}

export interface DesktopSnapshot {
  version: string;
  storageVersion: number;
  theme: ThemeName;
  design: DesignName;
  panelPosition: PanelPosition;
  proxyUrl: string | null;
  desktopBackground: DesktopBackgroundState;
  desktopIconsVisible: boolean;
  desktopIcons: DesktopIconEntry[];
  bounds: { width: number; height: number };
  focusedId: string | null;
  activeWorkspace: number;
  workspaceCount: number;
  tilingMode: TilingMode;
  masterRatio: number;
  tilingGap: number;
  apps: AppSummary[];
  webApps: WebAppEntry[];
  windows: DesktopSnapshotWindow[];
  telemetry: Record<string, unknown>;
}

export interface ShellElements {
  root: HTMLElement;
  workspace: HTMLElement;
  desktopIcons: HTMLElement | null;
  panel: HTMLElement | null;
  pager: HTMLElement | null;
  taskbar: HTMLElement | null;
  startBtn: HTMLElement | null;
  startMenu: HTMLElement | null;
  tray: HTMLElement | null;
  trayMenuBtn: HTMLElement | null;
  trayMenu: HTMLElement | null;
  clock: HTMLElement | null;
  announcer: HTMLElement;
}

export interface XwmEventMap {
  'app:register': { appId: string };
  'app:unregister': { appId: string };
  'window:open': { winId: string; appId: string; state: WindowState };
  'window:beforeclose': { winId: string; appId: string };
  'window:close': { winId: string; appId: string };
  'window:focus': { winId: string; appId: string };
  'window:blur': { winId: string; appId: string };
  'window:move': { winId: string; appId: string; rect: WindowRect };
  'window:resize': { winId: string; appId: string; rect: WindowRect };
  'window:mode': {
    winId: string;
    appId: string;
    mode: WindowMode;
    prevMode: WindowMode;
  };
  'window:atom': {
    winId: string;
    appId: string;
    key: string;
    value: unknown;
    prevValue: unknown;
    deleted: boolean;
  };
  'window:drawer': { winId: string; appId: string; open: boolean };
  'window:popout': { winId: string; appId: string; width: number; height: number };
  'window:redock': { winId: string; appId: string };
  'workspace:change': { active: number; previous: number; count: number };
  'window:workspace': {
    winId: string;
    appId: string;
    workspace: number;
    prevWorkspace: number;
    sticky: boolean;
  };
  'window:shade': { winId: string; appId: string; shaded: boolean };
  'window:layer': { winId: string; appId: string; alwaysOnTop: boolean };
  'window:ipc': {
    winId: string;
    appId: string;
    type: string;
    payload: unknown;
  };
  'layout:tile': { strategy: TileStrategy | 'cascade'; count: number };
  'layout:mode': { mode: TilingMode; masterRatio: number; gap: number };
  'layout:save': { storageKey: string; count: number };
  'layout:restore': { restored: boolean; count: number };
  'telemetry:update': { key: string; value: unknown };
  'theme:change': { theme: ThemeName };
  'design:change': { design: DesignName };
  'panel:change': { panelPosition: PanelPosition };
  'proxy:change': { proxyUrl: string | null };
  'webapp:add': { app: WebAppEntry };
  'webapp:remove': { appId: string };
  'icons:change': {
    action: string;
    appId?: string;
    strategy?: IconArrangeStrategy;
    visible?: boolean;
    position?: { x: number; y: number };
    icons: DesktopIconEntry[];
  };
  'background:change': DesktopBackgroundState;
  'contextmenu:open': {
    kind: ContextMenuKind;
    winId: string | null;
    appId: string | null;
    x: number;
    y: number;
  };
  destroy: { instanceId: number };
}

export declare class XWindowManager extends EventTarget {
  static mount(
    target?: HTMLElement | string | null,
    options?: MountDesktopOptions
  ): XWindowManager;

  constructor(config: XWindowManagerOptions);

  registerApp<TProps = unknown, TState = unknown>(
    appDef: AppDefinition<TProps, TState>
  ): this;
  unregisterApp(appId: string, options?: { closeOpen?: boolean }): boolean;
  getApps(options?: { includeSystem?: boolean }): AppSummary[];

  open<TProps = unknown, TState = unknown>(
    appId: string,
    overrides?: OpenWindowOverrides<TProps, TState>
  ): WindowHandle;
  close(winId: string, options?: { force?: boolean }): boolean;
  focus(winId: string): boolean;
  setMode(winId: string, nextMode: WindowMode): void;
  toggleMinimize(winId: string): void;
  toggleMaximize(winId: string): void;
  setTitle(winId: string, title: string): void;
  setRect(winId: string, partialRect: Partial<WindowRect>): void;
  getRect(winId: string): WindowRect | null;
  getWindow(winId: string): WindowHandle | null;
  snapWindow(winId: string, zone: SnapZone): void;

  setAtom(
    winId: string,
    key: string,
    value: unknown,
    options?: { persist?: boolean }
  ): boolean;
  getAtom<T = unknown>(winId: string, key: string): T | undefined;
  hasAtom(winId: string, key: string): boolean;
  deleteAtom(winId: string, key: string): boolean;
  getAtoms(winId: string): Record<string, unknown>;

  mountTitlebarSlot(
    winId: string,
    slotId: string,
    renderFn: TitlebarSlotRenderer
  ): () => void;
  unmountTitlebarSlot(winId: string, slotId: string): boolean;

  setWindowDrawer(
    winId: string,
    elementOrNull: Node | DocumentFragment | null,
    options?: { open?: boolean }
  ): boolean;
  toggleWindowDrawer(winId: string, forceOpen?: boolean): boolean;
  isWindowDrawerOpen(winId: string): boolean;

  canPopOut(): boolean;
  isPoppedOut(winId: string): boolean;
  popOut(winId: string, options?: PopOutOptions): Promise<Window>;
  redock(winId: string): boolean;
  getDisplays(): Promise<DisplayInfo[]>;

  setWorkspaceCount(count: number): void;
  getWorkspaceCount(): number;
  getActiveWorkspace(): number;
  switchWorkspace(index: number): boolean;
  moveWindowToWorkspace(winId: string, index: number): boolean;
  setWindowSticky(winId: string, sticky: boolean): boolean;

  setShaded(winId: string, shaded: boolean): boolean;
  toggleShade(winId: string): boolean;
  setAlwaysOnTop(winId: string, enabled: boolean): boolean;
  getTransientChildren(parentWinId: string): string[];

  registerShortcut(
    combo: string,
    handler: ShortcutHandler,
    options?: ShortcutOptions
  ): () => void;
  unregisterShortcut(combo: string, handler?: ShortcutHandler): boolean;
  getShortcuts(): ShortcutSummary[];

  attachIframeBridge(
    winId: string,
    iframeEl: HTMLIFrameElement,
    options?: IframeBridgeOptions
  ): () => void;
  sendWindowMessage(winId: string, type: string, payload?: unknown): boolean;

  setTilingMode(mode: TilingMode): void;
  getTilingMode(): TilingMode;
  setMasterRatio(ratio: number): void;
  setWindowFloating(winId: string, floating: boolean): boolean;

  tileWindows(strategy?: TileStrategy, options?: TileOptions): void;
  cascadeWindows(step?: number): void;
  minimizeAll(): void;
  closeAll(options?: { force?: boolean }): void;

  bindTelemetry<T = unknown>(
    key: string,
    element: Element,
    options?: TelemetryBindOptions<T>
  ): () => void;
  pushTelemetry(key: string, value: unknown): void;
  pushTelemetryBatch(record: Record<string, unknown>): void;
  getTelemetry(key: string): unknown;

  exportLayout(): LayoutPayload;
  saveLayout(options?: { immediate?: boolean }): void;
  importLayout(payload: LayoutPayload, fallbackAppIds?: string[]): boolean;
  restoreLayout(fallbackAppIds?: string[]): boolean;
  resetLayout(defaultAppIds?: string[]): void;

  setTheme(theme: ThemeName): void;
  getTheme(): ThemeName;
  setDesign(design: DesignName): void;
  getDesign(): DesignName;
  getAvailableDesigns(): DesignName[];
  getAvailableThemes(): ThemeName[];
  setPanelPosition(position: PanelPosition): void;
  getPanelPosition(): PanelPosition;
  setProxyUrl(url: string | null): void;
  getProxyUrl(): string | null;

  addWebApp(config: WebAppConfig): Promise<WebAppEntry>;
  registerWebApp(
    def: Partial<WebAppEntry> & { url: string; defaultRect?: Partial<WindowRect> }
  ): WebAppEntry;
  removeWebApp(appId: string): boolean;
  getWebApps(): WebAppEntry[];

  openContextMenu(options: {
    x: number;
    y: number;
    kind?: ContextMenuKind;
    winId?: string | null;
    appId?: string | null;
    items?: ContextMenuItem[];
  }): HTMLElement | null;
  closeContextMenu(restoreFocus?: boolean): void;

  arrangeDesktopIcons(strategy?: IconArrangeStrategy): void;
  setDesktopIconsVisible(visible: boolean): void;
  getDesktopIconsVisible(): boolean;
  setDesktopIconPinned(appId: string, pinned: boolean): void;
  isDesktopIconPinned(appId: string): boolean;
  setDesktopIconPosition(appId: string, position: { x: number; y: number }): void;
  getDesktopIcons(): DesktopIconEntry[];

  setDesktopBackground(options: DesktopBackgroundUpdate): {
    ok: boolean;
    error?: string;
  };
  resetDesktopBackground(): { ok: boolean; error?: string };
  getDesktopBackground(): DesktopBackgroundState;

  getSnapshot(): DesktopSnapshot;
  getElements(): ShellElements;

  on<K extends keyof XwmEventMap>(
    eventName: K,
    handler: (event: CustomEvent<XwmEventMap[K]>) => void,
    options?: AddEventListenerOptions
  ): () => void;
  on(
    eventName: string,
    handler: (event: CustomEvent<any>) => void,
    options?: AddEventListenerOptions
  ): () => void;

  announce(message: string): void;
  destroy(options?: { removeDom?: boolean }): void;
}

export declare function createDesktop(
  target?: HTMLElement | string | null,
  options?: MountDesktopOptions
): XWindowManager;

export default XWindowManager;
