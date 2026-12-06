/**
 * xwm.js - Zero-Dependency X-Window Desktop Manager Runtime
 * Pure ES Module, compositor-accelerated geometry, no virtual DOM, no build step.
 * @version 1.0.0
 */

export const XWM_VERSION = '1.0.0';
export const STORAGE_VERSION = 1;

export const XWM_THEMES = Object.freeze(['dark', 'light', 'high-contrast']);
export const XWM_DESIGNS = Object.freeze([
  'industrial',
  'classic',
  'minimal',
  'terminal',
  'fluent',
  'macos',
  'retro-cde',
  'nyancat',
]);
export const SYSTEM_APP_IDS = Object.freeze({
  SETTINGS: 'xwm:settings',
  APP_MANAGER: 'xwm:app-manager',
});

const DESIGN_META = Object.freeze({
  industrial: {
    label: 'Industrial',
    desc: 'Flat 1px dot-grid console',
    swatches: ['#0b0d12', '#171c26', '#4f7cff'],
  },
  classic: {
    label: 'Classic',
    desc: '3D bevel Win95/NT chrome',
    swatches: ['#008080', '#c0c0c0', '#000080'],
  },
  minimal: {
    label: 'Minimal',
    desc: 'Clean flat editorial chrome',
    swatches: ['#121417', '#1c1f24', '#a1a8b3'],
  },
  terminal: {
    label: 'Terminal',
    desc: 'Monospace CRT / TUI console',
    swatches: ['#050a07', '#0c1811', '#33ff66'],
  },
  fluent: {
    label: 'Fluent',
    desc: 'Structured modern elevation',
    swatches: ['#151821', '#222736', '#60a5fa'],
  },
  macos: {
    label: 'macOS',
    desc: 'Left traffic-light rounded chrome',
    swatches: ['#ff5f56', '#ffbd2e', '#27c93f'],
  },
  'retro-cde': {
    label: 'Retro CDE',
    desc: 'Sculpted Motif phosphor bevels',
    swatches: ['#141008', '#2a2114', '#ffb000'],
  },
  nyancat: {
    label: 'NyanCat',
    desc: 'Cosmic starfield & rainbow accent',
    swatches: ['#0f3860', '#ff99cc', '#ff0000'],
  },
});

const ICON_SETTINGS =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='none' stroke='%239aa4b6' stroke-width='1.5'%3E%3Ccircle cx='8' cy='8' r='2.5'/%3E%3Cpath d='M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M12.6 3.4l-1.4 1.4M4.8 11.2l-1.4 1.4'/%3E%3C/svg%3E";

const ICON_APP_MANAGER =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='none' stroke='%239aa4b6' stroke-width='1.5'%3E%3Crect x='2' y='2' width='5' height='5'/%3E%3Crect x='9' y='2' width='5' height='5'/%3E%3Crect x='2' y='9' width='5' height='5'/%3E%3Cpath d='M11.5 9v5M9 11.5h5'/%3E%3C/svg%3E";

const ICON_WEB_DEFAULT =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='none' stroke='%239aa4b6' stroke-width='1.4'%3E%3Ccircle cx='8' cy='8' r='6'/%3E%3Cellipse cx='8' cy='8' rx='2.8' ry='6'/%3E%3Cpath d='M2 8h12'/%3E%3C/svg%3E";

const ICON_TRAY_MENU =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='none' stroke='%239aa4b6' stroke-width='1.5'%3E%3Crect x='2' y='2' width='5' height='5'/%3E%3Crect x='9' y='2' width='5' height='5'/%3E%3Crect x='2' y='9' width='5' height='5'/%3E%3Crect x='9' y='9' width='5' height='5'/%3E%3C/svg%3E";

const RESIZE_DIRS = Object.freeze(['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw']);
const VALID_THEMES = new Set(XWM_THEMES);
const VALID_DESIGNS = new Set(XWM_DESIGNS);
const INTERNAL_MOUNT = Symbol('xwm.mount');

let instanceCounter = 0;

/**
 * Validate and normalize an image/icon URL so unsafe protocols are never rendered.
 * @param {unknown} raw
 * @returns {string | null}
 */
function sanitizeIconUrl(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('/') ||
    trimmed.startsWith('./') ||
    trimmed.startsWith('../') ||
    trimmed.startsWith('data:image/')
  ) {
    return trimmed;
  }
  return null;
}

/**
 * Normalize a user-provided site address into a valid http(s) URL string.
 * @param {string} raw
 * @returns {string}
 */
function normalizeWebUrl(raw) {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new TypeError('Website URL must be a non-empty string.');
  }
  let candidate = raw.trim();
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(candidate)) {
    candidate = `https://${candidate}`;
  }
  let parsed;
  try {
    parsed = new URL(candidate);
  } catch (err) {
    throw new TypeError(`Invalid website URL: ${raw}`, { cause: err });
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new TypeError(
      `Unsupported URL protocol "${parsed.protocol}". Only http: and https: are allowed.`
    );
  }
  return parsed.href;
}

/**
 * Resolve default proxy URL when running under an HTTP(S) origin.
 * @returns {string | null}
 */
function getDefaultProxyUrl() {
  const loc = globalThis.location;
  if (loc && (loc.protocol === 'http:' || loc.protocol === 'https:')) {
    return '/__xwm_proxy';
  }
  return null;
}

/**
 * Create a decorative 16x16 app icon image element with graceful error collapse.
 * @param {Document} doc
 * @param {string | null} iconUrl
 * @returns {HTMLImageElement | null}
 */
function createIconEl(doc, iconUrl) {
  const safe = sanitizeIconUrl(iconUrl);
  if (!safe) return null;
  const img = doc.createElement('img');
  img.className = 'xwm-app-icon';
  img.setAttribute('alt', '');
  img.setAttribute('width', '16');
  img.setAttribute('height', '16');
  img.setAttribute('loading', 'lazy');
  img.setAttribute('src', safe);
  img.addEventListener('error', () => {
    img.hidden = true;
  });
  return img;
}

/**
 * Clamp a number into the inclusive range [min, max].
 * @param {number} value
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
function clamp(value, min, max) {
  if (max < min) return min;
  return Math.max(min, Math.min(value, max));
}

/**
 * Resolve a safe CSS ID fragment.
 * @param {string} raw
 * @returns {string}
 */
function toSafeId(raw) {
  return String(raw).replace(/[^a-zA-Z0-9_-]/g, '_');
}

/**
 * Safely retrieve global localStorage if accessible.
 * @returns {Storage | null}
 */
function getDefaultStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/**
 * XWindowManager orchestrates desktop windows, layouts, persistence,
 * direct-DOM telemetry bindings, keyboard navigation, and accessibility.
 */
export class XWindowManager extends EventTarget {
  #instanceId;
  #root;
  #workspace;
  #panel;
  #taskbar;
  #startBtn;
  #startMenu;
  #tray;
  #trayMenuBtn = null;
  #trayMenu = null;
  #clockEl = null;
  #clockTimeEl = null;
  #clockDateEl = null;
  #clockTimer = null;
  #clockFormat = '24h';
  #announcer;
  #storageKey;
  #storage;
  #minWidth;
  #minHeight;
  #cascadeOffset;
  #keyboardStep;
  #saveDebounceMs;
  #proxyUrl = null;
  #systemAppsConfig = { settings: true, appManager: true };
  #defaultAppIds = [];
  #onResetLayout = null;
  #contextMenuEnabled = true;
  #contextMenuBuilder = null;
  #contextMenuEl = null;
  #contextMenuReturnFocus = null;
  #ownsRoot = false;
  #destroyed = false;

  #apps = new Map();
  #webApps = new Map();
  #windows = new Map();
  #bindings = new Map();
  #telemetryCache = new Map();
  #trayTeardowns = [];

  #topZ = 10;
  #seq = 0;
  #focusedId = null;
  #bounds = null;
  #resizeObserver = null;
  #ac = new AbortController();

  #suppressSave = false;
  #saveTimer = null;
  #pendingSave = false;
  #announceTimer = null;
  #openDockMenu = null;
  #skipNextHandleClick = false;

  /**
   * Zero-boilerplate factory that creates and mounts a complete XWM shell into a container.
   * @param {HTMLElement | string} [target]
   * @param {object} [options]
   * @returns {XWindowManager}
   */
  static mount(target = globalThis.document?.body, options = {}) {
    const doc = globalThis.document;
    if (!doc) {
      throw new Error('XWindowManager.mount requires a browser-like document.');
    }

    const container =
      typeof target === 'string' ? doc.querySelector(target) : target;
    if (!container) {
      throw new TypeError(
        `XWindowManager.mount target not found: ${String(target)}`
      );
    }

    const fullscreen =
      options.fullscreen !== undefined
        ? Boolean(options.fullscreen)
        : container === doc.body;
    const initialTheme = VALID_THEMES.has(options.theme)
      ? options.theme
      : 'dark';
    const initialDesign = VALID_DESIGNS.has(options.design)
      ? options.design
      : 'industrial';
    const panelPosition = options.panelPosition === 'top' ? 'top' : 'bottom';
    const uid = ++instanceCounter;

    const root = doc.createElement('div');
    root.className = 'xwm-root';
    root.dataset.xwmRoot = '';
    root.dataset.xwmTheme = initialTheme;
    root.dataset.xwmDesign = initialDesign;
    if (fullscreen) {
      root.dataset.xwmFullscreen = '';
    }
    if (panelPosition === 'top') {
      root.dataset.xwmPanelPos = 'top';
    }

    const hasMainLandmark = Boolean(doc.querySelector('main'));
    const workspace =
      fullscreen && !hasMainLandmark
        ? doc.createElement('main')
        : doc.createElement('div');
    workspace.className = 'xwm-workspace';
    workspace.dataset.xwmWorkspace = '';
    if (workspace.tagName !== 'MAIN') {
      workspace.setAttribute('role', 'region');
      workspace.setAttribute('aria-label', 'Desktop workspace');
    }

    const announcer = doc.createElement('div');
    announcer.className = 'xwm-sr-only';
    announcer.dataset.xwmAnnouncer = '';
    announcer.setAttribute('aria-live', 'polite');
    announcer.setAttribute('aria-atomic', 'true');

    const startMenu = doc.createElement('div');
    startMenu.className = 'xwm-start-menu';
    startMenu.id = `xwm-start-menu-${uid}`;
    startMenu.setAttribute('role', 'menu');
    startMenu.setAttribute('aria-label', 'Applications');
    startMenu.dataset.xwmStartMenu = '';
    startMenu.hidden = true;

    const panel = fullscreen
      ? doc.createElement('footer')
      : doc.createElement('div');
    panel.className = 'xwm-panel';
    panel.dataset.xwmPanel = '';
    if (panel.tagName !== 'FOOTER') {
      panel.setAttribute('role', 'toolbar');
      panel.setAttribute('aria-label', 'Desktop panel');
    }

    let startBtn = null;
    if (options.showStartButton !== false) {
      startBtn = doc.createElement('button');
      startBtn.type = 'button';
      startBtn.className = 'xwm-start-btn';
      startBtn.dataset.xwmStartBtn = '';
      startBtn.setAttribute('aria-haspopup', 'menu');
      startBtn.setAttribute('aria-expanded', 'false');
      startBtn.setAttribute('aria-controls', startMenu.id);
      startBtn.textContent = options.startLabel ?? 'APPS';
      panel.appendChild(startBtn);
    }

    let taskbar = null;
    if (options.showTaskbar !== false) {
      taskbar = doc.createElement('div');
      taskbar.className = 'xwm-taskbar';
      taskbar.dataset.xwmTaskbar = '';
      taskbar.setAttribute('role', 'toolbar');
      taskbar.setAttribute('aria-label', 'Open windows');
      panel.appendChild(taskbar);
    }

    let tray = null;
    let trayMenuBtn = null;
    let trayMenu = null;
    let clockEl = null;
    if (options.showTray !== false) {
      tray = doc.createElement('div');
      tray.className = 'xwm-tray';
      tray.dataset.xwmTray = '';
      panel.appendChild(tray);
    }

    if (options.showTrayMenu !== false && tray) {
      trayMenu = doc.createElement('div');
      trayMenu.className = 'xwm-tray-menu';
      trayMenu.id = `xwm-tray-menu-${uid}`;
      trayMenu.setAttribute('role', 'menu');
      trayMenu.setAttribute('aria-label', 'Window layout and desktop actions');
      trayMenu.dataset.xwmTrayMenu = '';
      trayMenu.hidden = true;
    }

    if (panelPosition === 'top') {
      root.append(panel, workspace, startMenu, announcer);
    } else {
      root.append(workspace, startMenu, panel, announcer);
    }
    if (trayMenu) {
      root.appendChild(trayMenu);
    }

    container.appendChild(root);

    if (tray && Array.isArray(options.trayBadges)) {
      // Populated after XWindowManager instantiation below
    }

    if (tray && options.showTrayMenu !== false) {
      trayMenuBtn = doc.createElement('button');
      trayMenuBtn.type = 'button';
      trayMenuBtn.className = 'xwm-tray-menu-btn';
      trayMenuBtn.dataset.xwmTrayMenuBtn = '';
      trayMenuBtn.setAttribute('aria-haspopup', 'menu');
      trayMenuBtn.setAttribute('aria-expanded', 'false');
      if (trayMenu) {
        trayMenuBtn.setAttribute('aria-controls', trayMenu.id);
      }
      trayMenuBtn.setAttribute(
        'aria-label',
        'Window layout and desktop actions'
      );
      trayMenuBtn.title = 'Window layout and desktop actions';
      const menuIcon = createIconEl(doc, ICON_TRAY_MENU);
      if (menuIcon) {
        trayMenuBtn.appendChild(menuIcon);
      } else {
        trayMenuBtn.textContent = 'WIN';
      }
    }

    if (tray && options.showClock !== false) {
      clockEl = doc.createElement('div');
      clockEl.className = 'xwm-tray-clock';
      clockEl.dataset.xwmTrayClock = '';
      clockEl.setAttribute('aria-label', 'Current time and date');

      const timeEl = doc.createElement('span');
      timeEl.className = 'xwm-clock-time';
      timeEl.dataset.xwmClockTime = '';

      const dateEl = doc.createElement('span');
      dateEl.className = 'xwm-clock-date';
      dateEl.dataset.xwmClockDate = '';

      clockEl.append(timeEl, dateEl);
    }

    const wm = new XWindowManager({
      ...options,
      root,
      workspace,
      panel,
      taskbar,
      startBtn,
      startMenu,
      tray,
      trayMenuBtn,
      trayMenu,
      clockEl,
      announcer,
      theme: options.theme,
      design: options.design,
      panelPosition: options.panelPosition,
      fullscreen,
      [INTERNAL_MOUNT]: { uid },
    });

    wm.#ownsRoot = true;

    if (tray && Array.isArray(options.trayBadges)) {
      for (const badge of options.trayBadges) {
        if (!badge || !badge.telemetryKey) continue;
        const badgeEl = doc.createElement('span');
        badgeEl.className = 'xwm-tray-badge';

        const labelEl = doc.createElement('span');
        labelEl.textContent = badge.label ? `${badge.label} ` : '';

        const valueEl = doc.createElement('strong');
        valueEl.dataset.xwmTelemetry = String(badge.telemetryKey);
        valueEl.textContent =
          badge.initialValue !== undefined ? String(badge.initialValue) : '--';

        badgeEl.append(labelEl, valueEl);
        tray.appendChild(badgeEl);

        const unbind = wm.bindTelemetry(badge.telemetryKey, valueEl, {
          format: badge.format,
        });
        wm.#trayTeardowns.push(unbind);
      }
    }

    if (tray && Array.isArray(options.trayActions)) {
      for (const action of options.trayActions) {
        if (!action || typeof action.label !== 'string') continue;
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = 'xwm-panel-action';
        btn.dataset.xwmTrayAction = String(
          action.id ?? action.label.toLowerCase().replace(/\s+/g, '-')
        );
        btn.textContent = action.label;
        if (action.title) {
          btn.title = action.title;
        }
        if (typeof action.onClick === 'function') {
          btn.addEventListener(
            'click',
            (ev) => action.onClick(wm, ev),
            { signal: wm.#ac.signal }
          );
        }
        tray.appendChild(btn);
      }
    }

    if (tray && trayMenuBtn) {
      tray.appendChild(trayMenuBtn);
    }
    if (tray && clockEl) {
      tray.appendChild(clockEl);
    }

    return wm;
  }

  /**
   * Create an XWindowManager bound to an existing DOM shell or via XWindowManager.mount().
   * @param {object} config
   */
  constructor(config = {}) {
    super();

    if (!config || !config.workspace) {
      throw new TypeError('XWindowManager requires a workspace element.');
    }

    const internalMount = config[INTERNAL_MOUNT];
    this.#instanceId = internalMount ? internalMount.uid : ++instanceCounter;

    this.#workspace = config.workspace;
    this.#root =
      config.root || this.#workspace.parentElement || this.#workspace;
    this.#taskbar = config.taskbar || null;
    this.#startBtn = config.startBtn || null;
    this.#startMenu = config.startMenu || null;

    this.#panel =
      config.panel ||
      this.#taskbar?.parentElement ||
      this.#startBtn?.parentElement ||
      null;
    this.#tray =
      config.tray ||
      this.#panel?.querySelector('#xwm-tray, [data-xwm-tray], .xwm-tray') ||
      null;
    this.#trayMenuBtn =
      config.trayMenuBtn ||
      this.#tray?.querySelector('[data-xwm-tray-menu-btn]') ||
      null;
    this.#trayMenu =
      config.trayMenu ||
      this.#root.querySelector('[data-xwm-tray-menu]') ||
      null;
    this.#clockEl =
      config.clockEl ||
      this.#tray?.querySelector('[data-xwm-tray-clock]') ||
      null;
    this.#clockFormat = config.clockFormat === '12h' ? '12h' : '24h';

    if (Array.isArray(config.defaultApps)) {
      this.#defaultAppIds = [...config.defaultApps];
    }
    if (typeof config.onResetLayout === 'function') {
      this.#onResetLayout = config.onResetLayout;
    }
    if (config.contextMenu === false) {
      this.#contextMenuEnabled = false;
    } else if (typeof config.contextMenu === 'function') {
      this.#contextMenuEnabled = true;
      this.#contextMenuBuilder = config.contextMenu;
    } else {
      this.#contextMenuEnabled = true;
    }

    this.#storageKey = config.storageKey ?? 'xwm_desktop_layout_v1';
    if ('storage' in config) {
      this.#storage = config.storage ?? null;
    } else {
      this.#storage = getDefaultStorage();
    }

    this.#minWidth = Number.isFinite(config.minWidth)
      ? Math.max(120, config.minWidth)
      : 260;
    this.#minHeight = Number.isFinite(config.minHeight)
      ? Math.max(80, config.minHeight)
      : 160;
    this.#cascadeOffset = Number.isFinite(config.cascadeOffset)
      ? config.cascadeOffset
      : 24;
    this.#keyboardStep = Number.isFinite(config.keyboardStep)
      ? Math.max(1, config.keyboardStep)
      : 16;
    this.#saveDebounceMs = Number.isFinite(config.saveDebounceMs)
      ? Math.max(0, config.saveDebounceMs)
      : 120;

    if ('proxyUrl' in config) {
      this.#proxyUrl =
        typeof config.proxyUrl === 'string' && config.proxyUrl.trim()
          ? config.proxyUrl.trim().replace(/\/+$/, '')
          : null;
    } else {
      this.#proxyUrl = getDefaultProxyUrl();
    }

    if (config.systemApps === false) {
      this.#systemAppsConfig = { settings: false, appManager: false };
    } else if (config.systemApps && typeof config.systemApps === 'object') {
      this.#systemAppsConfig = {
        settings: config.systemApps.settings !== false,
        appManager: config.systemApps.appManager !== false,
      };
    } else {
      this.#systemAppsConfig = { settings: true, appManager: true };
    }

    this.#enhanceShellDom(config);
    this.#loadPersistedPrefs(config);
    this.#setupAnnouncer(config.announcer || null);
    this.#setupClock();
    this.#registerSystemApps();
    this.#loadPersistedWebApps();
    this.#initGlobalEvents();
    this.#syncBounds();
  }

  /**
   * Register a reusable desktop application definition. Chainable.
   * @param {object} appDef
   * @returns {XWindowManager}
   */
  registerApp(appDef) {
    this.#assertAlive();
    if (!appDef || typeof appDef.id !== 'string' || !appDef.id.trim()) {
      throw new TypeError('registerApp requires a non-empty string "id".');
    }
    if (typeof appDef.title !== 'string' || !appDef.title.trim()) {
      throw new TypeError('registerApp requires a non-empty string "title".');
    }

    const defaultRect = {
      x: 32,
      y: 32,
      w: 560,
      h: 380,
      ...appDef.defaultRect,
    };

    const config = {
      id: appDef.id,
      title: appDef.title,
      category: appDef.category || 'System',
      icon: sanitizeIconUrl(appDef.icon),
      system: Boolean(appDef.system),
      url: typeof appDef.url === 'string' ? appDef.url : null,
      defaultRect,
      minWidth: Number.isFinite(appDef.minWidth)
        ? Math.max(120, appDef.minWidth)
        : this.#minWidth,
      minHeight: Number.isFinite(appDef.minHeight)
        ? Math.max(80, appDef.minHeight)
        : this.#minHeight,
      maxWidth: Number.isFinite(appDef.maxWidth) ? appDef.maxWidth : Infinity,
      maxHeight: Number.isFinite(appDef.maxHeight) ? appDef.maxHeight : Infinity,
      singleton: appDef.singleton !== false,
      resizable: appDef.resizable !== false,
      draggable: appDef.draggable !== false,
      closable: appDef.closable !== false,
      minimizable: appDef.minimizable !== false,
      maximizable: appDef.maximizable !== false,
      serializeState:
        typeof appDef.serializeState === 'function'
          ? appDef.serializeState
          : null,
      onMount:
        typeof appDef.onMount === 'function' ? appDef.onMount : () => {},
      onResize: typeof appDef.onResize === 'function' ? appDef.onResize : null,
      onFocus: typeof appDef.onFocus === 'function' ? appDef.onFocus : null,
      onBlur: typeof appDef.onBlur === 'function' ? appDef.onBlur : null,
      onBeforeClose:
        typeof appDef.onBeforeClose === 'function'
          ? appDef.onBeforeClose
          : null,
      onDestroy:
        typeof appDef.onDestroy === 'function' ? appDef.onDestroy : null,
    };

    this.#apps.set(config.id, config);
    this.#renderStartMenu();
    this.#emit('app:register', { appId: config.id });
    return this;
  }

  /**
   * Unregister an application definition, optionally closing open instances.
   * @param {string} appId
   * @param {{ closeOpen?: boolean }} [options]
   * @returns {boolean}
   */
  unregisterApp(appId, { closeOpen = false } = {}) {
    this.#assertAlive();
    if (!this.#apps.has(appId)) return false;

    if (closeOpen) {
      for (const [winId, win] of [...this.#windows.entries()]) {
        if (win.state.appId === appId) {
          this.close(winId, { force: true });
        }
      }
    }

    this.#apps.delete(appId);
    this.#renderStartMenu();
    this.#emit('app:unregister', { appId });
    return true;
  }

  /**
   * Return registered application metadata.
   * @param {{ includeSystem?: boolean }} [options]
   * @returns {Array<{ id: string, title: string, category: string, icon: string | null, system: boolean, singleton: boolean, defaultRect: object }>}
   */
  getApps({ includeSystem = true } = {}) {
    return [...this.#apps.values()]
      .filter((app) => includeSystem || !app.system)
      .map((app) => ({
        id: app.id,
        title: app.title,
        category: app.category,
        icon: app.icon,
        system: app.system,
        singleton: app.singleton,
        defaultRect: { ...app.defaultRect },
      }));
  }

  /**
   * Open an application window, or focus/restore it when singleton is enabled.
   * @param {string} appId
   * @param {object} [overrides]
   * @returns {object}
   */
  open(appId, overrides = {}) {
    this.#assertAlive();
    const app = this.#apps.get(appId);
    if (!app) {
      throw new Error(`Unknown XWM app: ${appId}`);
    }

    if (app.singleton && this.#windows.has(appId)) {
      const existing = this.#windows.get(appId);
      if (existing.state.mode === 'minimized') {
        this.setMode(appId, existing.state.prevMode || 'normal');
      }
      this.focus(appId);
      return existing.handle;
    }

    let winId;
    if (app.singleton) {
      winId = appId;
    } else if (
      typeof overrides.id === 'string' &&
      overrides.id &&
      !this.#windows.has(overrides.id)
    ) {
      winId = overrides.id;
      const prefix = `${appId}_`;
      if (winId.startsWith(prefix)) {
        const suffix = Number.parseInt(winId.slice(prefix.length), 10);
        if (Number.isFinite(suffix) && suffix > this.#seq) {
          this.#seq = suffix;
        }
      }
    } else {
      do {
        winId = `${appId}_${++this.#seq}`;
      } while (this.#windows.has(winId));
    }

    const hasExplicitCoords =
      overrides.x !== undefined || overrides.y !== undefined;
    const offset = hasExplicitCoords
      ? 0
      : (this.#windows.size % 6) * this.#cascadeOffset;

    this.#syncBounds();
    const rect = this.#clampRect(
      {
        x: (overrides.x ?? app.defaultRect.x) + offset,
        y: (overrides.y ?? app.defaultRect.y) + offset,
        w: overrides.w ?? app.defaultRect.w,
        h: overrides.h ?? app.defaultRect.h,
      },
      app
    );

    const requestedMode =
      overrides.mode === 'minimized' || overrides.mode === 'maximized'
        ? overrides.mode
        : 'normal';
    const prevMode =
      overrides.prevMode === 'maximized' ? 'maximized' : 'normal';
    const restoreRect = this.#clampRect(overrides.restoreRect || rect, app);

    const state = {
      id: winId,
      appId,
      title:
        typeof overrides.title === 'string' && overrides.title
          ? overrides.title
          : app.title,
      ...rect,
      zIndex: ++this.#topZ,
      mode: requestedMode,
      prevMode,
      restoreRect,
    };

    const instance = this.#createWindowElement(app, state);
    const ctx = this.#createMountContext(instance, overrides);
    instance.ctx = ctx;
    instance.handle = this.#createWindowHandle(instance);

    this.#windows.set(winId, instance);
    this.#workspace.appendChild(instance.el);
    if (this.#taskbar && instance.taskbarPill) {
      this.#taskbar.appendChild(instance.taskbarPill);
    }

    this.#applyGeometry(instance);
    this.#syncWindowControlStates(instance);

    try {
      const cleanup = app.onMount(instance.body, ctx);
      if (typeof cleanup === 'function') {
        instance.cleanup = cleanup;
      }
    } catch (err) {
      instance.ac.abort();
      for (const fn of instance.teardowns) {
        try {
          fn();
        } catch {
          // Best-effort cleanup on failed mount
        }
      }
      instance.el.remove();
      instance.taskbarPill?.remove();
      this.#windows.delete(winId);
      throw err;
    }

    if (state.mode !== 'minimized') {
      this.focus(winId);
    } else if (instance.taskbarPill) {
      instance.taskbarPill.classList.add('is-minimized');
    }

    this.#emit('window:open', {
      winId,
      appId,
      state: { ...state, restoreRect: { ...state.restoreRect } },
    });
    this.#announce(`Opened ${state.title}`);
    this.saveLayout();
    return instance.handle;
  }

  /**
   * Close a window by ID. Returns true if closed, false if canceled or not found.
   * @param {string} winId
   * @param {{ force?: boolean }} [options]
   * @returns {boolean}
   */
  close(winId, { force = false } = {}) {
    const win = this.#windows.get(winId);
    if (!win) return false;

    if (!force) {
      if (!win.app.closable) return false;

      if (win.app.onBeforeClose) {
        const allowed = win.app.onBeforeClose(win.body, win.ctx);
        if (allowed === false) return false;
      }

      for (const hook of win.hooks.beforeClose) {
        if (hook(win.body, win.ctx) === false) return false;
      }

      const cancelableEvent = new CustomEvent('window:beforeclose', {
        detail: { winId, appId: win.state.appId },
        cancelable: true,
      });
      if (!this.dispatchEvent(cancelableEvent)) {
        return false;
      }
    }

    if (this.#openDockMenu?.winId === winId) {
      this.#closeDockMenu();
    this.#setTrayMenuOpen(false);
    this.closeContextMenu(false);

    if (this.#clockTimer !== null) {
      clearInterval(this.#clockTimer);
      this.#clockTimer = null;
    }
    }

    win.cancelInteraction?.();
    win.ac.abort();

    if (typeof win.cleanup === 'function') {
      win.cleanup();
    }
    for (const fn of win.teardowns) {
      fn();
    }
    for (const hook of win.hooks.destroy) {
      hook(win.body, win.ctx);
    }
    if (win.app.onDestroy) {
      win.app.onDestroy(win.body, win.ctx);
    }

    const closedTitle = win.state.title;
    const closedAppId = win.state.appId;

    win.el.remove();
    win.taskbarPill?.remove();
    this.#windows.delete(winId);

    if (this.#focusedId === winId) {
      this.#focusedId = null;
      const next = this.#getTopWindow();
      if (next) {
        this.focus(next.state.id);
      }
    }

    this.#emit('window:close', { winId, appId: closedAppId });
    this.#announce(`Closed ${closedTitle}`);
    this.saveLayout();
    return true;
  }

  /**
   * Focus a non-minimized window in O(1) time.
   * @param {string} winId
   * @returns {boolean}
   */
  focus(winId) {
    const win = this.#windows.get(winId);
    if (!win || win.state.mode === 'minimized') return false;

    if (this.#topZ > 1000) {
      this.#renormalizeZStack();
    }

    const prevId = this.#focusedId;
    if (prevId && prevId !== winId) {
      const prev = this.#windows.get(prevId);
      if (prev) {
        prev.el.classList.remove('is-focused');
        if (prev.taskbarPill) {
          prev.taskbarPill.classList.remove('is-active');
          prev.taskbarPill.setAttribute('aria-pressed', 'false');
        }
        if (prev.app.onBlur) prev.app.onBlur(prev.body, prev.ctx);
        for (const hook of prev.hooks.blur) {
          hook(prev.body, prev.ctx);
        }
        this.#emit('window:blur', { winId: prevId, appId: prev.state.appId });
      }
    }

    const alreadyFocused = prevId === winId;
    win.state.zIndex = ++this.#topZ;
    win.el.style.zIndex = String(win.state.zIndex);
    this.#focusedId = winId;

    win.el.classList.add('is-focused');
    if (win.taskbarPill) {
      win.taskbarPill.classList.add('is-active');
      win.taskbarPill.setAttribute('aria-pressed', 'true');
    }

    if (!alreadyFocused) {
      if (win.app.onFocus) win.app.onFocus(win.body, win.ctx);
      for (const hook of win.hooks.focus) {
        hook(win.body, win.ctx);
      }
      this.#emit('window:focus', { winId, appId: win.state.appId });
    }

    return true;
  }

  /**
   * Transition a window between 'normal', 'minimized', and 'maximized'.
   * @param {string} winId
   * @param {'normal' | 'minimized' | 'maximized'} nextMode
   */
  setMode(winId, nextMode) {
    const win = this.#windows.get(winId);
    if (!win) return;
    if (
      nextMode !== 'normal' &&
      nextMode !== 'minimized' &&
      nextMode !== 'maximized'
    ) {
      throw new TypeError(`Invalid window mode: ${String(nextMode)}`);
    }

    const { state } = win;
    if (state.mode === nextMode) return;
    if (nextMode === 'minimized' && !win.app.minimizable) return;
    if (nextMode === 'maximized' && !win.app.maximizable) return;

    const prevMode = state.mode;

    if (prevMode === 'normal' && nextMode !== 'normal') {
      state.restoreRect = { x: state.x, y: state.y, w: state.w, h: state.h };
    }

    if (nextMode === 'minimized') {
      state.prevMode = prevMode === 'maximized' ? 'maximized' : 'normal';
    } else if (nextMode === 'normal') {
      this.#syncBounds();
      Object.assign(state, this.#clampRect(state.restoreRect, win.app));
    }

    state.mode = nextMode;
    win.el.dataset.mode = nextMode;
    this.#applyGeometry(win);
    this.#syncWindowControlStates(win);

    if (nextMode !== 'minimized') {
      this.focus(winId);
      this.#notifyResize(win);
    } else if (this.#focusedId === winId) {
      this.#focusedId = null;
      if (win.app.onBlur) win.app.onBlur(win.body, win.ctx);
      for (const hook of win.hooks.blur) {
        hook(win.body, win.ctx);
      }
      this.#emit('window:blur', { winId, appId: win.state.appId });
      const next = this.#getTopWindow();
      if (next) this.focus(next.state.id);
    }

    this.#emit('window:mode', {
      winId,
      appId: win.state.appId,
      mode: nextMode,
      prevMode,
    });
    this.#announce(`${state.title} ${nextMode}`);
    this.saveLayout();
  }

  /**
   * Toggle minimize/focus behavior from taskbar interaction.
   * @param {string} winId
   */
  toggleMinimize(winId) {
    const win = this.#windows.get(winId);
    if (!win) return;
    if (win.state.mode === 'minimized') {
      this.setMode(winId, win.state.prevMode || 'normal');
    } else if (this.#focusedId !== winId) {
      this.focus(winId);
    } else if (win.app.minimizable) {
      this.setMode(winId, 'minimized');
    }
  }

  /**
   * Toggle between 'maximized' and 'normal' mode.
   * @param {string} winId
   */
  toggleMaximize(winId) {
    const win = this.#windows.get(winId);
    if (!win) return;
    if (win.state.mode === 'maximized') {
      this.setMode(winId, 'normal');
    } else if (win.app.maximizable) {
      this.setMode(winId, 'maximized');
    }
  }

  /**
   * Update a window's title and taskbar label in O(1) time.
   * @param {string} winId
   * @param {string} title
   */
  setTitle(winId, title) {
    const win = this.#windows.get(winId);
    if (!win) return;
    const nextTitle = String(title);
    win.state.title = nextTitle;
    win.titleEl.textContent = nextTitle;
    if (win.taskbarPill) {
      if (win.taskbarLabel) {
        win.taskbarLabel.textContent = nextTitle;
      } else {
        win.taskbarPill.textContent = nextTitle;
      }
      win.taskbarPill.title = nextTitle;
    }
    this.#updateWindowLabels(win);
  }

  /**
   * Programmatically move and/or resize a window within workspace bounds.
   * @param {string} winId
   * @param {{ x?: number, y?: number, w?: number, h?: number }} partialRect
   */
  setRect(winId, partialRect = {}) {
    const win = this.#windows.get(winId);
    if (!win) return;

    this.#syncBounds();
    const prev = {
      x: win.state.x,
      y: win.state.y,
      w: win.state.w,
      h: win.state.h,
    };

    const next = this.#clampRect(
      {
        x: partialRect.x ?? prev.x,
        y: partialRect.y ?? prev.y,
        w: partialRect.w ?? prev.w,
        h: partialRect.h ?? prev.h,
      },
      win.app
    );

    Object.assign(win.state, next);
    if (win.state.mode === 'normal') {
      win.state.restoreRect = { ...next };
    }
    this.#applyGeometry(win);

    const moved = next.x !== prev.x || next.y !== prev.y;
    const resized = next.w !== prev.w || next.h !== prev.h;

    if (moved) {
      this.#emit('window:move', {
        winId,
        appId: win.state.appId,
        rect: { ...next },
      });
    }
    if (resized) {
      this.#notifyResize(win);
      this.#emit('window:resize', {
        winId,
        appId: win.state.appId,
        rect: { ...next },
      });
    }
    if (moved || resized) {
      this.saveLayout();
    }
  }

  /**
   * Read the current geometry of a window.
   * @param {string} winId
   * @returns {{ x: number, y: number, w: number, h: number } | null}
   */
  getRect(winId) {
    const win = this.#windows.get(winId);
    if (!win) return null;
    return {
      x: win.state.x,
      y: win.state.y,
      w: win.state.w,
      h: win.state.h,
    };
  }

  /**
   * Return a live handle for an open window, or null.
   * @param {string} winId
   * @returns {object | null}
   */
  getWindow(winId) {
    return this.#windows.get(winId)?.handle ?? null;
  }

  /**
   * Snap or dock a window to a predefined workspace zone.
   * @param {string} winId
   * @param {'left'|'right'|'top'|'bottom'|'top-left'|'top-right'|'bottom-left'|'bottom-right'|'center'|'maximize'} zone
   */
  snapWindow(winId, zone) {
    const win = this.#windows.get(winId);
    if (!win) return;

    if (zone === 'maximize') {
      this.setMode(winId, 'maximized');
      return;
    }

    this.#syncBounds();
    const bounds = this.#getBounds();
    const bw = Math.max(this.#minWidth, Math.floor(bounds.width));
    const bh = Math.max(this.#minHeight, Math.floor(bounds.height));
    const halfW = Math.floor(bw / 2);
    const halfH = Math.floor(bh / 2);

    let rect;
    switch (zone) {
      case 'left':
        rect = { x: 0, y: 0, w: halfW, h: bh };
        break;
      case 'right':
        rect = { x: halfW, y: 0, w: bw - halfW, h: bh };
        break;
      case 'top':
        rect = { x: 0, y: 0, w: bw, h: halfH };
        break;
      case 'bottom':
        rect = { x: 0, y: halfH, w: bw, h: bh - halfH };
        break;
      case 'top-left':
        rect = { x: 0, y: 0, w: halfW, h: halfH };
        break;
      case 'top-right':
        rect = { x: halfW, y: 0, w: bw - halfW, h: halfH };
        break;
      case 'bottom-left':
        rect = { x: 0, y: halfH, w: halfW, h: bh - halfH };
        break;
      case 'bottom-right':
        rect = { x: halfW, y: halfH, w: bw - halfW, h: bh - halfH };
        break;
      case 'center': {
        const curW = Math.min(win.state.w, bw);
        const curH = Math.min(win.state.h, bh);
        rect = {
          x: Math.round((bw - curW) / 2),
          y: Math.round((bh - curH) / 2),
          w: curW,
          h: curH,
        };
        break;
      }
      default:
        throw new TypeError(`Unknown snap zone: ${String(zone)}`);
    }

    if (win.state.mode !== 'normal') {
      win.state.mode = 'normal';
      win.el.dataset.mode = 'normal';
      this.#syncWindowControlStates(win);
      this.#emit('window:mode', {
        winId,
        appId: win.state.appId,
        mode: 'normal',
        prevMode: win.state.prevMode,
      });
    }

    this.focus(winId);
    this.setRect(winId, rect);
    this.#announce(`${win.state.title} docked ${zone}`);
  }

  /**
   * Automatically arrange all visible windows into a non-overlapping layout.
   * @param {'grid' | 'horizontal' | 'vertical'} [strategy]
   */
  tileWindows(strategy = 'grid') {
    const visible = [...this.#windows.values()].filter(
      (w) => w.state.mode !== 'minimized'
    );
    if (visible.length === 0) return;

    this.#syncBounds();
    const bounds = this.#getBounds();
    const bw = Math.max(this.#minWidth, Math.floor(bounds.width));
    const bh = Math.max(this.#minHeight, Math.floor(bounds.height));

    let cols;
    let rows;
    if (strategy === 'horizontal') {
      cols = visible.length;
      rows = 1;
    } else if (strategy === 'vertical') {
      cols = 1;
      rows = visible.length;
    } else {
      cols = Math.ceil(Math.sqrt(visible.length));
      rows = Math.ceil(visible.length / cols);
    }

    const cellW = Math.floor(bw / cols);
    const cellH = Math.floor(bh / rows);

    this.#suppressSave = true;
    try {
      visible.forEach((win, idx) => {
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const isLastCol = col === cols - 1 || idx === visible.length - 1;
        const rawW = isLastCol ? bw - col * cellW : cellW;
        const rawH = row === rows - 1 ? bh - row * cellH : cellH;

        win.state.mode = 'normal';
        win.el.dataset.mode = 'normal';
        Object.assign(
          win.state,
          this.#clampRect(
            { x: col * cellW, y: row * cellH, w: rawW, h: rawH },
            win.app
          )
        );
        win.state.restoreRect = {
          x: win.state.x,
          y: win.state.y,
          w: win.state.w,
          h: win.state.h,
        };
        this.#applyGeometry(win);
        this.#syncWindowControlStates(win);
        this.#notifyResize(win);
      });
    } finally {
      this.#suppressSave = false;
    }

    this.#emit('layout:tile', {
      strategy,
      count: visible.length,
    });
    this.#announce(`Tiled ${visible.length} windows`);
    this.saveLayout();
  }

  /**
   * Cascade all visible windows diagonally across the workspace.
   * @param {number} [step]
   */
  cascadeWindows(step = 28) {
    const visible = [...this.#windows.values()].filter(
      (w) => w.state.mode !== 'minimized'
    );
    if (visible.length === 0) return;

    this.#syncBounds();
    this.#suppressSave = true;
    try {
      visible.forEach((win, idx) => {
        const offset = 16 + (idx % 8) * step;
        win.state.mode = 'normal';
        win.el.dataset.mode = 'normal';
        Object.assign(
          win.state,
          this.#clampRect(
            {
              x: offset,
              y: offset,
              w: win.app.defaultRect.w,
              h: win.app.defaultRect.h,
            },
            win.app
          )
        );
        win.state.restoreRect = {
          x: win.state.x,
          y: win.state.y,
          w: win.state.w,
          h: win.state.h,
        };
        this.#applyGeometry(win);
        this.#syncWindowControlStates(win);
        this.#notifyResize(win);
        this.focus(win.state.id);
      });
    } finally {
      this.#suppressSave = false;
    }

    this.#emit('layout:tile', {
      strategy: 'cascade',
      count: visible.length,
    });
    this.#announce(`Cascaded ${visible.length} windows`);
    this.saveLayout();
  }

  /**
   * Minimize every minimizable window.
   */
  minimizeAll() {
    this.#suppressSave = true;
    try {
      for (const winId of [...this.#windows.keys()]) {
        const win = this.#windows.get(winId);
        if (win && win.state.mode !== 'minimized' && win.app.minimizable) {
          this.setMode(winId, 'minimized');
        }
      }
    } finally {
      this.#suppressSave = false;
    }
    this.saveLayout();
  }

  /**
   * Close all open windows.
   * @param {{ force?: boolean }} [options]
   */
  closeAll({ force = false } = {}) {
    this.#suppressSave = true;
    try {
      for (const winId of [...this.#windows.keys()]) {
        this.close(winId, { force });
      }
    } finally {
      this.#suppressSave = false;
    }
    this.saveLayout();
  }

  /**
   * Bind a DOM element to a telemetry key for O(1) direct text updates.
   * @param {string} key
   * @param {Element} element
   * @param {{ format?: (value: unknown) => string }} [options]
   * @returns {() => void}
   */
  bindTelemetry(key, element, options = {}) {
    this.#assertAlive();
    if (!element) {
      throw new TypeError('bindTelemetry requires a target DOM element.');
    }

    const entry = {
      el: element,
      format: typeof options.format === 'function' ? options.format : null,
    };

    let targets = this.#bindings.get(key);
    if (!targets) {
      targets = new Set();
      this.#bindings.set(key, targets);
    }
    targets.add(entry);

    if (this.#telemetryCache.has(key)) {
      const cached = this.#telemetryCache.get(key);
      const formatted = entry.format ? entry.format(cached) : String(cached);
      if (element.textContent !== formatted) {
        element.textContent = formatted;
      }
    }

    return () => {
      const set = this.#bindings.get(key);
      if (!set) return;
      set.delete(entry);
      if (set.size === 0) {
        this.#bindings.delete(key);
      }
    };
  }

  /**
   * Push a new telemetry value to all bound DOM nodes, skipping unchanged text writes.
   * @param {string} key
   * @param {unknown} value
   */
  pushTelemetry(key, value) {
    this.#telemetryCache.set(key, value);
    const targets = this.#bindings.get(key);
    if (targets) {
      for (const entry of targets) {
        const text = entry.format ? entry.format(value) : String(value);
        if (entry.el.textContent !== text) {
          entry.el.textContent = text;
        }
      }
    }
    this.#emit('telemetry:update', { key, value });
  }

  /**
   * Push multiple telemetry key/value pairs in one batch.
   * @param {Record<string, unknown>} record
   */
  pushTelemetryBatch(record) {
    if (!record || typeof record !== 'object') return;
    for (const [key, value] of Object.entries(record)) {
      this.pushTelemetry(key, value);
    }
  }

  /**
   * Read the latest cached value for a telemetry key.
   * @param {string} key
   * @returns {unknown}
   */
  getTelemetry(key) {
    return this.#telemetryCache.get(key);
  }

  /**
   * Serialize the current window layout and optional per-app state.
   * @returns {{ version: number, windows: Array<object> }}
   */
  exportLayout() {
    return {
      version: STORAGE_VERSION,
      windows: [...this.#windows.values()].map((win) => {
        const saved = {
          ...win.state,
          restoreRect: { ...win.state.restoreRect },
        };
        if (win.app.serializeState) {
          saved.savedState = win.app.serializeState(win.body, win.ctx);
        }
        return saved;
      }),
    };
  }

  /**
   * Persist the current layout to the configured storage adapter (debounced by default).
   * @param {{ immediate?: boolean }} [options]
   */
  saveLayout({ immediate = false } = {}) {
    if (this.#suppressSave || !this.#storage || this.#destroyed) return;

    this.#pendingSave = true;
    if (this.#saveTimer !== null) {
      clearTimeout(this.#saveTimer);
      this.#saveTimer = null;
    }

    if (immediate || this.#saveDebounceMs === 0) {
      this.#flushSave();
      return;
    }

    this.#saveTimer = setTimeout(() => {
      this.#saveTimer = null;
      this.#flushSave();
    }, this.#saveDebounceMs);
  }

  /**
   * Load a serialized layout payload into the workspace.
   * @param {{ version: number, windows: Array<object> }} payload
   * @param {string[]} [fallbackAppIds]
   * @returns {boolean}
   */
  importLayout(payload, fallbackAppIds = []) {
    this.#assertAlive();
    let restoredAny = false;

    if (
      payload &&
      payload.version === STORAGE_VERSION &&
      Array.isArray(payload.windows)
    ) {
      const sorted = [...payload.windows].sort(
        (a, b) => (a?.zIndex ?? 0) - (b?.zIndex ?? 0)
      );

      this.#suppressSave = true;
      try {
        for (const winId of [...this.#windows.keys()]) {
          this.close(winId, { force: true });
        }

        for (const saved of sorted) {
          if (!saved || !this.#apps.has(saved.appId)) continue;
          const handle = this.open(saved.appId, saved);
          const win = this.#windows.get(handle.winId);
          if (win) {
            win.state.mode =
              saved.mode === 'minimized' || saved.mode === 'maximized'
                ? saved.mode
                : 'normal';
            win.state.prevMode =
              saved.prevMode === 'maximized' ? 'maximized' : 'normal';
            win.state.restoreRect = this.#clampRect(
              saved.restoreRect || saved,
              win.app
            );
            win.el.dataset.mode = win.state.mode;
            this.#applyGeometry(win);
            this.#syncWindowControlStates(win);
          }
          restoredAny = true;
        }
      } finally {
        this.#suppressSave = false;
      }
    }

    if (!restoredAny && Array.isArray(fallbackAppIds)) {
      this.#suppressSave = true;
      try {
        for (const id of fallbackAppIds) {
          this.open(id);
        }
      } finally {
        this.#suppressSave = false;
      }
    }

    const top = this.#getTopWindow();
    if (top) {
      this.focus(top.state.id);
    }

    this.#emit('layout:restore', {
      restored: restoredAny,
      count: this.#windows.size,
    });
    this.saveLayout({ immediate: true });
    return restoredAny;
  }

  /**
   * Restore window layout from storage or open fallback apps.
   * @param {string[]} [fallbackAppIds]
   * @returns {boolean}
   */
  restoreLayout(fallbackAppIds = []) {
    this.#assertAlive();
    if (
      this.#defaultAppIds.length === 0 &&
      Array.isArray(fallbackAppIds) &&
      fallbackAppIds.length > 0
    ) {
      this.#defaultAppIds = [...fallbackAppIds];
    }
    try {
      if (!this.#storage) {
        throw new Error('Storage disabled');
      }
      const raw = this.#storage.getItem(this.#storageKey);
      if (!raw) {
        throw new Error('No saved layout');
      }
      const parsed = JSON.parse(raw);
      return this.importLayout(parsed, fallbackAppIds);
    } catch {
      this.#suppressSave = true;
      try {
        for (const id of fallbackAppIds) {
          this.open(id);
        }
      } finally {
        this.#suppressSave = false;
      }
      const top = this.#getTopWindow();
      if (top) {
        this.focus(top.state.id);
      }
      this.#emit('layout:restore', {
        restored: false,
        count: this.#windows.size,
      });
      this.saveLayout({ immediate: true });
      return false;
    }
  }

  /**
   * Clear saved layout and reopen the default application set.
   * @param {string[]} [defaultAppIds]
   */
  resetLayout(defaultAppIds = []) {
    this.#assertAlive();
    const resolvedDefaults =
      Array.isArray(defaultAppIds) && defaultAppIds.length > 0
        ? defaultAppIds
        : this.#defaultAppIds;
    if (Array.isArray(defaultAppIds) && defaultAppIds.length > 0) {
      this.#defaultAppIds = [...defaultAppIds];
    }
    if (this.#saveTimer !== null) {
      clearTimeout(this.#saveTimer);
      this.#saveTimer = null;
    }
    this.#pendingSave = false;
    try {
      this.#storage?.removeItem(this.#storageKey);
    } catch {
      // Ignore storage errors
    }

    this.#suppressSave = true;
    try {
      for (const id of [...this.#windows.keys()]) {
        this.close(id, { force: true });
      }
      for (const id of resolvedDefaults) {
        this.open(id);
      }
    } finally {
      this.#suppressSave = false;
    }

    this.saveLayout({ immediate: true });
  }

  /**
   * Set the active visual theme preset on the desktop root.
   * @param {'dark' | 'light' | 'high-contrast'} theme
   */
  setTheme(theme) {
    this.#assertAlive();
    if (!VALID_THEMES.has(theme)) {
      throw new TypeError(
        `Invalid theme "${String(theme)}". Expected one of: ${XWM_THEMES.join(', ')}.`
      );
    }
    this.#root.dataset.xwmTheme = theme;
    this.#savePrefs();
    this.#emit('theme:change', { theme });
  }

  /**
   * Read the active visual theme preset.
   * @returns {'dark' | 'light' | 'high-contrast'}
   */
  getTheme() {
    const t = this.#root.dataset.xwmTheme;
    return VALID_THEMES.has(t) ? t : 'dark';
  }

  /**
   * Set the active visual design preset orthogonally from dark/light/high-contrast theme.
   * @param {'industrial'|'classic'|'minimal'|'terminal'|'fluent'|'macos'|'retro-cde'|'nyancat'} design
   */
  setDesign(design) {
    this.#assertAlive();
    if (!VALID_DESIGNS.has(design)) {
      throw new TypeError(
        `Invalid design "${String(design)}". Expected one of: ${XWM_DESIGNS.join(', ')}.`
      );
    }
    this.#root.dataset.xwmDesign = design;
    this.#savePrefs();
    this.#emit('design:change', { design });
  }

  /**
   * Read the active visual design preset.
   * @returns {'industrial'|'classic'|'minimal'|'terminal'|'fluent'|'macos'|'retro-cde'|'nyancat'}
   */
  getDesign() {
    const d = this.#root.dataset.xwmDesign;
    return VALID_DESIGNS.has(d) ? d : 'industrial';
  }

  /**
   * Return all supported visual design names.
   * @returns {string[]}
   */
  getAvailableDesigns() {
    return [...XWM_DESIGNS];
  }

  /**
   * Return all supported theme/polarity names.
   * @returns {string[]}
   */
  getAvailableThemes() {
    return [...XWM_THEMES];
  }

  /**
   * Move the desktop panel between bottom and top without unmounting windows.
   * @param {'bottom' | 'top'} position
   */
  setPanelPosition(position) {
    this.#assertAlive();
    if (position !== 'bottom' && position !== 'top') {
      throw new TypeError(
        `Invalid panelPosition "${String(position)}". Expected "bottom" or "top".`
      );
    }

    if (position === 'top') {
      this.#root.dataset.xwmPanelPos = 'top';
      if (
        this.#panel &&
        this.#workspace &&
        this.#panel.parentElement === this.#root &&
        this.#workspace.parentElement === this.#root &&
        typeof this.#root.insertBefore === 'function'
      ) {
        this.#root.insertBefore(this.#panel, this.#workspace);
      }
    } else {
      delete this.#root.dataset.xwmPanelPos;
      if (
        this.#panel &&
        this.#panel.parentElement === this.#root &&
        typeof this.#root.insertBefore === 'function'
      ) {
        const ref =
          this.#announcer && this.#announcer.parentElement === this.#root
            ? this.#announcer
            : null;
        this.#root.insertBefore(this.#panel, ref);
      }
    }

    this.#savePrefs();
    this.#emit('panel:change', { panelPosition: position });
  }

  /**
   * Read the active desktop panel position.
   * @returns {'bottom' | 'top'}
   */
  getPanelPosition() {
    return this.#root.dataset.xwmPanelPos === 'top' ? 'top' : 'bottom';
  }

  /**
   * Configure or disable the CORS/frame proxy base URL.
   * @param {string | null} url
   */
  setProxyUrl(url) {
    this.#assertAlive();
    this.#proxyUrl =
      typeof url === 'string' && url.trim()
        ? url.trim().replace(/\/+$/, '')
        : null;
    this.#savePrefs();
    this.#emit('proxy:change', { proxyUrl: this.#proxyUrl });
  }

  /**
   * Read the active CORS/frame proxy base URL (or null if disabled).
   * @returns {string | null}
   */
  getProxyUrl() {
    return this.#proxyUrl;
  }

  /**
   * Add an external website as a persisted desktop application, automatically
   * resolving its <title> and favicon through the proxy when not explicitly given.
   * @param {{ url: string, title?: string, category?: string, icon?: string, useProxy?: boolean, open?: boolean, defaultRect?: object }} config
   * @returns {Promise<{ id: string, url: string, title: string, category: string, icon: string | null, useProxy: boolean }>}
   */
  async addWebApp(config = {}) {
    this.#assertAlive();
    const normalizedUrl = normalizeWebUrl(config.url);
    const parsed = new URL(normalizedUrl);
    const shouldProxy =
      config.useProxy !== undefined
        ? Boolean(config.useProxy)
        : Boolean(this.#proxyUrl);

    let resolvedTitle =
      typeof config.title === 'string' && config.title.trim()
        ? config.title.trim()
        : '';
    let resolvedIcon = sanitizeIconUrl(config.icon);

    if (
      (!resolvedTitle || !resolvedIcon) &&
      this.#proxyUrl &&
      typeof globalThis.fetch === 'function'
    ) {
      try {
        const metaUrl = `${this.#proxyUrl}/meta?url=${encodeURIComponent(normalizedUrl)}`;
        const resp = await globalThis.fetch(metaUrl);
        if (resp.ok) {
          const meta = await resp.json();
          if (!resolvedTitle && typeof meta.title === 'string' && meta.title.trim()) {
            resolvedTitle = meta.title.trim();
          }
          if (!resolvedIcon) {
            resolvedIcon =
              sanitizeIconUrl(meta.proxiedFaviconUrl) ||
              sanitizeIconUrl(meta.faviconUrl);
          }
        }
      } catch {
        // Fall back to hostname + /favicon.ico when proxy is offline
      }
    }

    if (!resolvedTitle) {
      resolvedTitle = parsed.hostname;
    }

    if (!resolvedIcon) {
      const directFavicon = new URL('/favicon.ico', parsed).href;
      resolvedIcon =
        shouldProxy && this.#proxyUrl
          ? `${this.#proxyUrl}/raw?url=${encodeURIComponent(directFavicon)}`
          : directFavicon;
    }

    const baseSlug = parsed.hostname
      .toLowerCase()
      .replace(/^www\./, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'site';

    let appId = `web:${baseSlug}`;
    let suffix = 2;
    while (this.#apps.has(appId)) {
      appId = `web:${baseSlug}-${suffix++}`;
    }

    const entry = this.registerWebApp({
      id: appId,
      url: normalizedUrl,
      title: resolvedTitle,
      category:
        typeof config.category === 'string' && config.category.trim()
          ? config.category.trim()
          : 'WEB',
      icon: resolvedIcon,
      useProxy: shouldProxy,
      defaultRect: config.defaultRect,
    });

    this.#saveWebApps();
    this.#emit('webapp:add', { app: { ...entry } });

    if (config.open) {
      this.open(entry.id);
    }

    return { ...entry };
  }

  /**
   * Synchronously register a web-app iframe entry in the app registry.
   * @param {{ id: string, url: string, title?: string, category?: string, icon?: string | null, useProxy?: boolean, defaultRect?: object }} def
   * @returns {{ id: string, url: string, title: string, category: string, icon: string | null, useProxy: boolean }}
   */
  registerWebApp(def) {
    this.#assertAlive();
    const normalizedUrl = normalizeWebUrl(def.url);
    const parsed = new URL(normalizedUrl);
    const id =
      typeof def.id === 'string' && def.id.trim()
        ? def.id.trim()
        : `web:${toSafeId(parsed.hostname)}`;
    const title =
      typeof def.title === 'string' && def.title.trim()
        ? def.title.trim()
        : parsed.hostname;
    const category =
      typeof def.category === 'string' && def.category.trim()
        ? def.category.trim()
        : 'WEB';
    const icon = sanitizeIconUrl(def.icon) || ICON_WEB_DEFAULT;
    const useProxy = Boolean(def.useProxy);

    const entry = { id, url: normalizedUrl, title, category, icon, useProxy };
    this.#webApps.set(id, entry);

    const manager = this;
    this.registerApp({
      id,
      title,
      category,
      icon,
      url: normalizedUrl,
      singleton: true,
      defaultRect: { x: 48, y: 36, w: 860, h: 560, ...def.defaultRect },
      onMount(body, ctx) {
        const doc = body.ownerDocument || globalThis.document;
        body.classList.add('xwm-body-flush');

        let activeUrl = normalizedUrl;
        let proxyEnabled = useProxy;

        const bar = doc.createElement('div');
        bar.className = 'xwm-web-bar';
        bar.dataset.xwmWebBar = id;

        const reloadBtn = doc.createElement('button');
        reloadBtn.type = 'button';
        reloadBtn.className = 'xwm-sys-btn';
        reloadBtn.textContent = 'RELOAD';

        const proxyBtn = doc.createElement('button');
        proxyBtn.type = 'button';
        proxyBtn.className = 'xwm-sys-btn';

        const urlDisplay = doc.createElement('span');
        urlDisplay.className = 'xwm-web-url';
        urlDisplay.textContent = activeUrl;
        urlDisplay.title = activeUrl;

        const extLink = doc.createElement('a');
        extLink.className = 'xwm-sys-btn xwm-web-ext';
        extLink.textContent = 'EXT';
        extLink.setAttribute('href', activeUrl);
        extLink.setAttribute('target', '_blank');
        extLink.setAttribute('rel', 'noopener noreferrer');
        extLink.title = 'Open in new browser tab';

        const iframe = doc.createElement('iframe');
        iframe.className = 'xwm-web-frame';
        iframe.setAttribute('title', title);
        iframe.setAttribute(
          'sandbox',
          'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads'
        );

        const syncFrame = () => {
          const canProxy = Boolean(manager.getProxyUrl());
          const effectiveProxy = proxyEnabled && canProxy;
          proxyBtn.textContent = effectiveProxy ? 'PROXY: ON' : 'PROXY: OFF';
          proxyBtn.setAttribute('aria-pressed', String(effectiveProxy));
          urlDisplay.textContent = activeUrl;
          urlDisplay.title = activeUrl;
          extLink.setAttribute('href', activeUrl);
          iframe.setAttribute(
            'src',
            manager.#resolveFrameUrl(activeUrl, effectiveProxy)
          );
        };

        reloadBtn.addEventListener('click', syncFrame);
        proxyBtn.addEventListener('click', () => {
          proxyEnabled = !proxyEnabled;
          syncFrame();
        });

        if (typeof globalThis.addEventListener === 'function') {
          globalThis.addEventListener(
            'message',
            (ev) => {
              if (
                ev.source === iframe.contentWindow &&
                ev.data &&
                ev.data.type === 'xwm:frame-nav' &&
                typeof ev.data.url === 'string'
              ) {
                activeUrl = ev.data.url;
                urlDisplay.textContent = activeUrl;
                urlDisplay.title = activeUrl;
                extLink.setAttribute('href', activeUrl);
              }
            },
            { signal: ctx.signal }
          );
        }

        bar.append(reloadBtn, proxyBtn, urlDisplay, extLink);
        body.append(bar, iframe);
        syncFrame();
      },
    });

    return { ...entry };
  }

  /**
   * Remove a user-added web app, closing open windows and updating storage.
   * @param {string} appId
   * @returns {boolean}
   */
  removeWebApp(appId) {
    this.#assertAlive();
    if (!this.#webApps.has(appId)) return false;
    this.#webApps.delete(appId);
    this.unregisterApp(appId, { closeOpen: true });
    this.#saveWebApps();
    this.#emit('webapp:remove', { appId });
    return true;
  }

  /**
   * Return all user-added web apps.
   * @returns {Array<{ id: string, url: string, title: string, category: string, icon: string | null, useProxy: boolean }>}
   */
  getWebApps() {
    return [...this.#webApps.values()].map((item) => ({ ...item }));
  }

  /**
   * Return a JSON-serializable snapshot of desktop state for inspection and AI agents.
   * @returns {object}
   */
  getSnapshot() {
    this.#syncBounds();
    return {
      version: XWM_VERSION,
      storageVersion: STORAGE_VERSION,
      theme: this.getTheme(),
      design: this.getDesign(),
      panelPosition: this.getPanelPosition(),
      proxyUrl: this.#proxyUrl,
      bounds: { ...this.#getBounds() },
      focusedId: this.#focusedId,
      apps: this.getApps(),
      webApps: this.getWebApps(),
      windows: [...this.#windows.values()].map((w) => ({
        id: w.state.id,
        appId: w.state.appId,
        title: w.state.title,
        x: w.state.x,
        y: w.state.y,
        w: w.state.w,
        h: w.state.h,
        zIndex: w.state.zIndex,
        mode: w.state.mode,
        prevMode: w.state.prevMode,
        focused:
          w.state.id === this.#focusedId && w.state.mode !== 'minimized',
      })),
      telemetry: Object.fromEntries(this.#telemetryCache.entries()),
    };
  }

  /**
   * Open the custom desktop or window context menu at viewport coordinates (clientX, clientY).
   * @param {{ x: number, y: number, kind?: 'desktop'|'window'|'panel', winId?: string | null, items?: Array<object> }} options
   * @returns {HTMLElement | null}
   */
  openContextMenu(options = {}) {
    this.#assertAlive();
    const kind = options.kind || 'desktop';
    const winId = options.winId ?? null;
    const win = winId ? this.#windows.get(winId) ?? null : null;

    let items = Array.isArray(options.items)
      ? options.items
      : win
        ? this.#buildWindowMenuItems(win)
        : this.#buildDesktopMenuItems();

    if (!options.items && typeof this.#contextMenuBuilder === 'function') {
      const custom = this.#contextMenuBuilder({
        kind,
        winId,
        defaultItems: items,
        wm: this,
      });
      if (Array.isArray(custom) && custom.length > 0) {
        items = custom;
      }
    }

    if (!items || items.length === 0) return null;

    this.#setStartMenuOpen(false);
    this.#setTrayMenuOpen(false);
    this.#closeDockMenu();
    this.closeContextMenu(false);

    const doc = this.#root.ownerDocument || globalThis.document;
    this.#contextMenuReturnFocus =
      doc.activeElement && doc.activeElement !== doc.body
        ? doc.activeElement
        : null;

    const menu = doc.createElement('div');
    menu.className = 'xwm-context-menu';
    menu.setAttribute('role', 'menu');
    menu.setAttribute(
      'aria-label',
      kind === 'window'
        ? `Window actions for ${win?.state.title || 'window'}`
        : kind === 'panel'
          ? 'Taskbar actions'
          : 'Desktop actions'
    );
    menu.dataset.xwmContextMenu = '';
    menu.dataset.xwmContextKind = kind;
    if (winId) {
      menu.dataset.xwmContextWin = winId;
    }

    this.#populateMenuList(menu, items, () => this.closeContextMenu(false));
    menu.addEventListener('keydown', (e) => {
      this.#handleMenuKeydown(e, menu, () => this.closeContextMenu(true));
    });

    this.#root.appendChild(menu);
    this.#contextMenuEl = menu;

    const rootRect = this.#root.getBoundingClientRect?.();
    const bounds = this.#getBounds();
    const rootLeft = rootRect?.left ?? 0;
    const rootTop = rootRect?.top ?? 0;
    const rootW =
      rootRect && rootRect.width > 0
        ? rootRect.width
        : bounds.width || globalThis.innerWidth || 1280;
    const rootH =
      rootRect && rootRect.height > 0
        ? rootRect.height
        : bounds.height || globalThis.innerHeight || 800;

    const menuW = menu.offsetWidth || 210;
    const menuH = menu.offsetHeight || Math.min(340, items.length * 28 + 12);

    const rawX = (Number.isFinite(options.x) ? options.x : 0) - rootLeft;
    const rawY = (Number.isFinite(options.y) ? options.y : 0) - rootTop;

    const flippedX = rawX + menuW > rootW ? rawX - menuW : rawX;
    const flippedY = rawY + menuH > rootH ? rawY - menuH : rawY;

    const left = Math.round(clamp(flippedX, 4, Math.max(4, rootW - menuW - 4)));
    const top = Math.round(clamp(flippedY, 4, Math.max(4, rootH - menuH - 4)));

    menu.style.setProperty('--xwm-ctx-x', `${left}px`);
    menu.style.setProperty('--xwm-ctx-y', `${top}px`);

    const firstItem = [...menu.querySelectorAll('.xwm-menu-item')].find(
      (btn) => !btn.disabled
    );
    firstItem?.focus();

    this.#emit('contextmenu:open', { kind, winId, x: left, y: top });
    return menu;
  }

  /**
   * Close the currently open custom context menu if present.
   * @param {boolean} [restoreFocus]
   */
  closeContextMenu(restoreFocus = false) {
    if (!this.#contextMenuEl) return;
    this.#contextMenuEl.remove();
    this.#contextMenuEl = null;
    if (restoreFocus && this.#contextMenuReturnFocus) {
      try {
        this.#contextMenuReturnFocus.focus();
      } catch {
        // Ignore if previous focus target detached
      }
    }
    this.#contextMenuReturnFocus = null;
  }

  /**
   * Return references to the shell DOM elements.
   * @returns {object}
   */
  getElements() {
    return {
      root: this.#root,
      workspace: this.#workspace,
      panel: this.#panel,
      taskbar: this.#taskbar,
      startBtn: this.#startBtn,
      startMenu: this.#startMenu,
      tray: this.#tray,
      trayMenuBtn: this.#trayMenuBtn,
      trayMenu: this.#trayMenu,
      clock: this.#clockEl,
      announcer: this.#announcer,
    };
  }

  /**
   * Subscribe to a desktop event and receive an unsubscribe callback.
   * @param {string} eventName
   * @param {(ev: CustomEvent) => void} handler
   * @param {AddEventListenerOptions} [options]
   * @returns {() => void}
   */
  on(eventName, handler, options) {
    this.addEventListener(eventName, handler, options);
    return () => this.removeEventListener(eventName, handler, options);
  }

  /**
   * Announce a status message through the centralized aria-live="polite" region.
   * @param {string} message
   */
  announce(message) {
    if (!this.#announcer || !message) return;
    if (this.#announceTimer !== null) {
      clearTimeout(this.#announceTimer);
    }
    this.#announcer.textContent = String(message);
    this.#announceTimer = setTimeout(() => {
      this.#announceTimer = null;
      if (this.#announcer) {
        this.#announcer.textContent = '';
      }
    }, 1200);
  }

  /**
   * Tear down all windows, global listeners, observers, and optionally mounted shell DOM.
   * @param {{ removeDom?: boolean }} [options]
   */
  destroy({ removeDom = this.#ownsRoot } = {}) {
    if (this.#destroyed) return;

    this.#closeDockMenu();
    this.#setTrayMenuOpen(false);
    this.closeContextMenu(false);

    if (this.#clockTimer !== null) {
      clearInterval(this.#clockTimer);
      this.#clockTimer = null;
    }

    if (this.#pendingSave) {
      this.#flushSave();
    }
    if (this.#saveTimer !== null) {
      clearTimeout(this.#saveTimer);
      this.#saveTimer = null;
    }
    if (this.#announceTimer !== null) {
      clearTimeout(this.#announceTimer);
      this.#announceTimer = null;
    }

    this.#suppressSave = true;
    try {
      for (const winId of [...this.#windows.keys()]) {
        this.close(winId, { force: true });
      }
    } finally {
      this.#suppressSave = false;
    }

    for (const unbind of this.#trayTeardowns) {
      unbind();
    }
    this.#trayTeardowns = [];
    this.#bindings.clear();
    this.#telemetryCache.clear();
    this.#webApps.clear();
    this.#apps.clear();

    this.#resizeObserver?.disconnect();
    this.#resizeObserver = null;
    this.#ac.abort();

    this.#destroyed = true;
    this.#emit('destroy', { instanceId: this.#instanceId });

    if (removeDom) {
      this.#root.remove();
    }
  }

  #assertAlive() {
    if (this.#destroyed) {
      throw new Error('XWindowManager instance has been destroyed.');
    }
  }

  #enhanceShellDom(config) {
    const doc = this.#workspace.ownerDocument || globalThis.document;
    this.#root.classList.add('xwm-root');
    this.#root.dataset.xwmRoot = '';

    const resolvedTheme = VALID_THEMES.has(config.theme)
      ? config.theme
      : VALID_THEMES.has(this.#root.dataset.xwmTheme)
        ? this.#root.dataset.xwmTheme
        : 'dark';
    this.#root.dataset.xwmTheme = resolvedTheme;

    const resolvedDesign = VALID_DESIGNS.has(config.design)
      ? config.design
      : VALID_DESIGNS.has(this.#root.dataset.xwmDesign)
        ? this.#root.dataset.xwmDesign
        : 'industrial';
    this.#root.dataset.xwmDesign = resolvedDesign;

    if (config.panelPosition === 'top') {
      this.#root.dataset.xwmPanelPos = 'top';
    } else if (config.panelPosition === 'bottom') {
      delete this.#root.dataset.xwmPanelPos;
    }

    const isAutoFullscreen =
      config.fullscreen !== false &&
      this.#root.id === 'xwm-root' &&
      this.#root.parentElement === doc?.body;

    if (config.fullscreen === true || isAutoFullscreen) {
      this.#root.dataset.xwmFullscreen = '';
    } else if (config.fullscreen === false) {
      delete this.#root.dataset.xwmFullscreen;
    }

    this.#workspace.classList.add('xwm-workspace');
    this.#workspace.dataset.xwmWorkspace = '';

    if (this.#panel) {
      this.#panel.classList.add('xwm-panel');
      this.#panel.dataset.xwmPanel = '';
    }

    if (this.#taskbar) {
      this.#taskbar.classList.add('xwm-taskbar');
      this.#taskbar.dataset.xwmTaskbar = '';
      if (!this.#taskbar.hasAttribute('role')) {
        this.#taskbar.setAttribute('role', 'toolbar');
      }
      if (!this.#taskbar.hasAttribute('aria-label')) {
        this.#taskbar.setAttribute('aria-label', 'Open windows');
      }
    }

    if (this.#tray) {
      this.#tray.classList.add('xwm-tray');
      this.#tray.dataset.xwmTray = '';
    }

    if (this.#startMenu) {
      this.#startMenu.classList.add('xwm-start-menu');
      this.#startMenu.dataset.xwmStartMenu = '';
      if (!this.#startMenu.id) {
        this.#startMenu.id = `xwm-start-menu-${this.#instanceId}`;
      }
      if (!this.#startMenu.hasAttribute('role')) {
        this.#startMenu.setAttribute('role', 'menu');
      }
      if (!this.#startMenu.hasAttribute('aria-label')) {
        this.#startMenu.setAttribute('aria-label', 'Applications');
      }
    }

    if (this.#startBtn) {
      this.#startBtn.classList.add('xwm-start-btn');
      this.#startBtn.dataset.xwmStartBtn = '';
      this.#startBtn.setAttribute('aria-haspopup', 'menu');
      this.#startBtn.setAttribute(
        'aria-expanded',
        String(Boolean(this.#startMenu && !this.#startMenu.hidden))
      );
      if (this.#startMenu?.id) {
        this.#startBtn.setAttribute('aria-controls', this.#startMenu.id);
      }
    }
  }

  #setupAnnouncer(provided) {
    const doc = this.#root.ownerDocument || globalThis.document;
    if (provided) {
      this.#announcer = provided;
    } else {
      const existing = this.#root.querySelector('[data-xwm-announcer]');
      if (existing) {
        this.#announcer = existing;
      } else {
        this.#announcer = doc.createElement('div');
        this.#root.appendChild(this.#announcer);
      }
    }
    this.#announcer.classList.add('xwm-sr-only');
    this.#announcer.dataset.xwmAnnouncer = '';
    this.#announcer.setAttribute('aria-live', 'polite');
    this.#announcer.setAttribute('aria-atomic', 'true');
  }

  #createWindowElement(app, state) {
    const doc = this.#workspace.ownerDocument || globalThis.document;
    const titleDomId = `xwm-title-${this.#instanceId}-${toSafeId(state.id)}`;

    const el = doc.createElement('section');
    el.className = 'xwm-window';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'false');
    el.setAttribute('aria-labelledby', titleDomId);
    el.dataset.winId = state.id;
    el.dataset.xwmWindow = state.id;
    el.dataset.xwmApp = app.id;
    el.dataset.mode = state.mode;
    el.style.zIndex = String(state.zIndex);

    const header = doc.createElement('header');
    header.className = 'xwm-titlebar';
    header.dataset.xwmTitlebar = '';

    let dragHandle = null;
    if (app.draggable) {
      dragHandle = doc.createElement('button');
      dragHandle.type = 'button';
      dragHandle.className = 'xwm-drag-handle';
      dragHandle.dataset.act = 'move';
      dragHandle.dataset.xwmAct = 'move';
      dragHandle.setAttribute('aria-haspopup', 'menu');
      dragHandle.setAttribute('aria-expanded', 'false');
      dragHandle.textContent = '::';
      header.appendChild(dragHandle);
    }

    if (app.icon) {
      const iconEl = createIconEl(doc, app.icon);
      if (iconEl) {
        header.appendChild(iconEl);
      }
    }

    const titleEl = doc.createElement('span');
    titleEl.className = 'xwm-title';
    titleEl.id = titleDomId;
    titleEl.textContent = state.title;
    header.appendChild(titleEl);

    const controls = doc.createElement('div');
    controls.className = 'xwm-controls';

    const buttons = { min: null, max: null, close: null };

    if (app.minimizable) {
      const minBtn = doc.createElement('button');
      minBtn.type = 'button';
      minBtn.className = 'xwm-btn';
      minBtn.dataset.act = 'min';
      minBtn.dataset.xwmAct = 'min';
      minBtn.textContent = '_';
      controls.appendChild(minBtn);
      buttons.min = minBtn;
    }

    if (app.maximizable) {
      const maxBtn = doc.createElement('button');
      maxBtn.type = 'button';
      maxBtn.className = 'xwm-btn';
      maxBtn.dataset.act = 'max';
      maxBtn.dataset.xwmAct = 'max';
      maxBtn.textContent = '[]';
      controls.appendChild(maxBtn);
      buttons.max = maxBtn;
    }

    if (app.closable) {
      const closeBtn = doc.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'xwm-btn xwm-btn-close';
      closeBtn.dataset.act = 'close';
      closeBtn.dataset.xwmAct = 'close';
      closeBtn.textContent = 'x';
      controls.appendChild(closeBtn);
      buttons.close = closeBtn;
    }

    header.appendChild(controls);

    const body = doc.createElement('div');
    body.className = 'xwm-body';
    body.dataset.xwmBody = state.id;

    el.append(header, body);

    if (app.resizable) {
      for (const dir of RESIZE_DIRS) {
        const handle = doc.createElement('div');
        handle.className = `xwm-resize xwm-resize-${dir}`;
        handle.dataset.dir = dir;
        handle.dataset.xwmResize = dir;
        el.appendChild(handle);
      }
    }

    const ac = new AbortController();

    let taskbarPill = null;
    let taskbarLabel = null;
    if (this.#taskbar) {
      taskbarPill = doc.createElement('button');
      taskbarPill.type = 'button';
      taskbarPill.className = 'xwm-task-pill';
      taskbarPill.dataset.xwmTask = state.id;
      taskbarPill.setAttribute('aria-pressed', 'false');
      taskbarPill.title = state.title;
      if (app.icon) {
        const pillIcon = createIconEl(doc, app.icon);
        if (pillIcon) {
          taskbarPill.appendChild(pillIcon);
        }
      }
      taskbarLabel = doc.createElement('span');
      taskbarLabel.className = 'xwm-task-label';
      taskbarLabel.textContent = state.title;
      taskbarPill.appendChild(taskbarLabel);
      taskbarPill.addEventListener(
        'click',
        () => this.toggleMinimize(state.id),
        { signal: ac.signal }
      );
    }

    const instance = {
      app,
      state,
      el,
      header,
      dragHandle,
      titleEl,
      controls,
      buttons,
      body,
      taskbarPill,
      taskbarLabel,
      ac,
      teardowns: [],
      hooks: {
        resize: [],
        focus: [],
        blur: [],
        beforeClose: [],
        destroy: [],
      },
      ctx: null,
      handle: null,
      cleanup: null,
      cancelInteraction: null,
    };

    this.#updateWindowLabels(instance);
    this.#attachWindowInteractions(instance);
    return instance;
  }

  #createMountContext(win, overrides) {
    const winId = win.state.id;
    return {
      winId,
      appId: win.state.appId,
      wm: this,
      el: win.el,
      body: win.body,
      props: overrides.props ?? null,
      savedState: overrides.savedState ?? null,
      signal: win.ac.signal,
      setTitle: (title) => this.setTitle(winId, title),
      close: (opts) => this.close(winId, opts),
      focus: () => this.focus(winId),
      minimize: () => this.setMode(winId, 'minimized'),
      maximize: () => this.setMode(winId, 'maximized'),
      restore: () => this.setMode(winId, 'normal'),
      setRect: (rect) => this.setRect(winId, rect),
      getRect: () => this.getRect(winId),
      bindTelemetry: (key, element, opts) => {
        const unbind = this.bindTelemetry(key, element, opts);
        win.teardowns.push(unbind);
        return unbind;
      },
      pushTelemetry: (key, value) => this.pushTelemetry(key, value),
      onResize: (fn) => {
        if (typeof fn === 'function') win.hooks.resize.push(fn);
      },
      onFocus: (fn) => {
        if (typeof fn === 'function') win.hooks.focus.push(fn);
      },
      onBlur: (fn) => {
        if (typeof fn === 'function') win.hooks.blur.push(fn);
      },
      onBeforeClose: (fn) => {
        if (typeof fn === 'function') win.hooks.beforeClose.push(fn);
      },
      onDestroy: (fn) => {
        if (typeof fn === 'function') win.hooks.destroy.push(fn);
      },
    };
  }

  #createWindowHandle(win) {
    const winId = win.state.id;
    return {
      winId,
      appId: win.state.appId,
      app: win.app,
      state: win.state,
      el: win.el,
      header: win.header,
      titleEl: win.titleEl,
      body: win.body,
      focus: () => this.focus(winId),
      close: (opts) => this.close(winId, opts),
      minimize: () => this.setMode(winId, 'minimized'),
      maximize: () => this.setMode(winId, 'maximized'),
      restore: () => this.setMode(winId, 'normal'),
      setMode: (mode) => this.setMode(winId, mode),
      setTitle: (title) => this.setTitle(winId, title),
      setRect: (rect) => this.setRect(winId, rect),
      getRect: () => this.getRect(winId),
      snap: (zone) => this.snapWindow(winId, zone),
    };
  }

  #updateWindowLabels(win) {
    const title = win.state.title;
    if (win.dragHandle) {
      win.dragHandle.title =
        'Drag to move, Arrow keys to move, Enter or click for position menu';
      win.dragHandle.setAttribute(
        'aria-label',
        `Move ${title}. Use arrow keys to reposition or press Enter for position menu.`
      );
    }
    if (win.buttons.min) {
      win.buttons.min.title = 'Minimize';
      win.buttons.min.setAttribute('aria-label', `Minimize ${title}`);
    }
    if (win.buttons.max) {
      const isMax = win.state.mode === 'maximized';
      win.buttons.max.textContent = isMax ? '=' : '[]';
      win.buttons.max.title = isMax ? 'Restore' : 'Maximize';
      win.buttons.max.setAttribute(
        'aria-label',
        `${isMax ? 'Restore' : 'Maximize'} ${title}`
      );
    }
    if (win.buttons.close) {
      win.buttons.close.title = 'Close';
      win.buttons.close.setAttribute('aria-label', `Close ${title}`);
    }
  }

  #syncWindowControlStates(win) {
    this.#updateWindowLabels(win);
    if (win.taskbarPill) {
      win.taskbarPill.classList.toggle(
        'is-minimized',
        win.state.mode === 'minimized'
      );
      const active =
        win.state.id === this.#focusedId && win.state.mode !== 'minimized';
      win.taskbarPill.classList.toggle('is-active', active);
      win.taskbarPill.setAttribute('aria-pressed', String(active));
    }
  }

  #attachWindowInteractions(win) {
    const { el, header, dragHandle, state, ac } = win;

    el.addEventListener(
      'pointerdown',
      () => {
        if (this.#focusedId !== state.id) {
          this.focus(state.id);
        }
      },
      { capture: true, signal: ac.signal }
    );

    header.addEventListener(
      'click',
      (e) => {
        const btn = e.target.closest('[data-act]');
        if (!btn) return;
        const act = btn.dataset.act;
        if (act === 'min') {
          this.setMode(state.id, 'minimized');
        } else if (act === 'max') {
          this.toggleMaximize(state.id);
        } else if (act === 'close') {
          this.close(state.id);
        } else if (act === 'move') {
          if (this.#skipNextHandleClick) {
            this.#skipNextHandleClick = false;
            return;
          }
          this.#toggleDockMenu(win, e.detail === 0);
        }
      },
      { signal: ac.signal }
    );

    header.addEventListener(
      'dblclick',
      (e) => {
        if (e.target.closest('[data-act]')) return;
        this.toggleMaximize(state.id);
      },
      { signal: ac.signal }
    );

    if (dragHandle) {
      dragHandle.addEventListener(
        'keydown',
        (e) => {
          if (
            e.key !== 'ArrowLeft' &&
            e.key !== 'ArrowRight' &&
            e.key !== 'ArrowUp' &&
            e.key !== 'ArrowDown'
          ) {
            return;
          }
          e.preventDefault();
          if (state.mode === 'maximized') {
            this.#announce(`${state.title} is maximized`);
            return;
          }

          this.#syncBounds();
          const step = e.shiftKey
            ? this.#keyboardStep * 3
            : e.altKey
              ? Math.max(1, Math.floor(this.#keyboardStep / 4))
              : this.#keyboardStep;

          let dx = 0;
          let dy = 0;
          let dirLabel = '';

          if (e.key === 'ArrowLeft') {
            dx = -step;
            dirLabel = 'left';
          } else if (e.key === 'ArrowRight') {
            dx = step;
            dirLabel = 'right';
          } else if (e.key === 'ArrowUp') {
            dy = -step;
            dirLabel = 'up';
          } else if (e.key === 'ArrowDown') {
            dy = step;
            dirLabel = 'down';
          }

          const clamped = this.#clampRect(
            {
              x: state.x + dx,
              y: state.y + dy,
              w: state.w,
              h: state.h,
            },
            win.app
          );

          if (clamped.x !== state.x || clamped.y !== state.y) {
            state.x = clamped.x;
            state.y = clamped.y;
            state.restoreRect = { ...clamped };
            this.#applyGeometry(win);
            this.#emit('window:move', {
              winId: state.id,
              appId: state.appId,
              rect: { x: state.x, y: state.y, w: state.w, h: state.h },
            });
            this.#announce(`${state.title} moved ${dirLabel}`);
            this.saveLayout();
          }
        },
        { signal: ac.signal }
      );
    }

    // Drag via OS Pointer Capture + cached workspace bounds + latest-coord RAF
    header.addEventListener(
      'pointerdown',
      (e) => {
        if (e.button !== 0 || !win.app.draggable) return;
        const interactive = e.target.closest(
          'button, input, select, textarea, a, [data-act]'
        );
        const startedOnHandle = Boolean(
          dragHandle &&
            (e.target === dragHandle || dragHandle.contains(e.target))
        );
        if (interactive && !startedOnHandle) return;
        if (state.mode === 'maximized') {
          if (startedOnHandle) {
            this.#skipNextHandleClick = false;
          }
          return;
        }

        const captureEl = startedOnHandle ? dragHandle : header;
        captureEl.setPointerCapture?.(e.pointerId);
        this.#syncBounds();

        const startX = e.clientX;
        const startY = e.clientY;
        const origX = state.x;
        const origY = state.y;

        let latestX = startX;
        let latestY = startY;
        let rafId = 0;
        let didDrag = false;
        let dirty = false;
        let finished = false;

        const commitDrag = () => {
          rafId = 0;
          if (!dirty) return;
          dirty = false;
          const clamped = this.#clampRect(
            {
              x: origX + (latestX - startX),
              y: origY + (latestY - startY),
              w: state.w,
              h: state.h,
            },
            win.app
          );
          if (clamped.x !== state.x || clamped.y !== state.y) {
            state.x = clamped.x;
            state.y = clamped.y;
            this.#applyGeometry(win);
          }
        };

        const cleanup = (fromPointerUp = false) => {
          if (finished) return;
          finished = true;
          if (win.cancelInteraction === cancelMidDrag) {
            win.cancelInteraction = null;
          }

          captureEl.removeEventListener('pointermove', onMove);
          captureEl.removeEventListener('pointerup', onUp);
          captureEl.removeEventListener('pointercancel', onCancel);
          captureEl.removeEventListener('lostpointercapture', onLost);

          if (rafId) {
            cancelAnimationFrame(rafId);
            rafId = 0;
          }
          if (didDrag) {
            commitDrag();
            state.restoreRect = {
              x: state.x,
              y: state.y,
              w: state.w,
              h: state.h,
            };
            el.classList.remove('is-dragging');
            this.#workspace.classList.remove('is-interacting');
            this.#emit('window:move', {
              winId: state.id,
              appId: state.appId,
              rect: { x: state.x, y: state.y, w: state.w, h: state.h },
            });
            this.saveLayout();
            if (startedOnHandle) {
              this.#skipNextHandleClick = true;
            }
          } else if (startedOnHandle && fromPointerUp) {
            this.#skipNextHandleClick = true;
            this.#toggleDockMenu(win, false);
          }
        };

        const onMove = (ev) => {
          if (
            ev.buttons === 0 ||
            (captureEl.hasPointerCapture &&
              !captureEl.hasPointerCapture(ev.pointerId))
          ) {
            cleanup(false);
            return;
          }
          latestX = ev.clientX;
          latestY = ev.clientY;

          if (!didDrag) {
            if (Math.hypot(latestX - startX, latestY - startY) < 4) {
              return;
            }
            didDrag = true;
            this.#closeDockMenu();
            this.#setTrayMenuOpen(false);
            this.closeContextMenu(false);
            el.classList.add('is-dragging');
            this.#workspace.classList.add('is-interacting');
          }

          dirty = true;
          if (!rafId) {
            rafId = requestAnimationFrame(commitDrag);
          }
        };

        const onUp = (ev) => {
          if (captureEl.hasPointerCapture?.(ev.pointerId)) {
            captureEl.releasePointerCapture(ev.pointerId);
          }
          cleanup(true);
        };

        const onCancel = (ev) => {
          if (captureEl.hasPointerCapture?.(ev.pointerId)) {
            captureEl.releasePointerCapture(ev.pointerId);
          }
          cleanup(false);
        };

        const onLost = () => cleanup(false);
        const cancelMidDrag = () => cleanup(false);
        win.cancelInteraction = cancelMidDrag;

        captureEl.addEventListener('pointermove', onMove);
        captureEl.addEventListener('pointerup', onUp);
        captureEl.addEventListener('pointercancel', onCancel);
        captureEl.addEventListener('lostpointercapture', onLost);
      },
      { signal: ac.signal }
    );

    // 8-Direction Resize via OS Pointer Capture + cached workspace bounds + latest-coord RAF
    el.addEventListener(
      'pointerdown',
      (e) => {
        const handle = e.target.closest('.xwm-resize');
        if (
          !handle ||
          e.button !== 0 ||
          !win.app.resizable ||
          state.mode === 'maximized'
        ) {
          return;
        }

        const dir = handle.dataset.dir;
        handle.setPointerCapture?.(e.pointerId);
        this.#syncBounds();
        this.#closeDockMenu();
        this.#setTrayMenuOpen(false);
        this.closeContextMenu(false);

        const startX = e.clientX;
        const startY = e.clientY;
        const orig = { x: state.x, y: state.y, w: state.w, h: state.h };
        const bounds = this.#getBounds();
        const bw = Math.max(win.app.minWidth, bounds.width);
        const bh = Math.max(win.app.minHeight, bounds.height);
        const minW = Math.min(win.app.minWidth, bw);
        const minH = Math.min(win.app.minHeight, bh);
        const maxW = Math.min(win.app.maxWidth, bw);
        const maxH = Math.min(win.app.maxHeight, bh);

        let latestX = startX;
        let latestY = startY;
        let rafId = 0;
        let dirty = false;
        let resized = false;
        let finished = false;

        el.classList.add('is-resizing');
        this.#workspace.classList.add('is-interacting');

        const commitResize = () => {
          rafId = 0;
          if (!dirty) return;
          dirty = false;

          const dx = latestX - startX;
          const dy = latestY - startY;

          let { x, y, w, h } = orig;

          if (dir.includes('e')) {
            w = clamp(orig.w + dx, minW, Math.min(maxW, bw - orig.x));
          }
          if (dir.includes('s')) {
            h = clamp(orig.h + dy, minH, Math.min(maxH, bh - orig.y));
          }
          if (dir.includes('w')) {
            const right = orig.x + orig.w;
            const minLeft = Math.max(0, right - maxW);
            const maxLeft = Math.max(minLeft, right - minW);
            x = clamp(orig.x + dx, minLeft, maxLeft);
            w = right - x;
          }
          if (dir.includes('n')) {
            const bottom = orig.y + orig.h;
            const minTop = Math.max(0, bottom - maxH);
            const maxTop = Math.max(minTop, bottom - minH);
            y = clamp(orig.y + dy, minTop, maxTop);
            h = bottom - y;
          }

          if (
            x !== state.x ||
            y !== state.y ||
            w !== state.w ||
            h !== state.h
          ) {
            resized = true;
            Object.assign(state, { x, y, w, h });
            this.#applyGeometry(win);
            this.#notifyResize(win);
          }
        };

        const cleanup = () => {
          if (finished) return;
          finished = true;
          if (win.cancelInteraction === cleanup) {
            win.cancelInteraction = null;
          }

          handle.removeEventListener('pointermove', onMove);
          handle.removeEventListener('pointerup', onUp);
          handle.removeEventListener('pointercancel', onCancel);
          handle.removeEventListener('lostpointercapture', onLost);

          if (rafId) {
            cancelAnimationFrame(rafId);
            rafId = 0;
          }
          commitResize();
          el.classList.remove('is-resizing');
          this.#workspace.classList.remove('is-interacting');

          if (resized) {
            state.restoreRect = {
              x: state.x,
              y: state.y,
              w: state.w,
              h: state.h,
            };
            this.#emit('window:resize', {
              winId: state.id,
              appId: state.appId,
              rect: { x: state.x, y: state.y, w: state.w, h: state.h },
            });
            this.saveLayout();
          }
        };

        const onMove = (ev) => {
          if (
            ev.buttons === 0 ||
            (handle.hasPointerCapture &&
              !handle.hasPointerCapture(ev.pointerId))
          ) {
            cleanup();
            return;
          }
          latestX = ev.clientX;
          latestY = ev.clientY;
          dirty = true;
          if (!rafId) {
            rafId = requestAnimationFrame(commitResize);
          }
        };

        const onUp = (ev) => {
          if (handle.hasPointerCapture?.(ev.pointerId)) {
            handle.releasePointerCapture(ev.pointerId);
          }
          cleanup();
        };

        const onCancel = (ev) => {
          if (handle.hasPointerCapture?.(ev.pointerId)) {
            handle.releasePointerCapture(ev.pointerId);
          }
          cleanup();
        };

        const onLost = () => cleanup();
        win.cancelInteraction = cleanup;

        handle.addEventListener('pointermove', onMove);
        handle.addEventListener('pointerup', onUp);
        handle.addEventListener('pointercancel', onCancel);
        handle.addEventListener('lostpointercapture', onLost);
      },
      { signal: ac.signal }
    );
  }

  #toggleDockMenu(win, focusFirst = false) {
    if (this.#openDockMenu?.winId === win.state.id) {
      this.#closeDockMenu();
      return;
    }

    this.#closeDockMenu();
    this.#setStartMenuOpen(false);
    this.#setTrayMenuOpen(false);
    this.closeContextMenu(false);
    const doc = this.#workspace.ownerDocument || globalThis.document;
    const menu = doc.createElement('div');
    menu.className = 'xwm-dock-menu';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', `Reposition ${win.state.title}`);
    menu.dataset.xwmDockMenu = win.state.id;

    const actions = [
      { label: 'Dock Left', run: () => this.snapWindow(win.state.id, 'left') },
      { label: 'Dock Right', run: () => this.snapWindow(win.state.id, 'right') },
      { label: 'Center', run: () => this.snapWindow(win.state.id, 'center') },
      {
        label: win.state.mode === 'maximized' ? 'Restore' : 'Maximize',
        run: () => this.toggleMaximize(win.state.id),
      },
      { label: 'Tile All', run: () => this.tileWindows('grid') },
    ];

    const items = actions.map((action) => {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'xwm-dock-item';
      btn.setAttribute('role', 'menuitem');
      btn.textContent = action.label;
      btn.addEventListener('click', () => {
        this.#closeDockMenu();
        action.run();
      });
      menu.appendChild(btn);
      return btn;
    });

    menu.addEventListener('keydown', (e) => {
      const idx = items.indexOf(doc.activeElement);
      if (e.key === 'Escape') {
        e.preventDefault();
        this.#closeDockMenu();
        win.dragHandle?.focus();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        items[(idx + 1) % items.length]?.focus();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        items[(idx - 1 + items.length) % items.length]?.focus();
      } else if (e.key === 'Home') {
        e.preventDefault();
        items[0]?.focus();
      } else if (e.key === 'End') {
        e.preventDefault();
        items[items.length - 1]?.focus();
      }
    });

    win.el.appendChild(menu);
    win.dragHandle?.setAttribute('aria-expanded', 'true');
    this.#openDockMenu = {
      winId: win.state.id,
      menuEl: menu,
      handleEl: win.dragHandle,
    };

    if (focusFirst) {
      items[0]?.focus();
    }
  }

  #closeDockMenu() {
    if (!this.#openDockMenu) return;
    const { menuEl, handleEl } = this.#openDockMenu;
    menuEl.remove();
    handleEl?.setAttribute('aria-expanded', 'false');
    this.#openDockMenu = null;
  }

  #applyGeometry(win) {
    const { el, state } = win;
    el.style.setProperty('--xwm-x', `${state.x}px`);
    el.style.setProperty('--xwm-y', `${state.y}px`);
    el.style.setProperty('--xwm-w', `${state.w}px`);
    el.style.setProperty('--xwm-h', `${state.h}px`);
  }

  #notifyResize(win) {
    const metrics = {
      width: win.state.w,
      height: win.state.h,
      mode: win.state.mode,
    };
    if (win.app.onResize) {
      win.app.onResize(win.body, metrics);
    }
    for (const hook of win.hooks.resize) {
      hook(win.body, metrics);
    }
  }

  #syncBounds() {
    const rect = this.#workspace.getBoundingClientRect?.();
    const width =
      rect && rect.width > 0
        ? rect.width
        : this.#workspace.clientWidth || globalThis.innerWidth || 1280;
    const height =
      rect && rect.height > 0
        ? rect.height
        : this.#workspace.clientHeight || globalThis.innerHeight || 800;
    this.#bounds = { width, height };
    return this.#bounds;
  }

  #getBounds() {
    return this.#bounds || this.#syncBounds();
  }

  #clampRect({ x, y, w, h }, app = null) {
    const bounds = this.#getBounds();
    const appMinW = app ? app.minWidth : this.#minWidth;
    const appMinH = app ? app.minHeight : this.#minHeight;
    const appMaxW = app ? app.maxWidth : Infinity;
    const appMaxH = app ? app.maxHeight : Infinity;

    const maxAvailW = Math.max(appMinW, bounds.width);
    const maxAvailH = Math.max(appMinH, bounds.height);
    const minW = Math.min(appMinW, maxAvailW);
    const minH = Math.min(appMinH, maxAvailH);
    const maxW = Math.min(appMaxW, maxAvailW);
    const maxH = Math.min(appMaxH, maxAvailH);

    const clampedW = clamp(Number.isFinite(w) ? w : minW, minW, maxW);
    const clampedH = clamp(Number.isFinite(h) ? h : minH, minH, maxH);
    const clampedX = clamp(
      Number.isFinite(x) ? x : 0,
      0,
      Math.max(0, bounds.width - clampedW)
    );
    const clampedY = clamp(
      Number.isFinite(y) ? y : 0,
      0,
      Math.max(0, bounds.height - clampedH)
    );

    return {
      x: Math.round(clampedX),
      y: Math.round(clampedY),
      w: Math.round(clampedW),
      h: Math.round(clampedH),
    };
  }

  #getTopWindow() {
    let top = null;
    for (const win of this.#windows.values()) {
      if (win.state.mode === 'minimized') continue;
      if (!top || win.state.zIndex > top.state.zIndex) {
        top = win;
      }
    }
    return top;
  }

  #renormalizeZStack() {
    const ordered = [...this.#windows.values()].sort(
      (a, b) => a.state.zIndex - b.state.zIndex
    );
    ordered.forEach((win, idx) => {
      win.state.zIndex = 10 + idx;
      win.el.style.zIndex = String(win.state.zIndex);
    });
    this.#topZ = 10 + ordered.length;
  }

  #renderStartMenu() {
    if (!this.#startMenu) return;
    const doc = this.#startMenu.ownerDocument || globalThis.document;
    const frag = doc.createDocumentFragment();

    const userApps = [];
    const sysApps = [];
    for (const app of this.#apps.values()) {
      if (app.system) sysApps.push(app);
      else userApps.push(app);
    }

    const appsSection = doc.createElement('div');
    appsSection.className = 'xwm-start-apps';
    appsSection.dataset.xwmStartApps = '';

    if (userApps.length === 0) {
      const empty = doc.createElement('div');
      empty.className = 'xwm-start-empty';
      empty.textContent =
        'No apps registered. Open Application Manager to add sites.';
      appsSection.appendChild(empty);
    } else {
      for (const app of userApps) {
        appsSection.appendChild(this.#buildStartMenuItem(doc, app));
      }
    }
    frag.appendChild(appsSection);

    if (sysApps.length > 0) {
      const sysSection = doc.createElement('div');
      sysSection.className = 'xwm-start-system';
      sysSection.dataset.xwmStartSystem = '';
      sysSection.setAttribute('role', 'group');
      sysSection.setAttribute('aria-label', 'System');

      for (const app of sysApps) {
        sysSection.appendChild(this.#buildStartMenuItem(doc, app, true));
      }
      frag.appendChild(sysSection);
    }

    this.#startMenu.replaceChildren(frag);
  }

  #buildStartMenuItem(doc, app, isSystem = false) {
    const item = doc.createElement('button');
    item.type = 'button';
    item.className = isSystem
      ? 'xwm-start-item xwm-start-item-system'
      : 'xwm-start-item';
    item.setAttribute('role', 'menuitem');
    item.dataset.xwmStartApp = app.id;

    if (app.icon) {
      const iconEl = createIconEl(doc, app.icon);
      if (iconEl) item.appendChild(iconEl);
    }

    if (!isSystem) {
      const catEl = doc.createElement('span');
      catEl.className = 'xwm-start-cat';
      catEl.textContent = `[${app.category}]`;
      item.appendChild(catEl);
    }

    const titleEl = doc.createElement('span');
    titleEl.className = 'xwm-start-title';
    titleEl.textContent = app.title;
    item.appendChild(titleEl);

    item.addEventListener('click', () => {
      this.#setStartMenuOpen(false);
      this.open(app.id);
    });
    return item;
  }

  #resolveFrameUrl(targetUrl, useProxy) {
    if (useProxy && this.#proxyUrl) {
      return `${this.#proxyUrl}/frame?url=${encodeURIComponent(targetUrl)}`;
    }
    return targetUrl;
  }

  #loadPersistedPrefs(config) {
    if (!this.#storage) return;
    try {
      const raw = this.#storage.getItem(`${this.#storageKey}:prefs`);
      if (!raw) return;
      const prefs = JSON.parse(raw);
      if (!prefs || typeof prefs !== 'object') return;

      if (config.theme === undefined && VALID_THEMES.has(prefs.theme)) {
        this.#root.dataset.xwmTheme = prefs.theme;
      }
      if (config.design === undefined && VALID_DESIGNS.has(prefs.design)) {
        this.#root.dataset.xwmDesign = prefs.design;
      }
      if (
        config.panelPosition === undefined &&
        (prefs.panelPosition === 'top' || prefs.panelPosition === 'bottom')
      ) {
        if (prefs.panelPosition === 'top') {
          this.#root.dataset.xwmPanelPos = 'top';
          if (
            this.#panel &&
            this.#workspace &&
            this.#panel.parentElement === this.#root &&
            this.#workspace.parentElement === this.#root &&
            typeof this.#root.insertBefore === 'function'
          ) {
            this.#root.insertBefore(this.#panel, this.#workspace);
          }
        } else {
          delete this.#root.dataset.xwmPanelPos;
        }
      }
      if (!('proxyUrl' in config) && 'proxyUrl' in prefs) {
        this.#proxyUrl =
          typeof prefs.proxyUrl === 'string' && prefs.proxyUrl.trim()
            ? prefs.proxyUrl.trim().replace(/\/+$/, '')
            : null;
      }
    } catch {
      // Ignore malformed persisted preferences
    }
  }

  #savePrefs() {
    if (!this.#storage || this.#destroyed) return;
    try {
      this.#storage.setItem(
        `${this.#storageKey}:prefs`,
        JSON.stringify({
          theme: this.getTheme(),
          design: this.getDesign(),
          panelPosition: this.getPanelPosition(),
          proxyUrl: this.#proxyUrl,
        })
      );
    } catch {
      // Ignore storage quota errors
    }
  }

  #loadPersistedWebApps() {
    if (!this.#storage) return;
    try {
      const raw = this.#storage.getItem(`${this.#storageKey}:apps`);
      if (!raw) return;
      const list = JSON.parse(raw);
      if (!Array.isArray(list)) return;
      for (const item of list) {
        if (!item || typeof item.url !== 'string') continue;
        try {
          this.registerWebApp(item);
        } catch {
          // Skip invalid stored web app entries
        }
      }
    } catch {
      // Ignore malformed stored web app list
    }
  }

  #saveWebApps() {
    if (!this.#storage || this.#destroyed) return;
    try {
      this.#storage.setItem(
        `${this.#storageKey}:apps`,
        JSON.stringify(this.getWebApps())
      );
    } catch {
      // Ignore storage quota errors
    }
  }

  #registerSystemApps() {
    if (this.#systemAppsConfig.settings) {
      this.registerApp({
        id: SYSTEM_APP_IDS.SETTINGS,
        title: 'Settings',
        category: 'SYS',
        icon: ICON_SETTINGS,
        system: true,
        singleton: true,
        defaultRect: { x: 80, y: 48, w: 600, h: 480 },
        onMount: (body, ctx) => this.#mountSettingsApp(body, ctx),
      });
    }

    if (this.#systemAppsConfig.appManager) {
      this.registerApp({
        id: SYSTEM_APP_IDS.APP_MANAGER,
        title: 'Application Manager',
        category: 'SYS',
        icon: ICON_APP_MANAGER,
        system: true,
        singleton: true,
        defaultRect: { x: 120, y: 64, w: 620, h: 460 },
        onMount: (body, ctx) => this.#mountAppManagerApp(body, ctx),
      });
    }
  }

  #mountSettingsApp(body, ctx) {
    const doc = body.ownerDocument || globalThis.document;
    const wrap = doc.createElement('div');
    wrap.className = 'xwm-sys-view';

    const makeSection = (heading) => {
      const sec = doc.createElement('section');
      sec.className = 'xwm-sys-section';
      const h = doc.createElement('h3');
      h.className = 'xwm-sys-heading';
      h.textContent = heading;
      sec.appendChild(h);
      return sec;
    };

    // 1. Design Selector Grid
    const designSec = makeSection('Desktop Design');
    const designGrid = doc.createElement('div');
    designGrid.className = 'xwm-sys-design-grid';
    const designButtons = new Map();

    for (const id of XWM_DESIGNS) {
      const meta = DESIGN_META[id];
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'xwm-sys-design-card';
      btn.dataset.xwmDesignChoice = id;

      const swatchRow = doc.createElement('span');
      swatchRow.className = 'xwm-sys-swatches';
      for (const color of meta.swatches) {
        const dot = doc.createElement('span');
        dot.className = 'xwm-sys-swatch';
        dot.style.setProperty('background', color);
        swatchRow.appendChild(dot);
      }

      const nameEl = doc.createElement('strong');
      nameEl.className = 'xwm-sys-card-title';
      nameEl.textContent = meta.label;

      const descEl = doc.createElement('span');
      descEl.className = 'xwm-sys-card-desc';
      descEl.textContent = meta.desc;

      btn.append(swatchRow, nameEl, descEl);
      btn.addEventListener('click', () => this.setDesign(id));
      designGrid.appendChild(btn);
      designButtons.set(id, btn);
    }
    designSec.appendChild(designGrid);

    // 2. Theme / Polarity & Contrast
    const themeSec = makeSection('Color Mode & Contrast');
    const themeRow = doc.createElement('div');
    themeRow.className = 'xwm-sys-btn-row';
    const themeLabels = {
      dark: 'Dark',
      light: 'Light',
      'high-contrast': 'High Contrast',
    };
    const themeButtons = new Map();
    for (const t of XWM_THEMES) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'xwm-sys-btn';
      btn.dataset.xwmThemeChoice = t;
      btn.textContent = themeLabels[t];
      btn.addEventListener('click', () => this.setTheme(t));
      themeRow.appendChild(btn);
      themeButtons.set(t, btn);
    }
    themeSec.appendChild(themeRow);

    // 3. Taskbar Position & Workspace Actions
    const panelSec = makeSection('Taskbar & Layout');
    const panelRow = doc.createElement('div');
    panelRow.className = 'xwm-sys-btn-row';
    const panelButtons = new Map();
    for (const pos of ['bottom', 'top']) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'xwm-sys-btn';
      btn.dataset.xwmPanelChoice = pos;
      btn.textContent = pos === 'bottom' ? 'Panel: Bottom' : 'Panel: Top';
      btn.addEventListener('click', () => this.setPanelPosition(pos));
      panelRow.appendChild(btn);
      panelButtons.set(pos, btn);
    }

    const layoutActions = [
      { label: 'Tile Grid', run: () => this.tileWindows('grid') },
      { label: 'Tile Horiz', run: () => this.tileWindows('horizontal') },
      { label: 'Tile Vert', run: () => this.tileWindows('vertical') },
      { label: 'Cascade', run: () => this.cascadeWindows() },
    ];
    for (const act of layoutActions) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'xwm-sys-btn';
      btn.textContent = act.label;
      btn.addEventListener('click', act.run);
      panelRow.appendChild(btn);
    }
    panelSec.appendChild(panelRow);

    // 4. CORS / Frame Proxy Settings
    const proxySec = makeSection('CORS / Frame Proxy');
    const proxyRow = doc.createElement('div');
    proxyRow.className = 'xwm-sys-inline-form';

    const proxyInput = doc.createElement('input');
    proxyInput.type = 'text';
    proxyInput.className = 'xwm-sys-input';
    proxyInput.setAttribute('aria-label', 'CORS proxy base URL');
    proxyInput.placeholder = '/__xwm_proxy (leave empty to disable)';
    proxyInput.value = this.#proxyUrl || '';

    const proxySaveBtn = doc.createElement('button');
    proxySaveBtn.type = 'button';
    proxySaveBtn.className = 'xwm-sys-btn';
    proxySaveBtn.textContent = 'SAVE';

    const proxyTestBtn = doc.createElement('button');
    proxyTestBtn.type = 'button';
    proxyTestBtn.className = 'xwm-sys-btn';
    proxyTestBtn.textContent = 'TEST';

    const proxyStatus = doc.createElement('div');
    proxyStatus.className = 'xwm-sys-status';
    proxyStatus.textContent = this.#proxyUrl
      ? `Active proxy: ${this.#proxyUrl}`
      : 'Proxy disabled (direct iframe URLs only).';

    proxySaveBtn.addEventListener('click', () => {
      this.setProxyUrl(proxyInput.value);
      proxyStatus.textContent = this.#proxyUrl
        ? `Saved proxy: ${this.#proxyUrl}`
        : 'Proxy disabled.';
    });

    proxyTestBtn.addEventListener('click', async () => {
      const target = proxyInput.value.trim().replace(/\/+$/, '');
      if (!target) {
        proxyStatus.textContent = 'Enter a proxy URL first (e.g. /__xwm_proxy).';
        return;
      }
      if (typeof globalThis.fetch !== 'function') {
        proxyStatus.textContent = 'Fetch API unavailable in this environment.';
        return;
      }
      proxyStatus.textContent = 'Checking proxy health...';
      try {
        const res = await globalThis.fetch(`${target}/health`);
        if (res.ok) {
          proxyStatus.textContent = `ONLINE (${target}/health -> HTTP ${res.status})`;
        } else {
          proxyStatus.textContent = `OFFLINE (HTTP ${res.status})`;
        }
      } catch (err) {
        proxyStatus.textContent = `OFFLINE (${err.message})`;
      }
    });

    proxyRow.append(proxyInput, proxySaveBtn, proxyTestBtn);
    proxySec.append(proxyRow, proxyStatus);

    wrap.append(designSec, themeSec, panelSec, proxySec);
    body.appendChild(wrap);

    const syncUi = () => {
      const curDesign = this.getDesign();
      const curTheme = this.getTheme();
      const curPanel = this.getPanelPosition();
      for (const [id, btn] of designButtons) {
        const active = id === curDesign;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', String(active));
      }
      for (const [t, btn] of themeButtons) {
        const active = t === curTheme;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', String(active));
      }
      for (const [p, btn] of panelButtons) {
        const active = p === curPanel;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', String(active));
      }
    };

    this.on('design:change', syncUi, { signal: ctx.signal });
    this.on('theme:change', syncUi, { signal: ctx.signal });
    this.on('panel:change', syncUi, { signal: ctx.signal });
    syncUi();
  }

  #mountAppManagerApp(body, ctx) {
    const doc = body.ownerDocument || globalThis.document;
    const wrap = doc.createElement('div');
    wrap.className = 'xwm-sys-view';

    const addSec = doc.createElement('section');
    addSec.className = 'xwm-sys-section';
    const addHeading = doc.createElement('h3');
    addHeading.className = 'xwm-sys-heading';
    addHeading.textContent = 'Add Website as App';

    const form = doc.createElement('form');
    form.className = 'xwm-sys-form';
    form.dataset.xwmAppManagerForm = '';

    const urlField = doc.createElement('div');
    urlField.className = 'xwm-sys-field';
    const urlLabel = doc.createElement('label');
    urlLabel.className = 'xwm-sys-label';
    const urlId = `xwm-am-url-${this.#instanceId}`;
    urlLabel.setAttribute('for', urlId);
    urlLabel.textContent = 'Site Address (URL)';
    const urlInput = doc.createElement('input');
    urlInput.id = urlId;
    urlInput.type = 'text';
    urlInput.className = 'xwm-sys-input';
    urlInput.placeholder = 'https://example.com';
    urlInput.setAttribute('required', '');
    urlField.append(urlLabel, urlInput);

    const row2 = doc.createElement('div');
    row2.className = 'xwm-sys-two-col';

    const nameField = doc.createElement('div');
    nameField.className = 'xwm-sys-field';
    const nameLabel = doc.createElement('label');
    nameLabel.className = 'xwm-sys-label';
    const nameId = `xwm-am-name-${this.#instanceId}`;
    nameLabel.setAttribute('for', nameId);
    nameLabel.textContent = 'App Name (optional)';
    const nameInput = doc.createElement('input');
    nameInput.id = nameId;
    nameInput.type = 'text';
    nameInput.className = 'xwm-sys-input';
    nameInput.placeholder = 'Auto-detect from page <title>';
    nameField.append(nameLabel, nameInput);

    const catField = doc.createElement('div');
    catField.className = 'xwm-sys-field';
    const catLabel = doc.createElement('label');
    catLabel.className = 'xwm-sys-label';
    const catId = `xwm-am-cat-${this.#instanceId}`;
    catLabel.setAttribute('for', catId);
    catLabel.textContent = 'Category';
    const catInput = doc.createElement('input');
    catInput.id = catId;
    catInput.type = 'text';
    catInput.className = 'xwm-sys-input';
    catInput.value = 'WEB';
    catField.append(catLabel, catInput);

    row2.append(nameField, catField);

    const optRow = doc.createElement('div');
    optRow.className = 'xwm-sys-check-row';
    const proxyCheckLabel = doc.createElement('label');
    proxyCheckLabel.className = 'xwm-sys-checkbox';
    const proxyCheck = doc.createElement('input');
    proxyCheck.type = 'checkbox';
    proxyCheck.checked = Boolean(this.#proxyUrl);
    const proxyCheckText = doc.createElement('span');
    proxyCheckText.textContent = this.#proxyUrl
      ? `Load via CORS / Frame Proxy (${this.#proxyUrl})`
      : 'Load via CORS / Frame Proxy (configure proxy in Settings)';
    proxyCheckLabel.append(proxyCheck, proxyCheckText);
    optRow.appendChild(proxyCheckLabel);

    const btnRow = doc.createElement('div');
    btnRow.className = 'xwm-sys-btn-row';
    const addBtn = doc.createElement('button');
    addBtn.type = 'submit';
    addBtn.className = 'xwm-sys-btn is-primary';
    addBtn.textContent = 'ADD APP';

    const addOpenBtn = doc.createElement('button');
    addOpenBtn.type = 'button';
    addOpenBtn.className = 'xwm-sys-btn';
    addOpenBtn.textContent = 'ADD & OPEN';
    btnRow.append(addBtn, addOpenBtn);

    const statusEl = doc.createElement('div');
    statusEl.className = 'xwm-sys-status';
    statusEl.dataset.xwmAppManagerStatus = '';
    statusEl.textContent =
      'Enter any http(s) URL. Leave App Name blank to fetch the page <title> and favicon automatically.';

    const submitAdd = async (openAfter) => {
      const rawUrl = urlInput.value.trim();
      if (!rawUrl) {
        statusEl.textContent = 'Please enter a website URL.';
        return;
      }
      addBtn.disabled = true;
      addOpenBtn.disabled = true;
      statusEl.textContent = 'Resolving title and favicon...';
      try {
        const added = await this.addWebApp({
          url: rawUrl,
          title: nameInput.value.trim() || undefined,
          category: catInput.value.trim() || 'WEB',
          useProxy: proxyCheck.checked,
          open: openAfter,
        });
        urlInput.value = '';
        nameInput.value = '';
        statusEl.textContent = `Added "${added.title}" (${added.url})`;
      } catch (err) {
        statusEl.textContent = `Error: ${err.message}`;
      } finally {
        addBtn.disabled = false;
        addOpenBtn.disabled = false;
      }
    };

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      submitAdd(false);
    });
    addOpenBtn.addEventListener('click', () => submitAdd(true));

    form.append(urlField, row2, optRow, btnRow, statusEl);
    addSec.append(addHeading, form);

    // Installed Web Apps List
    const listSec = doc.createElement('section');
    listSec.className = 'xwm-sys-section';
    const listHeading = doc.createElement('h3');
    listHeading.className = 'xwm-sys-heading';
    listHeading.textContent = 'Installed Web Apps';
    const listEl = doc.createElement('div');
    listEl.className = 'xwm-sys-app-list';
    listEl.dataset.xwmWebAppList = '';
    listSec.append(listHeading, listEl);

    const renderList = () => {
      const items = this.getWebApps();
      if (items.length === 0) {
        const empty = doc.createElement('div');
        empty.className = 'xwm-sys-status';
        empty.textContent = 'No web apps added yet.';
        listEl.replaceChildren(empty);
        return;
      }

      const frag = doc.createDocumentFragment();
      for (const app of items) {
        const row = doc.createElement('div');
        row.className = 'xwm-sys-app-row';
        row.dataset.xwmInstalledApp = app.id;

        const iconEl = createIconEl(doc, app.icon);
        if (iconEl) row.appendChild(iconEl);

        const info = doc.createElement('div');
        info.className = 'xwm-sys-app-info';
        const titleEl = doc.createElement('strong');
        titleEl.textContent = app.title;
        const urlMeta = doc.createElement('span');
        urlMeta.className = 'xwm-sys-app-url';
        urlMeta.textContent = `${app.url} [${app.useProxy ? 'PROXY' : 'DIRECT'}]`;
        info.append(titleEl, urlMeta);

        const actions = doc.createElement('div');
        actions.className = 'xwm-sys-btn-row';

        const openBtn = doc.createElement('button');
        openBtn.type = 'button';
        openBtn.className = 'xwm-sys-btn';
        openBtn.textContent = 'OPEN';
        openBtn.addEventListener('click', () => this.open(app.id));

        const delBtn = doc.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'xwm-sys-btn xwm-sys-btn-danger';
        delBtn.textContent = 'REMOVE';
        delBtn.addEventListener('click', () => this.removeWebApp(app.id));

        actions.append(openBtn, delBtn);
        row.append(info, actions);
        frag.appendChild(row);
      }

      listEl.replaceChildren(frag);
    };

    this.on('webapp:add', renderList, { signal: ctx.signal });
    this.on('webapp:remove', renderList, { signal: ctx.signal });
    renderList();

    wrap.append(addSec, listSec);
    body.appendChild(wrap);
  }

  #setStartMenuOpen(open, focusFirst = false) {
    if (!this.#startMenu) return;
    if (open) {
      this.#setTrayMenuOpen(false);
      this.closeContextMenu(false);
      this.#closeDockMenu();
    }
    this.#startMenu.hidden = !open;
    this.#startBtn?.setAttribute('aria-expanded', String(open));
    if (open && focusFirst) {
      const first = this.#startMenu.querySelector('.xwm-start-item');
      first?.focus();
    }
  }

  #setupClock() {
    if (!this.#clockEl) return;
    this.#clockTimeEl =
      this.#clockEl.querySelector('[data-xwm-clock-time]') || null;
    this.#clockDateEl =
      this.#clockEl.querySelector('[data-xwm-clock-date]') || null;
    if (!this.#clockTimeEl && !this.#clockDateEl) {
      this.#clockTimeEl = this.#clockEl;
    }

    this.#updateClock();
    this.#clockTimer = setInterval(() => this.#updateClock(), 1000);
    this.#clockTimer.unref?.();
  }

  #updateClock() {
    if (!this.#clockEl || this.#destroyed) return;
    const now = new Date();
    const hours24 = now.getHours();
    const mins = String(now.getMinutes()).padStart(2, '0');
    let timeStr;
    if (this.#clockFormat === '12h') {
      const suffix = hours24 >= 12 ? 'PM' : 'AM';
      const h12 = hours24 % 12 || 12;
      timeStr = `${String(h12).padStart(2, '0')}:${mins} ${suffix}`;
    } else {
      timeStr = `${String(hours24).padStart(2, '0')}:${mins}`;
    }

    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    const dateStr = `${year}-${month}-${day}`;

    if (this.#clockTimeEl && this.#clockTimeEl.textContent !== timeStr) {
      this.#clockTimeEl.textContent = timeStr;
    }
    if (this.#clockDateEl && this.#clockDateEl.textContent !== dateStr) {
      this.#clockDateEl.textContent = dateStr;
    }
    const fullTitle = now.toLocaleString();
    if (this.#clockEl.title !== fullTitle) {
      this.#clockEl.title = fullTitle;
    }
  }

  #triggerResetLayout() {
    if (this.#onResetLayout) {
      this.#onResetLayout(this);
      return;
    }
    this.resetLayout(this.#defaultAppIds);
  }

  #cycleDesign() {
    const idx = XWM_DESIGNS.indexOf(this.getDesign());
    this.setDesign(XWM_DESIGNS[(idx + 1) % XWM_DESIGNS.length]);
  }

  #populateMenuList(menuEl, items, onClose) {
    const doc = menuEl.ownerDocument || globalThis.document;
    const frag = doc.createDocumentFragment();

    for (const entry of items) {
      if (!entry) continue;
      if (entry.type === 'separator') {
        const hr = doc.createElement('hr');
        hr.className = 'xwm-menu-sep';
        hr.setAttribute('role', 'separator');
        frag.appendChild(hr);
        continue;
      }

      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'xwm-menu-item';
      if (entry.danger) {
        btn.classList.add('xwm-menu-item-danger');
      }
      if (entry.checked) {
        btn.classList.add('is-checked');
      }
      if (entry.role === 'menuitemradio' || entry.checked !== undefined) {
        btn.setAttribute('role', entry.role || 'menuitemradio');
        btn.setAttribute('aria-checked', String(Boolean(entry.checked)));
      } else {
        btn.setAttribute('role', 'menuitem');
      }
      if (entry.id) {
        btn.dataset.xwmMenuAction = entry.id;
      }
      if (entry.disabled) {
        btn.disabled = true;
      }

      const labelEl = doc.createElement('span');
      labelEl.className = 'xwm-menu-label';
      labelEl.textContent = entry.label;
      btn.appendChild(labelEl);

      if (entry.checked) {
        const mark = doc.createElement('span');
        mark.className = 'xwm-menu-mark';
        mark.setAttribute('aria-hidden', 'true');
        mark.textContent = '*';
        btn.appendChild(mark);
      } else if (entry.shortcut) {
        const hint = doc.createElement('span');
        hint.className = 'xwm-menu-hint';
        hint.textContent = entry.shortcut;
        btn.appendChild(hint);
      }

      btn.addEventListener('click', () => {
        onClose();
        entry.onSelect?.(this);
      });

      frag.appendChild(btn);
    }

    menuEl.replaceChildren(frag);
  }

  #handleMenuKeydown(e, menuEl, onEscape) {
    const doc = menuEl.ownerDocument || globalThis.document;
    const items = [...menuEl.querySelectorAll('.xwm-menu-item')].filter(
      (btn) => !btn.disabled
    );
    if (e.key === 'Escape') {
      e.preventDefault();
      onEscape();
      return;
    }
    if (items.length === 0) return;
    const idx = items.indexOf(doc.activeElement);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      items[(idx + 1) % items.length]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      items[(idx - 1 + items.length) % items.length]?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      items[0]?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      items[items.length - 1]?.focus();
    }
  }

  #setTrayMenuOpen(open, focusFirst = false) {
    if (!this.#trayMenu) return;
    if (open) {
      this.#setStartMenuOpen(false);
      this.#closeDockMenu();
      this.closeContextMenu(false);
      this.#renderTrayMenu();
    }
    this.#trayMenu.hidden = !open;
    this.#trayMenuBtn?.setAttribute('aria-expanded', String(open));
    if (open && focusFirst) {
      const first = [...this.#trayMenu.querySelectorAll('.xwm-menu-item')].find(
        (btn) => !btn.disabled
      );
      first?.focus();
    }
  }

  #renderTrayMenu() {
    if (!this.#trayMenu) return;
    const curDesign = this.getDesign();
    const curTheme = this.getTheme();
    const designLabel = DESIGN_META[curDesign]?.label || curDesign;

    const items = [
      {
        id: 'tile-grid',
        label: 'Tile Grid',
        onSelect: () => this.tileWindows('grid'),
      },
      {
        id: 'tile-horizontal',
        label: 'Tile Side-by-Side',
        onSelect: () => this.tileWindows('horizontal'),
      },
      {
        id: 'tile-vertical',
        label: 'Tile Stacked',
        onSelect: () => this.tileWindows('vertical'),
      },
      {
        id: 'cascade',
        label: 'Cascade Windows',
        onSelect: () => this.cascadeWindows(),
      },
      {
        id: 'minimize-all',
        label: 'Minimize All',
        onSelect: () => this.minimizeAll(),
      },
      { type: 'separator' },
      {
        id: 'design-next',
        label: `Design: ${designLabel} (Next)`,
        onSelect: () => this.#cycleDesign(),
      },
      {
        id: 'theme-dark',
        label: 'Theme: Dark',
        checked: curTheme === 'dark',
        onSelect: () => this.setTheme('dark'),
      },
      {
        id: 'theme-light',
        label: 'Theme: Light',
        checked: curTheme === 'light',
        onSelect: () => this.setTheme('light'),
      },
      {
        id: 'theme-hc',
        label: 'Theme: High Contrast',
        checked: curTheme === 'high-contrast',
        onSelect: () => this.setTheme('high-contrast'),
      },
    ];

    if (this.#apps.has(SYSTEM_APP_IDS.SETTINGS)) {
      items.push({
        id: 'open-settings',
        label: 'Settings...',
        onSelect: () => this.open(SYSTEM_APP_IDS.SETTINGS),
      });
    }
    if (this.#apps.has(SYSTEM_APP_IDS.APP_MANAGER)) {
      items.push({
        id: 'open-app-manager',
        label: 'Application Manager...',
        onSelect: () => this.open(SYSTEM_APP_IDS.APP_MANAGER),
      });
    }

    items.push(
      { type: 'separator' },
      {
        id: 'reset-layout',
        label: 'Reset Layout',
        danger: true,
        onSelect: () => this.#triggerResetLayout(),
      }
    );

    this.#populateMenuList(this.#trayMenu, items, () =>
      this.#setTrayMenuOpen(false)
    );
  }

  #buildDesktopMenuItems() {
    const curPanel = this.getPanelPosition();
    const curTheme = this.getTheme();
    const items = [];

    if (this.#startBtn && this.#startMenu) {
      items.push({
        id: 'open-apps',
        label: 'Open Applications',
        onSelect: () => this.#setStartMenuOpen(true, true),
      });
    }
    if (this.#apps.has(SYSTEM_APP_IDS.APP_MANAGER)) {
      items.push({
        id: 'open-app-manager',
        label: 'Application Manager...',
        onSelect: () => this.open(SYSTEM_APP_IDS.APP_MANAGER),
      });
    }
    if (items.length > 0) {
      items.push({ type: 'separator' });
    }

    items.push(
      {
        id: 'tile-grid',
        label: 'Tile Grid',
        onSelect: () => this.tileWindows('grid'),
      },
      {
        id: 'tile-horizontal',
        label: 'Tile Side-by-Side',
        onSelect: () => this.tileWindows('horizontal'),
      },
      {
        id: 'tile-vertical',
        label: 'Tile Stacked',
        onSelect: () => this.tileWindows('vertical'),
      },
      {
        id: 'cascade',
        label: 'Cascade Windows',
        onSelect: () => this.cascadeWindows(),
      },
      {
        id: 'minimize-all',
        label: 'Minimize All',
        onSelect: () => this.minimizeAll(),
      },
      { type: 'separator' },
      {
        id: 'design-next',
        label: `Design: ${DESIGN_META[this.getDesign()]?.label || this.getDesign()} (Next)`,
        onSelect: () => this.#cycleDesign(),
      },
      {
        id: 'toggle-theme',
        label: curTheme === 'light' ? 'Switch to Dark Mode' : 'Switch to Light Mode',
        onSelect: () => this.setTheme(curTheme === 'light' ? 'dark' : 'light'),
      },
      {
        id: 'toggle-panel-pos',
        label:
          curPanel === 'bottom' ? 'Panel: Move to Top' : 'Panel: Move to Bottom',
        onSelect: () =>
          this.setPanelPosition(curPanel === 'bottom' ? 'top' : 'bottom'),
      }
    );

    if (this.#apps.has(SYSTEM_APP_IDS.SETTINGS)) {
      items.push({
        id: 'open-settings',
        label: 'Settings...',
        onSelect: () => this.open(SYSTEM_APP_IDS.SETTINGS),
      });
    }

    items.push(
      { type: 'separator' },
      {
        id: 'reset-layout',
        label: 'Reset Layout',
        danger: true,
        onSelect: () => this.#triggerResetLayout(),
      }
    );

    return items;
  }

  #buildWindowMenuItems(win) {
    const winId = win.state.id;
    const mode = win.state.mode;
    const items = [];

    if (mode !== 'normal') {
      items.push({
        id: 'restore',
        label: 'Restore',
        onSelect: () =>
          this.setMode(
            winId,
            mode === 'minimized' ? win.state.prevMode || 'normal' : 'normal'
          ),
      });
    }
    if (win.app.minimizable && mode !== 'minimized') {
      items.push({
        id: 'minimize',
        label: 'Minimize',
        onSelect: () => this.setMode(winId, 'minimized'),
      });
    }
    if (win.app.maximizable && mode !== 'maximized') {
      items.push({
        id: 'maximize',
        label: 'Maximize',
        onSelect: () => this.setMode(winId, 'maximized'),
      });
    }

    items.push(
      { type: 'separator' },
      {
        id: 'dock-left',
        label: 'Dock Left',
        onSelect: () => this.snapWindow(winId, 'left'),
      },
      {
        id: 'dock-right',
        label: 'Dock Right',
        onSelect: () => this.snapWindow(winId, 'right'),
      },
      {
        id: 'dock-top',
        label: 'Dock Top',
        onSelect: () => this.snapWindow(winId, 'top'),
      },
      {
        id: 'dock-bottom',
        label: 'Dock Bottom',
        onSelect: () => this.snapWindow(winId, 'bottom'),
      },
      {
        id: 'dock-center',
        label: 'Center Window',
        onSelect: () => this.snapWindow(winId, 'center'),
      }
    );

    if (win.app.closable) {
      items.push(
        { type: 'separator' },
        {
          id: 'close',
          label: 'Close Window',
          danger: true,
          onSelect: () => this.close(winId),
        }
      );
    }

    return items;
  }

  #flushSave() {
    if (!this.#storage || this.#destroyed) return;
    this.#pendingSave = false;
    const payload = this.exportLayout();
    try {
      this.#storage.setItem(this.#storageKey, JSON.stringify(payload));
      this.#emit('layout:save', {
        storageKey: this.#storageKey,
        count: payload.windows.length,
      });
    } catch {
      // Ignore storage quota / privacy-mode errors
    }
  }

  #emit(name, detail) {
    this.dispatchEvent(new CustomEvent(name, { detail }));
  }

  #announce(message) {
    this.announce(message);
  }

  #handleWorkspaceResize() {
    if (this.#destroyed) return;
    const prev = this.#bounds;
    const next = this.#syncBounds();
    if (prev && prev.width === next.width && prev.height === next.height) {
      return;
    }

    for (const win of this.#windows.values()) {
      if (win.state.mode === 'normal') {
        const clamped = this.#clampRect(win.state, win.app);
        Object.assign(win.state, clamped);
        win.state.restoreRect = { ...clamped };
        this.#applyGeometry(win);
      }
      if (win.state.mode !== 'minimized') {
        this.#notifyResize(win);
      }
    }
  }

  #initGlobalEvents() {
    const doc = this.#root.ownerDocument || globalThis.document;
    const sig = this.#ac.signal;

    if (this.#startBtn && this.#startMenu) {
      this.#startBtn.addEventListener(
        'click',
        () => {
          this.#setStartMenuOpen(this.#startMenu.hidden, false);
        },
        { signal: sig }
      );

      this.#startMenu.addEventListener(
        'keydown',
        (e) => {
          const items = [...this.#startMenu.querySelectorAll('.xwm-start-item')];
          if (e.key === 'Escape') {
            e.preventDefault();
            this.#setStartMenuOpen(false);
            this.#startBtn?.focus();
            return;
          }
          if (items.length === 0) return;
          const idx = items.indexOf(doc.activeElement);
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            items[(idx + 1) % items.length]?.focus();
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            items[(idx - 1 + items.length) % items.length]?.focus();
          } else if (e.key === 'Home') {
            e.preventDefault();
            items[0]?.focus();
          } else if (e.key === 'End') {
            e.preventDefault();
            items[items.length - 1]?.focus();
          }
        },
        { signal: sig }
      );
    }

    if (this.#trayMenuBtn && this.#trayMenu) {
      this.#trayMenuBtn.addEventListener(
        'click',
        () => {
          this.#setTrayMenuOpen(this.#trayMenu.hidden, false);
        },
        { signal: sig }
      );

      this.#trayMenu.addEventListener(
        'keydown',
        (e) => {
          this.#handleMenuKeydown(e, this.#trayMenu, () => {
            this.#setTrayMenuOpen(false);
            this.#trayMenuBtn?.focus();
          });
        },
        { signal: sig }
      );
    }

    if (typeof globalThis.ResizeObserver === 'function') {
      this.#resizeObserver = new globalThis.ResizeObserver(() => {
        this.closeContextMenu(false);
        this.#handleWorkspaceResize();
      });
      this.#resizeObserver.observe(this.#workspace);
    } else if (typeof globalThis.addEventListener === 'function') {
      globalThis.addEventListener(
        'resize',
        () => {
          this.closeContextMenu(false);
          this.#handleWorkspaceResize();
        },
        { signal: sig }
      );
    }

    if (typeof globalThis.addEventListener === 'function') {
      globalThis.addEventListener(
        'pagehide',
        () => {
          if (this.#pendingSave) {
            if (this.#saveTimer !== null) {
              clearTimeout(this.#saveTimer);
              this.#saveTimer = null;
            }
            this.#flushSave();
          }
        },
        { signal: sig }
      );

      globalThis.addEventListener(
        'blur',
        () => {
          this.closeContextMenu(false);
          this.#setTrayMenuOpen(false);
        },
        { signal: sig }
      );
    }

    this.#root.addEventListener(
      'contextmenu',
      (e) => {
        if (!this.#contextMenuEnabled || this.#destroyed) return;
        if (e.ctrlKey) {
          this.closeContextMenu(false);
          return;
        }
        const rawTarget = e.target;
        const target =
          rawTarget?.nodeType === 1 ? rawTarget : rawTarget?.parentElement;
        if (!target) return;
        if (target.closest?.('.xwm-body')) {
          this.closeContextMenu(false);
          return;
        }

        const winEl = target.closest?.('[data-xwm-window]');
        const taskPill = target.closest?.('[data-xwm-task]');
        const targetWinId =
          winEl?.dataset?.xwmWindow || taskPill?.dataset?.xwmTask || null;

        if (targetWinId && this.#windows.has(targetWinId)) {
          e.preventDefault();
          const win = this.#windows.get(targetWinId);
          if (win && win.state.mode !== 'minimized') {
            this.focus(targetWinId);
          }
          this.openContextMenu({
            x: e.clientX ?? 0,
            y: e.clientY ?? 0,
            kind: 'window',
            winId: targetWinId,
          });
          return;
        }

        if (
          target === this.#workspace ||
          target.closest?.('[data-xwm-workspace]')
        ) {
          e.preventDefault();
          this.openContextMenu({
            x: e.clientX ?? 0,
            y: e.clientY ?? 0,
            kind: 'desktop',
          });
          return;
        }

        if (
          this.#panel &&
          (target === this.#panel || this.#panel.contains(target))
        ) {
          e.preventDefault();
          this.openContextMenu({
            x: e.clientX ?? 0,
            y: e.clientY ?? 0,
            kind: 'panel',
          });
        }
      },
      { signal: sig }
    );

    if (doc) {
      doc.addEventListener(
        'pointerdown',
        (e) => {
          if (
            this.#startMenu &&
            !this.#startMenu.hidden &&
            !this.#startMenu.contains(e.target) &&
            (!this.#startBtn || !this.#startBtn.contains(e.target))
          ) {
            this.#setStartMenuOpen(false);
          }

          if (
            this.#trayMenu &&
            !this.#trayMenu.hidden &&
            !this.#trayMenu.contains(e.target) &&
            (!this.#trayMenuBtn || !this.#trayMenuBtn.contains(e.target))
          ) {
            this.#setTrayMenuOpen(false);
          }

          if (
            this.#contextMenuEl &&
            !this.#contextMenuEl.contains(e.target)
          ) {
            this.closeContextMenu(false);
          }

          if (
            this.#openDockMenu &&
            !this.#openDockMenu.menuEl.contains(e.target) &&
            (!this.#openDockMenu.handleEl ||
              !this.#openDockMenu.handleEl.contains(e.target))
          ) {
            this.#closeDockMenu();
          }
        },
        { signal: sig }
      );
    }
  }
}

/**
 * Convenience alias for XWindowManager.mount(target, options).
 * @param {HTMLElement | string} [target]
 * @param {object} [options]
 * @returns {XWindowManager}
 */
export function createDesktop(target, options = {}) {
  return XWindowManager.mount(target, options);
}

export default XWindowManager;
