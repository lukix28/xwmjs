import {
  createDesktop,
  XWindowManager,
  XWM_VERSION,
  STORAGE_VERSION,
  XWM_DESIGNS,
  XWM_THEMES,
  SYSTEM_APP_IDS,
  type AppDefinition,
  type BackgroundFit,
  type DesignName,
  type DesktopBackgroundState,
  type DesktopIconEntry,
  type DesktopSnapshot,
  type DisplayInfo,
  type IframeBridgeOptions,
  type LayoutPayload,
  type MountContext,
  type PopOutOptions,
  type ShortcutConfig,
  type ShortcutSummary,
  type TileOptions,
  type TilingMode,
  type WebAppEntry,
  type WindowHandle,
  type WorkspaceConfig,
} from '../xwm.js';
import {
  createAppHost,
  XAppHost,
  XAPP_VERSION,
  XAPP_STORAGE_VERSION,
  encodeBytesBase64,
  decodeBytesBase64,
  type WasmAppDefinition,
  type WasmAppRuntime,
  type XAppHostOptions,
  type XAppMetrics,
} from '../xapp.js';

interface EditorProps {
  initialPath: string;
}

interface EditorState {
  draft: string;
}

const versionCheck: string = XWM_VERSION;
const storageVerCheck: number = STORAGE_VERSION;
void versionCheck;
void storageVerCheck;

const wm: XWindowManager = createDesktop(document.body, {
  theme: 'dark',
  design: 'nyancat',
  panelPosition: 'bottom',
  fullscreen: true,
  systemApps: true,
  proxyUrl: '/__xwm_proxy',
  showTrayMenu: true,
  showClock: true,
  clockFormat: '24h',
  defaultApps: ['editor'],
  desktopIcons: { show: true, includeSystem: false, arrange: 'column' },
  desktopBackground: { color: '#112233', image: null, fit: 'cover' },
  contextMenu: true,
  storageKey: 'ts_check_v1',
  trayBadges: [
    {
      label: 'RTT',
      telemetryKey: 'rtt',
      initialValue: '--ms',
      format: (v) => String(v),
    },
  ],
  trayActions: [
    {
      id: 'tile',
      label: 'TILE',
      title: 'Tile windows',
      onClick: (mgr) => mgr.tileWindows('grid'),
    },
  ],
});

const editorApp: AppDefinition<EditorProps, EditorState> = {
  id: 'editor',
  title: 'Config Editor',
  category: 'CFG',
  icon: 'https://example.com/favicon.ico',
  defaultRect: { x: 20, y: 20, w: 480, h: 320 },
  singleton: false,
  serializeState: (body) => ({
    draft: body.textContent ?? '',
  }),
  onMount(body: HTMLElement, ctx: MountContext<EditorProps, EditorState>) {
    const label = document.createElement('span');
    label.textContent = ctx.props?.initialPath ?? ctx.savedState?.draft ?? '';
    body.appendChild(label);

    ctx.bindTelemetry<number>('cpu', label, {
      format: (n) => `${n.toFixed(1)}%`,
    });
    ctx.onResize((_el, metrics) => {
      void metrics.width;
      void metrics.mode;
    });
    ctx.onBeforeClose(() => true);
    ctx.signal.addEventListener('abort', () => {});

    return () => {
      label.remove();
    };
  },
};

wm.registerApp(editorApp);

const handle: WindowHandle = wm.open('editor', {
  props: { initialPath: '/etc/xwm.conf' },
  savedState: { draft: 'ok' },
});

handle.snap('left');
handle.setRect({ w: 520 });
handle.setMode('normal');
handle.focus();

const off = wm.on('window:move', (ev) => {
  const x: number = ev.detail.rect.x;
  void x;
});
off();

const layout: LayoutPayload = wm.exportLayout();
wm.importLayout(layout, ['editor']);

const snap: DesktopSnapshot = wm.getSnapshot();
const curDesign: DesignName = snap.design;
void curDesign;
void XWM_DESIGNS;
void XWM_THEMES;
void SYSTEM_APP_IDS.SETTINGS;
wm.setDesign('macos');
wm.setPanelPosition('top');
wm.setProxyUrl('/__xwm_proxy');
const webPromise: Promise<WebAppEntry> = wm.addWebApp({
  url: 'https://example.com',
  open: false,
});
void webPromise;
const offDesign = wm.on('design:change', (ev) => {
  const next: DesignName = ev.detail.design;
  void next;
});
offDesign();
const offCtx = wm.on('contextmenu:open', (ev) => {
  void ev.detail.kind;
  void ev.detail.winId;
  void ev.detail.appId;
});
offCtx();
wm.on('icons:change', (ev) => {
  const list: DesktopIconEntry[] = ev.detail.icons;
  void list;
});
wm.on('background:change', (ev) => {
  const bg: DesktopBackgroundState = ev.detail;
  void bg;
});
wm.arrangeDesktopIcons('row');
wm.setDesktopIconsVisible(true);
const iconsVisible: boolean = wm.getDesktopIconsVisible();
wm.setDesktopIconPinned(SYSTEM_APP_IDS.SETTINGS, true);
const isPinned: boolean = wm.isDesktopIconPinned(SYSTEM_APP_IDS.SETTINGS);
wm.setDesktopIconPosition('editor', { x: 40, y: 80 });
const bgFit: BackgroundFit = 'tile';
wm.setDesktopBackground({ color: '#102030', fit: bgFit });
wm.resetDesktopBackground();
void iconsVisible;
void isPinned;
void wm.getElements().desktopIcons;
wm.openContextMenu({ x: 100, y: 100, kind: 'desktop' });
wm.closeContextMenu();
void wm.getElements().clock;
void wm.getElements().trayMenuBtn;
void snap.focusedId;

const atomChanged: boolean = handle.setAtom('_XWM_PERSIST_env', 'prod');
const atomVal = handle.getAtom<string>('_XWM_PERSIST_env');
const hasAtom: boolean = wm.hasAtom(handle.winId, '_XWM_PERSIST_env');
const allAtoms: Record<string, unknown> = wm.getAtoms(handle.winId);
const unmountSlot = wm.mountTitlebarSlot(
  handle.winId,
  'env',
  (slotEl, winHandle, winCtx) => {
    slotEl.textContent = String(winHandle.getAtom('_XWM_PERSIST_env') || '');
    winCtx.setAtom('mounted', true);
    return () => {};
  }
);
unmountSlot();
wm.unmountTitlebarSlot(handle.winId, 'env');
const drawerOpened: boolean = handle.setWindowDrawer(
  document.createElement('div'),
  { open: true }
);
const toggledDrawer: boolean = wm.toggleWindowDrawer(handle.winId, false);
const drawerState: boolean = wm.isWindowDrawerOpen(handle.winId);
const canPop: boolean = wm.canPopOut();
const popOpts: PopOutOptions = { width: 420, height: 320 };
if (canPop) {
  const pipPromise: Promise<Window> = handle.popOut(popOpts);
  void pipPromise;
  wm.redock(handle.winId);
}
const displaysPromise: Promise<DisplayInfo[]> = wm.getDisplays();
const offAtom = wm.on('window:atom', (ev) => {
  void ev.detail.deleted;
});
const offDrawer = wm.on('window:drawer', (ev) => {
  void ev.detail.open;
});
const offPop = wm.on('window:popout', (ev) => {
  void ev.detail.width;
});
const offRedock = wm.on('window:redock', (ev) => {
  void ev.detail.winId;
});
offAtom();
offDrawer();
offPop();
offRedock();
void atomChanged;
void atomVal;
void hasAtom;
void allAtoms;
void drawerOpened;
void toggledDrawer;
void drawerState;
void displaysPromise;

const wsCfg: WorkspaceConfig = { count: 4, showPager: true, filterTaskbar: true };
const scCfg: ShortcutConfig = { enabled: true, closeShortcut: false };
const tMode: TilingMode = 'master-stack';
const tileOpts: TileOptions = { gap: 8, masterRatio: 0.6 };
const bridgeOpts: IframeBridgeOptions = { allowIframeAtoms: false };
void wsCfg;
void scCfg;
void tMode;
void bridgeOpts;

wm.setWorkspaceCount(4);
const wsCount: number = wm.getWorkspaceCount();
const activeWs: number = wm.getActiveWorkspace();
wm.switchWorkspace(1);
handle.moveToWorkspace(2);
handle.setSticky(true);
handle.setShaded(true);
handle.toggleShade();
handle.setAlwaysOnTop(true);
const children: string[] = wm.getTransientChildren(handle.winId);
const offKey = wm.registerShortcut('Ctrl+K', (_ev, ctx) => {
  void ctx.fromIframe;
});
const shortcutsList: ShortcutSummary[] = wm.getShortcuts();
wm.tileWindows('bsp', tileOpts);
wm.setTilingMode('master-stack');
wm.setMasterRatio(0.55);
handle.setFloating(false);
const detachIframe = handle.attachIframeBridge(
  document.createElement('iframe')
);
const sent: boolean = handle.sendWindowMessage('ping', { ok: true });
const offWs = wm.on('workspace:change', (ev) => {
  void ev.detail.active;
});
const offIpc = wm.on('window:ipc', (ev) => {
  void ev.detail.type;
});
const offLayoutMode = wm.on('layout:mode', (ev) => {
  void ev.detail.mode;
});
offKey();
detachIframe();
offWs();
offIpc();
offLayoutMode();

const xappOpts: XAppHostOptions = {
  storageKey: 'xapp_tc',
  autoPauseOnMinimize: true,
  autoPauseOnWorkspaceHide: true,
  autoPauseOnTabHide: true,
  cacheModules: true,
};
const host: XAppHost = createAppHost(wm, xappOpts);
const wasmDef: WasmAppDefinition = {
  id: 'tc-wasm',
  title: 'TypeCheck WASM',
  wasmUrl: './demo.wasm',
  width: 320,
  height: 240,
  onControlPanel(panelEl, rt: WasmAppRuntime) {
    void panelEl;
    void rt.memoryBytes;
  },
};
host.registerWasmApp(wasmDef);
const xappMetrics: XAppMetrics = host.getMetrics();
const offXapp = host.on('app:close', (ev) => {
  void ev.detail.freedBytes;
});
const b64: string = encodeBytesBase64(new Uint8Array([1, 2, 3]));
const raw: Uint8Array = decodeBytesBase64(b64);
offXapp();
host.destroy();
void XAPP_VERSION;
void XAPP_STORAGE_VERSION;
void xappMetrics;
void raw;

void wsCount;
void activeWs;
void children;
void shortcutsList;
void sent;

wm.destroy({ removeDom: true });
