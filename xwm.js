/**
 * xwm.js - Zero-Dependency X-Window Desktop Manager Runtime
 * Pure ES Module, compositor-accelerated geometry, no virtual DOM, no build step.
 * @version 2.0.0
 */

export const XWM_VERSION = '2.0.0';
export const STORAGE_VERSION = 1;
const ATOM_PERSIST_PREFIX = '_XWM_PERSIST_';
const MOTIF_HINTS_ATOM = '_MOTIF_WM_HINTS';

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

const ICON_APP_DEFAULT =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='none' stroke='%239aa4b6' stroke-width='1.4'%3E%3Crect x='2' y='2.5' width='12' height='11' rx='1'/%3E%3Cpath d='M2 5.5h12M4.5 4h1M7 4h1'/%3E%3C/svg%3E";

const VALID_BG_FITS = Object.freeze([
  'cover',
  'contain',
  'tile',
  'center',
  'stretch',
]);
const VALID_BG_FIT_SET = new Set(VALID_BG_FITS);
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
 * Validate a custom CSS background color string safely (prevents CSS injection).
 * @param {unknown} raw
 * @returns {string | null}
 */
function sanitizeCssColor(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 64) return null;
  if (/[;{}\\"'\r\n]|url\s*\(|expression\s*\(/i.test(trimmed)) return null;
  const looksValid =
    /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(trimmed) ||
    /^rgba?\(\s*[\d.\s%,/]+\)$/i.test(trimmed) ||
    /^hsla?\(\s*[\d.\s%,/degturnrad]+\)$/i.test(trimmed) ||
    /^[a-z]{3,24}$/i.test(trimmed);
  if (!looksValid) return null;
  if (
    typeof globalThis.CSS?.supports === 'function' &&
    !globalThis.CSS.supports('color', trimmed)
  ) {
    return null;
  }
  return trimmed;
}

/**
 * Validate a custom wallpaper URL or image Data URI so CSS url("...") cannot be escaped.
 * @param {unknown} raw
 * @returns {string | null}
 */
function sanitizeBackgroundImage(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/["'\\\r\n\x00-\x1f]/.test(trimmed)) return null;
  if (trimmed.startsWith('data:')) {
    return /^data:image\/(?:png|jpe?g|webp|gif|svg\+xml|avif|bmp|x-icon)(?:;[a-z0-9=+-]+)*(?:;base64)?,[a-zA-Z0-9+/=%,._~!*()-]+$/i.test(
      trimmed
    )
      ? trimmed
      : null;
  }
  if (/[()]/.test(trimmed)) return null;
  if (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('/') ||
    trimmed.startsWith('./') ||
    trimmed.startsWith('../')
  ) {
    return trimmed;
  }
  return null;
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    if (typeof globalThis.FileReader !== 'function') {
      reject(new Error('FileReader API unavailable in this environment.'));
      return;
    }
    const reader = new globalThis.FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () =>
      reject(reader.error || new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
}

function loadImageElement(src) {
  return new Promise((resolve, reject) => {
    if (typeof globalThis.Image !== 'function') {
      reject(new Error('Image API unavailable.'));
      return;
    }
    const img = new globalThis.Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Invalid or corrupted image file.'));
    img.src = src;
  });
}

/**
 * Optimize uploaded wallpaper images so oversized camera/4K files fit safely in storage.
 * Preserves small files, SVGs, and animated GIFs untouched.
 * @param {File} file
 * @returns {Promise<string>}
 */
async function optimizeWallpaperFile(file) {
  if (!file || typeof file.size !== 'number') {
    throw new TypeError('No image file selected.');
  }
  if (file.type && !file.type.startsWith('image/')) {
    throw new TypeError(`Unsupported file type "${file.type}". Please choose an image.`);
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  const safeDirect = sanitizeBackgroundImage(rawDataUrl);
  if (!safeDirect) {
    throw new TypeError('Selected file could not be validated as a safe image.');
  }

  if (
    file.type === 'image/svg+xml' ||
    file.type === 'image/gif' ||
    file.size <= 350 * 1024
  ) {
    return safeDirect;
  }

  const doc = globalThis.document;
  if (
    !doc ||
    typeof doc.createElement !== 'function' ||
    typeof globalThis.Image !== 'function'
  ) {
    return safeDirect;
  }

  try {
    const img = await loadImageElement(safeDirect);
    const srcW = img.naturalWidth || img.width || 0;
    const srcH = img.naturalHeight || img.height || 0;
    if (!srcW || !srcH) return safeDirect;

    const encodeScaled = (maxDim, quality) => {
      const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
      const w = Math.max(1, Math.round(srcW * scale));
      const h = Math.max(1, Math.round(srcH * scale));
      const canvas = doc.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx2d = canvas.getContext?.('2d');
      if (!ctx2d) return safeDirect;
      ctx2d.drawImage(img, 0, 0, w, h);
      let out = canvas.toDataURL('image/webp', quality);
      if (!out.startsWith('data:image/webp')) {
        out = canvas.toDataURL('image/jpeg', quality);
      }
      return out;
    };

    let optimized = encodeScaled(1920, 0.85);
    if (optimized.length > 1_600_000) {
      optimized = encodeScaled(1280, 0.78);
    }
    return sanitizeBackgroundImage(optimized) || safeDirect;
  } catch {
    return safeDirect;
  }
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

function cloneAtomValue(value) {
  if (value === null || typeof value !== 'object') return value;
  if (typeof globalThis.structuredClone === 'function') {
    try {
      return globalThis.structuredClone(value);
    } catch {
      // Fall back to JSON cloning for uncloneable host values
    }
  }
  try {
    return JSON.parse(JSON.stringify(value));
  } catch {
    return value;
  }
}

const VALID_TILING_STRATEGIES = new Set([
  'grid',
  'horizontal',
  'vertical',
  'master-stack',
  'bsp',
]);

const SHORTCUT_KEY_ALIASES = Object.freeze({
  tab: 'Tab',
  esc: 'Escape',
  escape: 'Escape',
  enter: 'Enter',
  return: 'Enter',
  space: 'Space',
  spacebar: 'Space',
  ' ': 'Space',
  arrowleft: 'ArrowLeft',
  left: 'ArrowLeft',
  arrowright: 'ArrowRight',
  right: 'ArrowRight',
  arrowup: 'ArrowUp',
  up: 'ArrowUp',
  arrowdown: 'ArrowDown',
  down: 'ArrowDown',
  backspace: 'Backspace',
  delete: 'Delete',
  del: 'Delete',
  home: 'Home',
  end: 'End',
  pageup: 'PageUp',
  pagedown: 'PageDown',
});

function normalizeKeyToken(rawKey) {
  if (typeof rawKey !== 'string') return '';
  const trimmed = rawKey === ' ' ? ' ' : rawKey.trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();
  if (SHORTCUT_KEY_ALIASES[lower]) return SHORTCUT_KEY_ALIASES[lower];
  if (lower.length === 1 && lower >= 'a' && lower <= 'z') {
    return lower.toUpperCase();
  }
  if (/^f([1-9]|1[0-2])$/i.test(trimmed)) {
    return trimmed.toUpperCase();
  }
  return trimmed;
}

function normalizeShortcutCombo(raw) {
  if (typeof raw !== 'string') return '';
  const parts = raw
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return '';

  const mods = { Ctrl: false, Alt: false, Shift: false, Meta: false };
  let keyToken = '';

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    const lower = part.toLowerCase();
    const isLast = i === parts.length - 1;
    if (!isLast && (lower === 'ctrl' || lower === 'control')) {
      mods.Ctrl = true;
    } else if (!isLast && (lower === 'alt' || lower === 'option')) {
      mods.Alt = true;
    } else if (!isLast && lower === 'shift') {
      mods.Shift = true;
    } else if (
      !isLast &&
      (lower === 'meta' || lower === 'cmd' || lower === 'command' || lower === 'super' || lower === 'win')
    ) {
      mods.Meta = true;
    } else if (isLast) {
      if (
        lower === 'ctrl' ||
        lower === 'control' ||
        lower === 'alt' ||
        lower === 'shift' ||
        lower === 'meta'
      ) {
        return '';
      }
      keyToken = normalizeKeyToken(part);
    } else {
      return '';
    }
  }

  if (!keyToken) return '';
  const ordered = [];
  if (mods.Ctrl) ordered.push('Ctrl');
  if (mods.Alt) ordered.push('Alt');
  if (mods.Shift) ordered.push('Shift');
  if (mods.Meta) ordered.push('Meta');
  ordered.push(keyToken);
  return ordered.join('+');
}

function eventToShortcutCombo(ev) {
  if (!ev || typeof ev.key !== 'string') return '';
  const rawKey = ev.key;
  if (
    rawKey === 'Control' ||
    rawKey === 'Alt' ||
    rawKey === 'Shift' ||
    rawKey === 'Meta' ||
    rawKey === 'AltGraph'
  ) {
    return '';
  }

  let keyPart = rawKey;
  if (typeof ev.code === 'string') {
    if (/^Digit[0-9]$/.test(ev.code)) {
      keyPart = ev.code.slice(5);
    } else if (
      /^Key[A-Z]$/.test(ev.code) &&
      (rawKey === 'Unidentified' || rawKey.length !== 1 || rawKey.charCodeAt(0) > 127)
    ) {
      keyPart = ev.code.slice(3);
    }
  }

  const normalizedKey = normalizeKeyToken(keyPart);
  if (!normalizedKey) return '';

  const ordered = [];
  if (ev.ctrlKey) ordered.push('Ctrl');
  if (ev.altKey) ordered.push('Alt');
  if (ev.shiftKey) ordered.push('Shift');
  if (ev.metaKey) ordered.push('Meta');
  ordered.push(normalizedKey);
  return ordered.join('+');
}

function isEditableTarget(target) {
  if (!target || target.nodeType !== 1) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    return true;
  }
  const attr = target.getAttribute?.('contenteditable');
  return Boolean(
    target.isContentEditable || attr === 'true' || attr === ''
  );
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
  #showPopOutButton = false;
  #proxyUrl = null;
  #systemAppsConfig = { settings: true, appManager: true };
  #defaultAppIds = [];
  #onResetLayout = null;
  #contextMenuEnabled = true;
  #contextMenuBuilder = null;
  #contextMenuEl = null;
  #contextMenuReturnFocus = null;
  #desktopIconsEl = null;
  #desktopIconsEnabled = true;
  #desktopIconsVisible = true;
  #includeSystemIcons = false;
  #iconArrangeMode = 'column';
  #iconCellW = 92;
  #iconCellH = 96;
  #pinnedIcons = new Set();
  #hiddenIcons = new Set();
  #iconPositions = new Map();
  #iconElements = new Map();
  #selectedIconAppId = null;
  #activeIconDragCleanup = null;
  #background = { color: null, image: null, fit: 'cover' };
  #backgroundLockedByConfig = { color: false, image: false, fit: false };
  #iconVisibilityLockedByConfig = false;
  #workspaceCount = 1;
  #activeWorkspace = 0;
  #workspaceLabels = ['1'];
  #showPager = false;
  #pagerLockedByConfig = null;
  #workspacesLockedByConfig = false;
  #filterTaskbar = true;
  #pagerEl = null;
  #shortcutsEnabled = true;
  #shortcutsConfig = {};
  #shortcuts = new Map();
  #shortcutSeq = 0;
  #switcherEl = null;
  #switcherState = null;
  #tilingMode = 'floating';
  #masterRatio = 0.55;
  #tilingGap = 0;
  #suppressAutoTile = false;
  #mruOrder = [];
  #customTeardowns = [];
  #ownsRoot = false;
  #destroyed = false;

  #apps = new Map();
  #webApps = new Map();
  #windows = new Map();
  #lastAppRects = new Map();
  #bindings = new Map();
  #telemetryCache = new Map();
  #trayTeardowns = [];

  #topZ = 10;
  #topAboveZ = 1000;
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
    this.#showPopOutButton = Boolean(config.showPopOutButton);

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

    if (config.desktopIcons === false) {
      this.#desktopIconsEnabled = false;
      this.#desktopIconsVisible = false;
      this.#iconVisibilityLockedByConfig = true;
    } else if (config.desktopIcons && typeof config.desktopIcons === 'object') {
      const iconOpts = config.desktopIcons;
      this.#desktopIconsEnabled = true;
      if ('show' in iconOpts) {
        this.#desktopIconsVisible = Boolean(iconOpts.show);
        this.#iconVisibilityLockedByConfig = true;
      }
      this.#includeSystemIcons = Boolean(iconOpts.includeSystem);
      if (iconOpts.arrange === 'row' || iconOpts.arrange === 'column') {
        this.#iconArrangeMode = iconOpts.arrange;
      }
      if (Number.isFinite(iconOpts.cellWidth)) {
        this.#iconCellW = Math.max(72, iconOpts.cellWidth);
      }
      if (Number.isFinite(iconOpts.cellHeight)) {
        this.#iconCellH = Math.max(72, iconOpts.cellHeight);
      }
    }

    if (config.desktopBackground && typeof config.desktopBackground === 'object') {
      const bgCfg = config.desktopBackground;
      if ('color' in bgCfg) {
        this.#backgroundLockedByConfig.color = true;
        this.#background.color = sanitizeCssColor(bgCfg.color);
      }
      if ('image' in bgCfg) {
        this.#backgroundLockedByConfig.image = true;
        this.#background.image = sanitizeBackgroundImage(bgCfg.image);
      }
      if ('fit' in bgCfg && VALID_BG_FIT_SET.has(bgCfg.fit)) {
        this.#backgroundLockedByConfig.fit = true;
        this.#background.fit = bgCfg.fit;
      }
    }

    if (typeof config.workspaces === 'number') {
      this.#workspaceCount = clamp(Math.floor(config.workspaces), 1, 9);
      this.#showPager = this.#workspaceCount > 1;
      this.#workspacesLockedByConfig = true;
    } else if (config.workspaces && typeof config.workspaces === 'object') {
      const wsCfg = config.workspaces;
      this.#workspacesLockedByConfig = 'count' in wsCfg;
      if (Number.isFinite(wsCfg.count)) {
        this.#workspaceCount = clamp(Math.floor(wsCfg.count), 1, 9);
      }
      if (Array.isArray(wsCfg.labels) && wsCfg.labels.length > 0) {
        this.#workspaceLabels = wsCfg.labels.map((l, i) =>
          typeof l === 'string' && l.trim() ? l.trim() : String(i + 1)
        );
      }
      if ('showPager' in wsCfg) {
        this.#pagerLockedByConfig = Boolean(wsCfg.showPager);
        this.#showPager = Boolean(wsCfg.showPager);
      } else {
        this.#showPager = this.#workspaceCount > 1;
      }
      if ('filterTaskbar' in wsCfg) {
        this.#filterTaskbar = wsCfg.filterTaskbar !== false;
      }
    }
    this.#syncWorkspaceLabels();

    if (config.shortcuts === false) {
      this.#shortcutsEnabled = false;
    } else if (config.shortcuts && typeof config.shortcuts === 'object') {
      this.#shortcutsEnabled = config.shortcuts.enabled !== false;
      this.#shortcutsConfig = { ...config.shortcuts };
    }

    if (
      config.tilingMode === 'grid' ||
      config.tilingMode === 'master-stack' ||
      config.tilingMode === 'bsp' ||
      config.tilingMode === 'floating'
    ) {
      this.#tilingMode = config.tilingMode;
    }
    if (Number.isFinite(config.masterRatio)) {
      this.#masterRatio = clamp(config.masterRatio, 0.25, 0.8);
    }
    if (Number.isFinite(config.tilingGap)) {
      this.#tilingGap = Math.max(0, Math.round(config.tilingGap));
    }

    this.#enhanceShellDom(config);
    this.#setupPager();
    this.#setupDesktopIcons(config);
    this.#loadPersistedPrefs(config);
    this.#loadPersistedWallpaper();
    this.#loadPersistedIcons();
    this.#applyDesktopBackground();
    this.#setupAnnouncer(config.announcer || null);
    this.#setupClock();
    this.#registerDefaultShortcuts();
    this.#registerSystemApps();
    this.#loadPersistedWebApps();
    this.#initGlobalEvents();
    this.#syncBounds();
    this.#renderDesktopIcons();
    this.#renderPager();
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
      desktopIcon:
        appDef.desktopIcon === false
          ? false
          : appDef.desktopIcon === true
            ? true
            : appDef.desktopIcon && typeof appDef.desktopIcon === 'object'
              ? { ...appDef.desktopIcon }
              : null,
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
      popOutable: appDef.popOutable !== false,
      sticky: Boolean(appDef.sticky),
      alwaysOnTop: Boolean(appDef.alwaysOnTop),
      frameless: Boolean(appDef.frameless),
      floating: Boolean(appDef.floating),
      allowIframeAtoms: Boolean(appDef.allowIframeAtoms),
      defaultAtoms:
        appDef.defaultAtoms && typeof appDef.defaultAtoms === 'object'
          ? { ...appDef.defaultAtoms }
          : null,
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
    this.#renderDesktopIcons();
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
    if (this.#selectedIconAppId === appId) {
      this.#selectedIconAppId = null;
    }
    this.#renderStartMenu();
    this.#renderDesktopIcons();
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
        popOutable: app.popOutable,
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
      if (
        !existing.state.sticky &&
        existing.state.workspace !== this.#activeWorkspace
      ) {
        this.switchWorkspace(existing.state.workspace);
      }
      if (existing.state.mode === 'minimized') {
        this.setMode(appId, existing.state.prevMode || 'normal');
      }
      this.focus(appId);
      return existing.handle;
    }

    let parentWin = null;
    if (
      overrides.transientFor !== undefined &&
      overrides.transientFor !== null
    ) {
      parentWin = this.#windows.get(overrides.transientFor) || null;
      if (!parentWin) {
        throw new Error(
          `Invalid transientFor parent window: ${String(overrides.transientFor)}`
        );
      }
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

    const remembered = this.#lastAppRects.get(appId) || null;
    const hasExplicitRect =
      overrides.x !== undefined ||
      overrides.y !== undefined ||
      overrides.w !== undefined ||
      overrides.h !== undefined;
    const baseRect = !hasExplicitRect && remembered ? remembered : app.defaultRect;
    const existingSameApp = [...this.#windows.values()].filter(
      (w) => w.state.appId === appId
    ).length;
    const shouldCascade =
      overrides.x === undefined &&
      overrides.y === undefined &&
      (!remembered || existingSameApp > 0);
    const offset = shouldCascade
      ? (remembered ? existingSameApp % 6 : this.#windows.size % 6) *
        this.#cascadeOffset
      : 0;

    this.#syncBounds();
    const rect = this.#clampRect(
      {
        x: (overrides.x ?? baseRect.x) + offset,
        y: (overrides.y ?? baseRect.y) + offset,
        w: overrides.w ?? baseRect.w,
        h: overrides.h ?? baseRect.h,
      },
      app
    );

    const requestedMode =
      overrides.mode === 'minimized' || overrides.mode === 'maximized'
        ? overrides.mode
        : overrides.mode === 'normal'
          ? 'normal'
          : !hasExplicitRect && remembered?.mode === 'maximized'
            ? 'maximized'
            : 'normal';
    const prevMode =
      overrides.prevMode === 'maximized' ? 'maximized' : 'normal';
    const restoreRect = this.#clampRect(
      overrides.restoreRect || (!hasExplicitRect && remembered ? remembered : rect),
      app
    );

    const workspace = Number.isInteger(overrides.workspace)
      ? clamp(overrides.workspace, 0, this.#workspaceCount - 1)
      : parentWin
        ? parentWin.state.workspace
        : this.#activeWorkspace;
    const sticky = Boolean(overrides.sticky ?? app.sticky);
    const shaded = Boolean(overrides.shaded) && requestedMode !== 'maximized';
    const alwaysOnTop = Boolean(
      overrides.alwaysOnTop ?? parentWin?.state.alwaysOnTop ?? app.alwaysOnTop
    );
    const transientFor = parentWin ? parentWin.state.id : null;
    const baseFrameless = Boolean(overrides.frameless ?? app.frameless);
    const floating = Boolean(
      overrides.floating ?? (transientFor ? true : app.floating)
    );

    const zIndex = alwaysOnTop ? ++this.#topAboveZ : ++this.#topZ;

    const state = {
      id: winId,
      appId,
      title:
        typeof overrides.title === 'string' && overrides.title
          ? overrides.title
          : app.title,
      ...rect,
      zIndex,
      mode: requestedMode,
      prevMode,
      restoreRect,
      workspace,
      sticky,
      shaded,
      alwaysOnTop,
      transientFor,
      frameless: baseFrameless,
      floating,
    };

    const instance = this.#createWindowElement(app, state);
    instance.baseFrameless = baseFrameless;
    this.#seedWindowAtoms(instance, app, overrides);
    this.#syncMotifFrameless(instance);
    if (instance.state.shaded) {
      instance.el.dataset.shaded = 'true';
    }
    if (instance.state.alwaysOnTop) {
      instance.el.dataset.alwaysOnTop = 'true';
    }
    if (instance.state.frameless) {
      instance.el.dataset.frameless = 'true';
    }

    const ctx = this.#createMountContext(instance, overrides);
    instance.ctx = ctx;
    instance.handle = this.#createWindowHandle(instance);

    this.#windows.set(winId, instance);
    this.#mruOrder.unshift(winId);
    this.#workspace.appendChild(instance.el);
    if (this.#taskbar && instance.taskbarPill) {
      this.#taskbar.appendChild(instance.taskbarPill);
    }

    this.#applyGeometry(instance);
    this.#syncWindowControlStates(instance);
    this.#syncWorkspaceVisibility();
    this.#renderPager();

    try {
      const cleanup = app.onMount(instance.body, ctx);
      if (typeof cleanup === 'function') {
        instance.cleanup = cleanup;
      }
    } catch (err) {
      instance.ac.abort();
      for (const fn of [...instance.teardowns]) {
        try {
          fn();
        } catch {
          // Best-effort cleanup on failed mount
        }
      }
      instance.el.remove();
      instance.taskbarPill?.remove();
      this.#windows.delete(winId);
      const mruIdx = this.#mruOrder.indexOf(winId);
      if (mruIdx !== -1) this.#mruOrder.splice(mruIdx, 1);
      this.#renderPager();
      throw err;
    }

    if (
      state.mode !== 'minimized' &&
      (state.sticky || state.workspace === this.#activeWorkspace)
    ) {
      this.focus(winId);
    } else if (state.mode === 'minimized' && instance.taskbarPill) {
      instance.taskbarPill.classList.add('is-minimized');
    }

    if (!this.#suppressAutoTile && this.#tilingMode !== 'floating') {
      this.#autoRetile();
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

    for (const childId of this.getTransientChildren(winId)) {
      if (!this.close(childId, { force }) && !force) {
        return false;
      }
    }

    if (this.#openDockMenu?.winId === winId) {
      this.#closeDockMenu();
    }

    if (win.pip) {
      this.#redockWindow(win, { focus: false, notify: false });
    }

    win.cancelInteraction?.();
    win.ac.abort();

    this.#recordAppRect(win);

    if (typeof win.cleanup === 'function') {
      win.cleanup();
    }
    for (const fn of [...win.teardowns]) {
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
    const mruIdx = this.#mruOrder.indexOf(winId);
    if (mruIdx !== -1) {
      this.#mruOrder.splice(mruIdx, 1);
    }

    if (this.#focusedId === winId) {
      this.#focusedId = null;
      const next = this.#getTopWindow();
      if (next) {
        this.focus(next.state.id);
      }
    }

    this.#renderPager();
    if (!this.#suppressAutoTile && this.#tilingMode !== 'floating') {
      this.#autoRetile();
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
    if (!win.state.sticky && win.state.workspace !== this.#activeWorkspace) {
      return false;
    }

    if (this.#topZ >= 999 || this.#topAboveZ >= 1899) {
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
    if (win.state.alwaysOnTop) {
      win.state.zIndex = ++this.#topAboveZ;
    } else {
      win.state.zIndex = ++this.#topZ;
    }
    win.el.style.zIndex = String(win.state.zIndex);
    this.#focusedId = winId;

    const mruIdx = this.#mruOrder.indexOf(winId);
    if (mruIdx !== -1) {
      this.#mruOrder.splice(mruIdx, 1);
    }
    this.#mruOrder.unshift(winId);

    this.#raiseTransientDescendants(win);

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
      this.saveLayout();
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

    if (nextMode === 'maximized' && state.shaded) {
      this.setShaded(winId, false);
    }

    state.mode = nextMode;
    win.el.dataset.mode = nextMode;
    this.#applyGeometry(win);
    this.#syncWindowControlStates(win);

    if (nextMode === 'minimized') {
      for (const childId of this.getTransientChildren(winId)) {
        const child = this.#windows.get(childId);
        if (child && child.state.mode !== 'minimized') {
          child.minimizedWithParent = true;
          this.setMode(childId, 'minimized');
        }
      }
    } else if (prevMode === 'minimized') {
      for (const childId of this.getTransientChildren(winId)) {
        const child = this.#windows.get(childId);
        if (child && child.minimizedWithParent && child.state.mode === 'minimized') {
          child.minimizedWithParent = false;
          this.setMode(childId, child.state.prevMode || 'normal');
        }
      }
    }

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

    if (!this.#suppressAutoTile && this.#tilingMode !== 'floating') {
      this.#autoRetile();
    }

    this.#recordAppRect(win);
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
    if (win.pip) {
      if (win.pip.pipWin?.document) {
        win.pip.pipWin.document.title = nextTitle;
      }
      if (win.pip.pipTitleEl) {
        win.pip.pipTitleEl.textContent = nextTitle;
      }
    }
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
    this.#recordAppRect(win);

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
   * Set an X11-style per-window property atom.
   * @param {string} winId
   * @param {string} key
   * @param {unknown} value
   * @param {{ persist?: boolean }} [options]
   * @returns {boolean}
   */
  setAtom(winId, key, value, { persist = false } = {}) {
    this.#assertAlive();
    if (typeof key !== 'string' || !key) {
      throw new TypeError('setAtom requires a non-empty string key.');
    }
    const win = this.#windows.get(winId);
    if (!win) return false;

    const existed = win.atoms.has(key);
    const prevEntry = existed ? win.atoms.get(key) : null;
    const prevValue = existed ? prevEntry.value : undefined;
    const prevPersist = existed ? prevEntry.persist : false;
    const nextPersist = key.startsWith(ATOM_PERSIST_PREFIX) || Boolean(persist);

    if (existed && Object.is(prevValue, value) && prevPersist === nextPersist) {
      return false;
    }

    win.atoms.set(key, { value, persist: nextPersist });
    if (key === MOTIF_HINTS_ATOM) {
      this.#syncMotifFrameless(win);
    }
    this.#emit('window:atom', {
      winId,
      appId: win.state.appId,
      key,
      value,
      prevValue,
      deleted: false,
    });
    if (nextPersist || prevPersist) {
      this.saveLayout();
    }
    return true;
  }

  /**
   * Read an X11-style per-window property atom value.
   * @param {string} winId
   * @param {string} key
   * @returns {unknown}
   */
  getAtom(winId, key) {
    const win = this.#windows.get(winId);
    if (!win || typeof key !== 'string' || !key) return undefined;
    return win.atoms.get(key)?.value;
  }

  /**
   * Check whether a window has a given property atom key.
   * @param {string} winId
   * @param {string} key
   * @returns {boolean}
   */
  hasAtom(winId, key) {
    const win = this.#windows.get(winId);
    if (!win || typeof key !== 'string' || !key) return false;
    return win.atoms.has(key);
  }

  /**
   * Remove an X11-style property atom from a window.
   * @param {string} winId
   * @param {string} key
   * @returns {boolean}
   */
  deleteAtom(winId, key) {
    this.#assertAlive();
    const win = this.#windows.get(winId);
    if (!win || typeof key !== 'string' || !key || !win.atoms.has(key)) {
      return false;
    }
    const prevEntry = win.atoms.get(key);
    win.atoms.delete(key);
    if (key === MOTIF_HINTS_ATOM) {
      this.#syncMotifFrameless(win);
    }
    this.#emit('window:atom', {
      winId,
      appId: win.state.appId,
      key,
      value: undefined,
      prevValue: prevEntry.value,
      deleted: true,
    });
    if (prevEntry.persist) {
      this.saveLayout();
    }
    return true;
  }

  /**
   * Return a plain key-value snapshot of all atoms attached to a window.
   * @param {string} winId
   * @returns {Record<string, unknown>}
   */
  getAtoms(winId) {
    const win = this.#windows.get(winId);
    if (!win) return {};
    const out = {};
    for (const [key, entry] of win.atoms.entries()) {
      out[key] = entry.value;
    }
    return out;
  }

  /**
   * Mount a custom extension element inside a window's titlebar slot container.
   * Replacing an existing slotId cleanly unmounts the prior slot first.
   * @param {string} winId
   * @param {string} slotId
   * @param {(slotEl: HTMLElement, handle: object, ctx: object) => (void | (() => void))} renderFn
   * @returns {() => void}
   */
  mountTitlebarSlot(winId, slotId, renderFn) {
    this.#assertAlive();
    const win = this.#windows.get(winId);
    if (!win) {
      throw new Error(`Unknown XWM window: ${String(winId)}`);
    }
    if (typeof slotId !== 'string' || !slotId.trim()) {
      throw new TypeError(
        'mountTitlebarSlot requires a non-empty string "slotId".'
      );
    }
    if (typeof renderFn !== 'function') {
      throw new TypeError('mountTitlebarSlot requires a renderFn function.');
    }

    if (win.titlebarSlotMap.has(slotId)) {
      this.unmountTitlebarSlot(winId, slotId);
    }

    const doc = win.titlebarSlots.ownerDocument || globalThis.document;
    const slotEl = doc.createElement('div');
    slotEl.className = 'xwm-titlebar-slot';
    slotEl.dataset.xwmSlot = slotId;

    let slotCleanup = null;
    let cleaned = false;

    const unmount = () => {
      if (cleaned) return;
      cleaned = true;
      try {
        if (typeof slotCleanup === 'function') {
          slotCleanup();
        }
      } finally {
        slotEl.remove();
        const current = win.titlebarSlotMap.get(slotId);
        if (current && current.unmount === unmount) {
          win.titlebarSlotMap.delete(slotId);
        }
        const tdIdx = win.teardowns.indexOf(unmount);
        if (tdIdx !== -1) {
          win.teardowns.splice(tdIdx, 1);
        }
      }
    };

    const entry = { slotId, slotEl, unmount };
    win.titlebarSlotMap.set(slotId, entry);
    win.teardowns.push(unmount);

    try {
      slotCleanup = renderFn(slotEl, win.handle, win.ctx);
      win.titlebarSlots.appendChild(slotEl);
    } catch (err) {
      unmount();
      throw err;
    }

    return unmount;
  }

  /**
   * Unmount a previously mounted titlebar slot by slotId.
   * @param {string} winId
   * @param {string} slotId
   * @returns {boolean}
   */
  unmountTitlebarSlot(winId, slotId) {
    const win = this.#windows.get(winId);
    if (!win || typeof slotId !== 'string' || !slotId) return false;
    const entry = win.titlebarSlotMap.get(slotId);
    if (!entry) return false;
    entry.unmount();
    return true;
  }

  /**
   * Replace or clear a window's collapsible chrome drawer and optionally set open state.
   * @param {string} winId
   * @param {Node | DocumentFragment | null} elementOrNull
   * @param {{ open?: boolean }} [options]
   * @returns {boolean}
   */
  setWindowDrawer(winId, elementOrNull, options = {}) {
    this.#assertAlive();
    const win = this.#windows.get(winId);
    if (!win) return false;

    const prevOpen = this.isWindowDrawerOpen(winId);

    if (elementOrNull === null || elementOrNull === undefined) {
      win.drawerEl.replaceChildren();
      win.drawerEl.hidden = true;
      if (prevOpen) {
        this.#notifyResize(win);
        this.#emit('window:drawer', {
          winId,
          appId: win.state.appId,
          open: false,
        });
      }
      return false;
    }

    if (
      typeof elementOrNull !== 'object' ||
      typeof elementOrNull.nodeType !== 'number'
    ) {
      throw new TypeError(
        'setWindowDrawer expects a DOM Node, DocumentFragment, or null.'
      );
    }

    win.drawerEl.replaceChildren(elementOrNull);
    const hasContent = win.drawerEl.childNodes.length > 0;
    const hasOpenOpt =
      Boolean(options) &&
      typeof options === 'object' &&
      'open' in options &&
      options.open !== undefined;
    const nextOpen = hasContent
      ? hasOpenOpt
        ? Boolean(options.open)
        : prevOpen
      : false;
    win.drawerEl.hidden = !nextOpen;

    if (nextOpen !== prevOpen) {
      this.#notifyResize(win);
      this.#emit('window:drawer', {
        winId,
        appId: win.state.appId,
        open: nextOpen,
      });
    }

    return nextOpen;
  }

  /**
   * Toggle or set a window drawer's open state. Returns false if drawer is empty.
   * @param {string} winId
   * @param {boolean} [forceOpen]
   * @returns {boolean}
   */
  toggleWindowDrawer(winId, forceOpen) {
    this.#assertAlive();
    const win = this.#windows.get(winId);
    if (!win) return false;

    const prevOpen = this.isWindowDrawerOpen(winId);
    const hasContent = win.drawerEl.childNodes.length > 0;
    if (!hasContent) {
      if (prevOpen || !win.drawerEl.hidden) {
        win.drawerEl.hidden = true;
      }
      if (prevOpen) {
        this.#notifyResize(win);
        this.#emit('window:drawer', {
          winId,
          appId: win.state.appId,
          open: false,
        });
      }
      return false;
    }

    const nextOpen = forceOpen !== undefined ? Boolean(forceOpen) : !prevOpen;
    win.drawerEl.hidden = !nextOpen;
    if (nextOpen !== prevOpen) {
      this.#notifyResize(win);
      this.#emit('window:drawer', {
        winId,
        appId: win.state.appId,
        open: nextOpen,
      });
    }
    return nextOpen;
  }

  /**
   * Check whether a window's collapsible chrome drawer is currently open.
   * @param {string} winId
   * @returns {boolean}
   */
  isWindowDrawerOpen(winId) {
    const win = this.#windows.get(winId);
    if (!win) return false;
    return !win.drawerEl.hidden && win.drawerEl.childNodes.length > 0;
  }

  /**
   * Check whether Document Picture-in-Picture pop-out is supported in this environment.
   * @returns {boolean}
   */
  canPopOut() {
    return Boolean(
      globalThis.documentPictureInPicture &&
        typeof globalThis.documentPictureInPicture.requestWindow === 'function'
    );
  }

  /**
   * Check whether a window is currently detached in a Document PiP window.
   * @param {string} winId
   * @returns {boolean}
   */
  isPoppedOut(winId) {
    return Boolean(this.#windows.get(winId)?.pip);
  }

  /**
   * Detach a window's live body into an OS-level Document Picture-in-Picture window.
   * @param {string} winId
   * @param {{ width?: number, height?: number, disallowReturnToOpener?: boolean }} [options]
   * @returns {Promise<Window>}
   */
  async popOut(winId, options = {}) {
    this.#assertAlive();
    if (!this.canPopOut()) {
      throw new Error(
        'Document Picture-in-Picture is unavailable in this environment.'
      );
    }

    const win = this.#windows.get(winId);
    if (!win) {
      throw new Error(`Unknown XWM window: ${String(winId)}`);
    }
    if (!win.app.popOutable) {
      throw new Error(
        `Window "${winId}" (${win.state.appId}) does not allow pop-out.`
      );
    }

    if (win.pip) {
      win.pip.pipWin?.focus?.();
      return win.pip.pipWin;
    }

    const width = Number.isFinite(options?.width) ? options.width : win.state.w;
    const height = Number.isFinite(options?.height)
      ? options.height
      : win.state.h;

    const pipWin = await globalThis.documentPictureInPicture.requestWindow({
      width,
      height,
      disallowReturnToOpener: Boolean(options?.disallowReturnToOpener),
    });

    if (this.#destroyed || !this.#windows.has(winId)) {
      try {
        if (!pipWin.closed) pipWin.close?.();
      } catch {
        // Ignore PiP close errors during teardown race
      }
      throw new Error(
        `Window "${winId}" was closed before pop-out completed.`
      );
    }

    if (win.pip) {
      try {
        if (pipWin !== win.pip.pipWin && !pipWin.closed) {
          pipWin.close?.();
        }
      } catch {
        // Ignore duplicate PiP window close errors
      }
      win.pip.pipWin?.focus?.();
      return win.pip.pipWin;
    }

    const hostDoc = win.el.ownerDocument || globalThis.document;
    const pipDoc = pipWin.document;
    pipDoc.title = win.state.title;
    this.#mirrorStylesToDocument(hostDoc, pipDoc);

    const pipRoot = pipDoc.createElement('div');
    pipRoot.className = 'xwm-root xwm-pip-root';
    pipRoot.dataset.xwmRoot = '';
    pipRoot.dataset.xwmTheme = this.getTheme();
    pipRoot.dataset.xwmDesign = this.getDesign();
    pipRoot.dataset.xwmPip = 'true';

    const pipBar = pipDoc.createElement('header');
    pipBar.className = 'xwm-pip-bar';

    const pipTitleEl = pipDoc.createElement('span');
    pipTitleEl.className = 'xwm-pip-title';
    pipTitleEl.textContent = win.state.title;

    const pipRedockBtn = pipDoc.createElement('button');
    pipRedockBtn.type = 'button';
    pipRedockBtn.className = 'xwm-pip-redock';
    pipRedockBtn.textContent = 'REDOCK';

    const pipBodyHost = pipDoc.createElement('div');
    pipBodyHost.className = 'xwm-pip-body';

    pipBar.append(pipTitleEl, pipRedockBtn);
    pipRoot.append(pipBar, pipBodyHost);
    pipDoc.body.appendChild(pipRoot);

    const placeholderEl = hostDoc.createElement('div');
    placeholderEl.className = 'xwm-popout-placeholder';
    placeholderEl.dataset.xwmPopoutPlaceholder = winId;

    const statusLabel = hostDoc.createElement('span');
    statusLabel.className = 'xwm-popout-label';
    statusLabel.textContent = '[DETACHED WINDOW]';

    const actionsRow = hostDoc.createElement('div');
    actionsRow.className = 'xwm-popout-actions';

    const focusBtn = hostDoc.createElement('button');
    focusBtn.type = 'button';
    focusBtn.className = 'xwm-popout-btn';
    focusBtn.textContent = 'FOCUS';

    const placeholderRedockBtn = hostDoc.createElement('button');
    placeholderRedockBtn.type = 'button';
    placeholderRedockBtn.className = 'xwm-popout-btn';
    placeholderRedockBtn.textContent = 'REDOCK';

    actionsRow.append(focusBtn, placeholderRedockBtn);
    placeholderEl.append(statusLabel, actionsRow);

    win.el.dataset.poppedOut = 'true';
    const firstResizeHandle = win.el.querySelector?.('.xwm-resize') || null;
    if (firstResizeHandle) {
      win.el.insertBefore(placeholderEl, firstResizeHandle);
    } else {
      win.el.appendChild(placeholderEl);
    }
    pipBodyHost.appendChild(win.body);

    const pipAc = new AbortController();
    const unsubs = [
      this.on('theme:change', (ev) => {
        if (ev?.detail?.theme) {
          pipRoot.dataset.xwmTheme = ev.detail.theme;
        }
      }),
      this.on('design:change', (ev) => {
        if (ev?.detail?.design) {
          pipRoot.dataset.xwmDesign = ev.detail.design;
        }
      }),
    ];

    pipRedockBtn.addEventListener(
      'click',
      () => this.redock(winId),
      { signal: pipAc.signal }
    );
    focusBtn.addEventListener(
      'click',
      () => pipWin.focus?.(),
      { signal: pipAc.signal }
    );
    placeholderRedockBtn.addEventListener(
      'click',
      () => this.redock(winId),
      { signal: pipAc.signal }
    );
    pipWin.addEventListener(
      'pagehide',
      () => this.redock(winId),
      { signal: pipAc.signal }
    );

    win.pip = {
      pipWin,
      pipRoot,
      pipTitleEl,
      pipBodyHost,
      placeholderEl,
      ac: pipAc,
      unsubs,
    };

    this.#updateWindowLabels(win);
    this.#notifyResize(win);
    if (!this.#suppressAutoTile && this.#tilingMode !== 'floating') {
      this.#autoRetile();
    }
    this.#emit('window:popout', {
      winId,
      appId: win.state.appId,
      width,
      height,
    });
    this.#announce(`${win.state.title} popped out`);
    return pipWin;
  }

  /**
   * Restore a popped-out window body back into the main desktop workspace.
   * @param {string} winId
   * @returns {boolean}
   */
  redock(winId) {
    const win = this.#windows.get(winId);
    return this.#redockWindow(win, { focus: true, notify: true });
  }

  #redockWindow(win, { focus = true, notify = true } = {}) {
    if (!win || !win.pip) return false;

    const winId = win.state.id;
    const pip = win.pip;
    win.pip = null;

    pip.ac.abort();
    for (const unsub of pip.unsubs) {
      try {
        unsub();
      } catch {
        // Ignore unsubscribe failures
      }
    }

    delete win.el.dataset.poppedOut;
    if (pip.placeholderEl.parentNode === win.el) {
      win.el.insertBefore(win.body, pip.placeholderEl);
      pip.placeholderEl.remove();
    } else {
      pip.placeholderEl.remove();
      const firstResizeHandle = win.el.querySelector?.('.xwm-resize') || null;
      if (firstResizeHandle) {
        win.el.insertBefore(win.body, firstResizeHandle);
      } else {
        win.el.appendChild(win.body);
      }
    }

    try {
      if (pip.pipWin && !pip.pipWin.closed) {
        pip.pipWin.close?.();
      }
    } catch {
      // Ignore PiP close errors
    }

    this.#updateWindowLabels(win);
    if (notify) {
      this.#notifyResize(win);
    }
    if (!this.#suppressAutoTile && notify && this.#tilingMode !== 'floating') {
      this.#autoRetile();
    }
    if (focus && win.state.mode !== 'minimized') {
      this.focus(winId);
    }
    this.#emit('window:redock', { winId, appId: win.state.appId });
    this.#announce(`${win.state.title} redocked`);
    return true;
  }

  /**
   * Introspect available physical displays using getScreenDetails() with a safe screen fallback.
   * @returns {Promise<Array<{ id: string, label: string, left: number, top: number, width: number, height: number, availWidth: number, availHeight: number, isPrimary: boolean, isInternal: boolean, devicePixelRatio: number }>>}
   */
  async getDisplays() {
    const fallback = () => {
      const scr = globalThis.screen;
      const width = Number.isFinite(scr?.width)
        ? scr.width
        : globalThis.innerWidth || 1280;
      const height = Number.isFinite(scr?.height)
        ? scr.height
        : globalThis.innerHeight || 800;
      const availWidth = Number.isFinite(scr?.availWidth)
        ? scr.availWidth
        : width;
      const availHeight = Number.isFinite(scr?.availHeight)
        ? scr.availHeight
        : height;
      const left = Number.isFinite(scr?.availLeft) ? scr.availLeft : 0;
      const top = Number.isFinite(scr?.availTop) ? scr.availTop : 0;
      const dpr = Number.isFinite(globalThis.devicePixelRatio)
        ? globalThis.devicePixelRatio
        : 1;
      return [
        {
          id: 'display-0',
          label: 'Primary Display',
          left,
          top,
          width,
          height,
          availWidth,
          availHeight,
          isPrimary: true,
          isInternal: false,
          devicePixelRatio: dpr,
        },
      ];
    };

    if (typeof globalThis.getScreenDetails !== 'function') {
      return fallback();
    }

    try {
      const details = await globalThis.getScreenDetails();
      const screens = Array.isArray(details?.screens) ? details.screens : [];
      if (screens.length === 0) {
        return fallback();
      }
      const current = details.currentScreen || null;
      return screens.map((s, idx) => ({
        id: typeof s?.id === 'string' && s.id ? s.id : `display-${idx}`,
        label:
          typeof s?.label === 'string' && s.label
            ? s.label
            : s?.isPrimary || s === current
              ? 'Primary Display'
              : `Display ${idx + 1}`,
        left: Number.isFinite(s?.left) ? s.left : 0,
        top: Number.isFinite(s?.top) ? s.top : 0,
        width: Number.isFinite(s?.width) ? s.width : 1280,
        height: Number.isFinite(s?.height) ? s.height : 800,
        availWidth: Number.isFinite(s?.availWidth)
          ? s.availWidth
          : Number.isFinite(s?.width)
            ? s.width
            : 1280,
        availHeight: Number.isFinite(s?.availHeight)
          ? s.availHeight
          : Number.isFinite(s?.height)
            ? s.height
            : 800,
        isPrimary: Boolean(s?.isPrimary),
        isInternal: Boolean(s?.isInternal),
        devicePixelRatio: Number.isFinite(s?.devicePixelRatio)
          ? s.devicePixelRatio
          : Number.isFinite(globalThis.devicePixelRatio)
            ? globalThis.devicePixelRatio
            : 1,
      }));
    } catch {
      return fallback();
    }
  }

  /**
   * Configure the number of virtual workspaces (clamped to 1..9).
   * Windows on removed workspaces move safely to the last valid workspace.
   * @param {number} count
   */
  setWorkspaceCount(count) {
    this.#assertAlive();
    const raw = Number(count);
    const nextCount = Number.isFinite(raw) ? clamp(Math.floor(raw), 1, 9) : 1;
    const prevCount = this.#workspaceCount;
    if (nextCount === prevCount) return;

    this.#workspaceCount = nextCount;
    this.#syncWorkspaceLabels();
    if (this.#pagerLockedByConfig === null) {
      this.#showPager = nextCount > 1;
    }

    const prevActive = this.#activeWorkspace;
    if (this.#activeWorkspace >= nextCount) {
      this.#activeWorkspace = nextCount - 1;
    }

    for (const win of this.#windows.values()) {
      if (win.state.workspace >= nextCount) {
        const oldWs = win.state.workspace;
        win.state.workspace = nextCount - 1;
        this.#emit('window:workspace', {
          winId: win.state.id,
          appId: win.state.appId,
          workspace: win.state.workspace,
          prevWorkspace: oldWs,
          sticky: win.state.sticky,
        });
      }
    }

    this.#syncWorkspaceVisibility();
    this.#renderPager();
    if (this.#activeWorkspace !== prevActive) {
      const top = this.#getTopWindow();
      if (top) this.focus(top.state.id);
      this.#emit('workspace:change', {
        active: this.#activeWorkspace,
        previous: prevActive,
        count: nextCount,
      });
    }
    this.saveLayout();
  }

  /**
   * Return the configured virtual workspace count.
   * @returns {number}
   */
  getWorkspaceCount() {
    return this.#workspaceCount;
  }

  /**
   * Return the active zero-based virtual workspace index.
   * @returns {number}
   */
  getActiveWorkspace() {
    return this.#activeWorkspace;
  }

  /**
   * Switch to another virtual workspace without unmounting windows.
   * @param {number} index
   * @returns {boolean}
   */
  switchWorkspace(index) {
    this.#assertAlive();
    if (
      !Number.isInteger(index) ||
      index < 0 ||
      index >= this.#workspaceCount ||
      index === this.#activeWorkspace
    ) {
      return false;
    }

    const previous = this.#activeWorkspace;
    this.#closeSwitcher(false);
    this.#closeDockMenu();
    this.#setStartMenuOpen(false);
    this.#setTrayMenuOpen(false);
    this.closeContextMenu(false);

    const prevFocused = this.#focusedId
      ? this.#windows.get(this.#focusedId) ?? null
      : null;

    if (
      prevFocused &&
      !prevFocused.state.sticky &&
      prevFocused.state.workspace !== index
    ) {
      prevFocused.el.classList.remove('is-focused');
      if (prevFocused.taskbarPill) {
        prevFocused.taskbarPill.classList.remove('is-active');
        prevFocused.taskbarPill.setAttribute('aria-pressed', 'false');
      }
      if (prevFocused.app.onBlur) {
        prevFocused.app.onBlur(prevFocused.body, prevFocused.ctx);
      }
      for (const hook of prevFocused.hooks.blur) {
        hook(prevFocused.body, prevFocused.ctx);
      }
      this.#emit('window:blur', {
        winId: prevFocused.state.id,
        appId: prevFocused.state.appId,
      });
      this.#focusedId = null;
    }

    this.#activeWorkspace = index;
    this.#syncWorkspaceVisibility();
    this.#renderPager();

    if (!this.#focusedId) {
      const top = this.#getTopWindow();
      if (top) {
        this.focus(top.state.id);
      }
    }

    if (!this.#suppressAutoTile && this.#tilingMode !== 'floating') {
      this.#autoRetile();
    }

    this.#emit('workspace:change', {
      active: index,
      previous,
      count: this.#workspaceCount,
    });
    this.#announce(
      `Workspace ${this.#workspaceLabels[index] || String(index + 1)}`
    );
    this.saveLayout();
    return true;
  }

  /**
   * Move a window (and its transient children) to another workspace.
   * @param {string} winId
   * @param {number} index
   * @returns {boolean}
   */
  moveWindowToWorkspace(winId, index) {
    this.#assertAlive();
    const win = this.#windows.get(winId);
    if (
      !win ||
      !Number.isInteger(index) ||
      index < 0 ||
      index >= this.#workspaceCount
    ) {
      return false;
    }

    const targets = [win, ...this.#collectTransientDescendantInstances(winId)];
    let changedAny = false;
    let movedFocusedAway = false;

    for (const target of targets) {
      const prevWorkspace = target.state.workspace;
      if (prevWorkspace === index) continue;
      changedAny = true;
      target.state.workspace = index;
      if (
        this.#focusedId === target.state.id &&
        !target.state.sticky &&
        index !== this.#activeWorkspace
      ) {
        movedFocusedAway = true;
      }
      this.#emit('window:workspace', {
        winId: target.state.id,
        appId: target.state.appId,
        workspace: index,
        prevWorkspace,
        sticky: target.state.sticky,
      });
    }

    if (!changedAny) return false;

    if (movedFocusedAway && this.#focusedId) {
      const prev = this.#windows.get(this.#focusedId);
      if (prev) {
        prev.el.classList.remove('is-focused');
        prev.taskbarPill?.classList.remove('is-active');
        prev.taskbarPill?.setAttribute('aria-pressed', 'false');
        if (prev.app.onBlur) prev.app.onBlur(prev.body, prev.ctx);
        for (const hook of prev.hooks.blur) {
          hook(prev.body, prev.ctx);
        }
        this.#emit('window:blur', { winId: prev.state.id, appId: prev.state.appId });
      }
      this.#focusedId = null;
    }

    this.#syncWorkspaceVisibility();
    this.#renderPager();

    if (movedFocusedAway) {
      const top = this.#getTopWindow();
      if (top) this.focus(top.state.id);
    }

    if (!this.#suppressAutoTile && this.#tilingMode !== 'floating') {
      this.#autoRetile();
    }

    this.saveLayout();
    return true;
  }

  /**
   * Toggle sticky pinning across all virtual workspaces for a window.
   * @param {string} winId
   * @param {boolean} sticky
   * @returns {boolean}
   */
  setWindowSticky(winId, sticky) {
    this.#assertAlive();
    const win = this.#windows.get(winId);
    if (!win) return false;
    const nextSticky = Boolean(sticky);
    if (win.state.sticky === nextSticky) return false;

    win.state.sticky = nextSticky;
    this.#syncWorkspaceVisibility();
    this.#renderPager();

    if (!nextSticky && win.state.workspace !== this.#activeWorkspace && this.#focusedId === winId) {
      win.el.classList.remove('is-focused');
      win.taskbarPill?.classList.remove('is-active');
      win.taskbarPill?.setAttribute('aria-pressed', 'false');
      this.#focusedId = null;
      const top = this.#getTopWindow();
      if (top) this.focus(top.state.id);
    }

    if (!this.#suppressAutoTile && this.#tilingMode !== 'floating') {
      this.#autoRetile();
    }

    this.#emit('window:workspace', {
      winId,
      appId: win.state.appId,
      workspace: win.state.workspace,
      prevWorkspace: win.state.workspace,
      sticky: nextSticky,
    });
    this.saveLayout();
    return true;
  }

  /**
   * Set EWMH window shading (_NET_WM_STATE_SHADED) on a window.
   * @param {string} winId
   * @param {boolean} shaded
   * @returns {boolean}
   */
  setShaded(winId, shaded) {
    this.#assertAlive();
    const win = this.#windows.get(winId);
    if (!win) return false;
    const next = Boolean(shaded);
    if (next && win.state.mode === 'maximized') return false;
    if (win.state.shaded === next) return false;

    win.state.shaded = next;
    if (next) {
      win.el.dataset.shaded = 'true';
    } else {
      delete win.el.dataset.shaded;
    }

    this.#emit('window:shade', {
      winId,
      appId: win.state.appId,
      shaded: next,
    });
    this.#announce(`${win.state.title} ${next ? 'shaded' : 'unshaded'}`);
    this.saveLayout();
    return true;
  }

  /**
   * Toggle EWMH window shading for a window.
   * @param {string} winId
   * @returns {boolean} Resulting shaded state
   */
  toggleShade(winId) {
    const win = this.#windows.get(winId);
    if (!win) return false;
    this.setShaded(winId, !win.state.shaded);
    return win.state.shaded;
  }

  /**
   * Promote or demote a window in the _NET_WM_STATE_ABOVE layer (z-index 1000..1899).
   * @param {string} winId
   * @param {boolean} enabled
   * @returns {boolean}
   */
  setAlwaysOnTop(winId, enabled) {
    this.#assertAlive();
    const win = this.#windows.get(winId);
    if (!win) return false;
    const next = Boolean(enabled);
    if (win.state.alwaysOnTop === next) return false;

    win.state.alwaysOnTop = next;
    if (next) {
      win.el.dataset.alwaysOnTop = 'true';
      if (this.#topAboveZ >= 1899) this.#renormalizeZStack();
      win.state.zIndex = ++this.#topAboveZ;
    } else {
      delete win.el.dataset.alwaysOnTop;
      if (this.#topZ >= 999) this.#renormalizeZStack();
      win.state.zIndex = ++this.#topZ;
    }
    win.el.style.zIndex = String(win.state.zIndex);
    this.#raiseTransientDescendants(win);

    this.#emit('window:layer', {
      winId,
      appId: win.state.appId,
      alwaysOnTop: next,
    });
    this.saveLayout();
    return true;
  }

  /**
   * Return open direct transient child window IDs for a parent window.
   * @param {string} parentWinId
   * @returns {string[]}
   */
  getTransientChildren(parentWinId) {
    if (typeof parentWinId !== 'string' || !parentWinId) return [];
    const out = [];
    for (const win of this.#windows.values()) {
      if (win.state.transientFor === parentWinId) {
        out.push(win.state.id);
      }
    }
    return out;
  }

  /**
   * Register a normalized global shortcut handler (XGrabKey semantics).
   * @param {string} combo
   * @param {(ev: KeyboardEvent | null, ctx: object) => void} handler
   * @param {{ allowInInputs?: boolean, description?: string, priority?: number }} [options]
   * @returns {() => void}
   */
  registerShortcut(combo, handler, options = {}) {
    this.#assertAlive();
    const normalized = normalizeShortcutCombo(combo);
    if (!normalized) {
      throw new TypeError(`Invalid shortcut combo: "${String(combo)}"`);
    }
    if (typeof handler !== 'function') {
      throw new TypeError('registerShortcut requires a handler function.');
    }

    const entry = {
      id: ++this.#shortcutSeq,
      combo: normalized,
      handler,
      allowInInputs: Boolean(options?.allowInInputs),
      description:
        typeof options?.description === 'string' ? options.description : '',
      priority: Number.isFinite(options?.priority) ? options.priority : 0,
    };

    let list = this.#shortcuts.get(normalized);
    if (!list) {
      list = [];
      this.#shortcuts.set(normalized, list);
    }
    list.push(entry);
    list.sort((a, b) => b.priority - a.priority || b.id - a.id);

    this.#broadcastShortcutsSync();
    return () => this.unregisterShortcut(normalized, handler);
  }

  /**
   * Unregister a global shortcut by combo, or a specific handler for that combo.
   * @param {string} combo
   * @param {Function} [handler]
   * @returns {boolean}
   */
  unregisterShortcut(combo, handler) {
    const normalized = normalizeShortcutCombo(combo);
    if (!normalized || !this.#shortcuts.has(normalized)) return false;

    if (typeof handler === 'function') {
      const list = this.#shortcuts.get(normalized);
      const next = list.filter((e) => e.handler !== handler);
      if (next.length === list.length) return false;
      if (next.length === 0) {
        this.#shortcuts.delete(normalized);
      } else {
        this.#shortcuts.set(normalized, next);
      }
      this.#broadcastShortcutsSync();
      return true;
    }

    const removed = this.#shortcuts.delete(normalized);
    if (removed) {
      this.#broadcastShortcutsSync();
    }
    return removed;
  }

  /**
   * List registered global shortcut combos and descriptions.
   * @returns {Array<{ combo: string, description: string, allowInInputs: boolean }>}
   */
  getShortcuts() {
    const out = [];
    for (const [combo, list] of this.#shortcuts.entries()) {
      const top = list[0];
      out.push({
        combo,
        description: top?.description || '',
        allowInInputs: list.some((e) => e.allowInInputs),
      });
    }
    return out;
  }

  /**
   * Attach a dedicated MessageChannel IPC bridge to a hosted iframe element.
   * Re-initializes cleanly on reload and auto-closes ports on window close().
   * @param {string} winId
   * @param {HTMLIFrameElement} iframeEl
   * @param {{ allowIframeAtoms?: boolean, syncTitle?: boolean, onNavigate?: (data: object) => void, onMessage?: (type: string, data: object) => void }} [options]
   * @returns {() => void}
   */
  attachIframeBridge(winId, iframeEl, options = {}) {
    this.#assertAlive();
    const win = this.#windows.get(winId);
    if (!win) {
      throw new Error(`Unknown XWM window: ${String(winId)}`);
    }
    if (!iframeEl || typeof iframeEl.addEventListener !== 'function') {
      throw new TypeError('attachIframeBridge requires a valid iframe element.');
    }

    if (win.ipc?.cleanup) {
      win.ipc.cleanup();
    }

    const ipcState = {
      iframeEl,
      port1: null,
      allowIframeAtoms: Boolean(
        options?.allowIframeAtoms ?? win.app.allowIframeAtoms
      ),
      syncTitle: options?.syncTitle === true,
      onNavigate:
        typeof options?.onNavigate === 'function' ? options.onNavigate : null,
      onMessage:
        typeof options?.onMessage === 'function' ? options.onMessage : null,
      cleanup: null,
    };

    const closePort = () => {
      if (ipcState.port1) {
        try {
          ipcState.port1.onmessage = null;
          ipcState.port1.close?.();
        } catch {
          // Ignore port close errors
        }
        ipcState.port1 = null;
      }
    };

    const onLoad = () => {
      closePort();
      const targetWin = iframeEl.contentWindow;
      if (!targetWin || typeof targetWin.postMessage !== 'function') return;

      const payload = {
        type: 'xwm:ipc-init',
        winId,
        shortcuts: this.#getRegisteredShortcutCombos(),
        shortcutPolicies: this.#getShortcutPolicyMap(),
      };

      if (typeof globalThis.MessageChannel === 'function') {
        try {
          const channel = new globalThis.MessageChannel();
          channel.port1.onmessage = (ev) => {
            this.#handleIpcMessage(win, ev?.data, { fromPort: true });
          };
          channel.port1.start?.();
          ipcState.port1 = channel.port1;
          targetWin.postMessage(payload, '*', [channel.port2]);
          return;
        } catch {
          closePort();
        }
      }

      try {
        targetWin.postMessage(payload, '*');
      } catch {
        // Ignore cross-origin postMessage restrictions on initial handshake
      }
    };

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      iframeEl.removeEventListener('load', onLoad);
      closePort();
      if (win.ipc === ipcState) {
        win.ipc = null;
      }
      const idx = win.teardowns.indexOf(cleanup);
      if (idx !== -1) win.teardowns.splice(idx, 1);
    };

    ipcState.cleanup = cleanup;
    win.ipc = ipcState;
    win.teardowns.push(cleanup);
    iframeEl.addEventListener('load', onLoad);

    return cleanup;
  }

  /**
   * Send a structured IPC message to an iframe-hosted window over MessageChannel or postMessage fallback.
   * @param {string} winId
   * @param {string} type
   * @param {unknown} [payload]
   * @returns {boolean}
   */
  sendWindowMessage(winId, type, payload = null) {
    const win = this.#windows.get(winId);
    if (!win || !win.ipc || typeof type !== 'string' || !type) return false;
    const envelope = { channel: 'xwm:ipc', type, payload };
    if (win.ipc.port1) {
      try {
        win.ipc.port1.postMessage(envelope);
        return true;
      } catch {
        return false;
      }
    }
    const targetWin = win.ipc.iframeEl?.contentWindow;
    if (targetWin && typeof targetWin.postMessage === 'function') {
      try {
        targetWin.postMessage(envelope, '*');
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }

  /**
   * Set dynamic auto-tiling mode ('floating' | 'grid' | 'master-stack' | 'bsp').
   * @param {'floating' | 'grid' | 'master-stack' | 'bsp'} mode
   */
  setTilingMode(mode) {
    this.#assertAlive();
    if (
      mode !== 'floating' &&
      mode !== 'grid' &&
      mode !== 'master-stack' &&
      mode !== 'bsp'
    ) {
      throw new TypeError(`Invalid tiling mode: ${String(mode)}`);
    }
    this.#tilingMode = mode;
    if (mode !== 'floating') {
      this.#autoRetile();
    }
    this.#emit('layout:mode', {
      mode: this.#tilingMode,
      masterRatio: this.#masterRatio,
      gap: this.#tilingGap,
    });
    this.saveLayout();
  }

  /**
   * Read the active auto-tiling mode.
   * @returns {'floating' | 'grid' | 'master-stack' | 'bsp'}
   */
  getTilingMode() {
    return this.#tilingMode;
  }

  /**
   * Update Master-Stack split ratio (clamped to 0.25..0.80) and retile if active.
   * @param {number} ratio
   */
  setMasterRatio(ratio) {
    this.#assertAlive();
    const num = Number(ratio);
    const next = Number.isFinite(num) ? clamp(num, 0.25, 0.8) : 0.55;
    this.#masterRatio = next;
    if (this.#tilingMode === 'master-stack') {
      this.#autoRetile();
    }
    this.#emit('layout:mode', {
      mode: this.#tilingMode,
      masterRatio: this.#masterRatio,
      gap: this.#tilingGap,
    });
    this.saveLayout();
  }

  /**
   * Mark or unmark an individual window as floating (exempt from auto-tiling).
   * @param {string} winId
   * @param {boolean} floating
   * @returns {boolean}
   */
  setWindowFloating(winId, floating) {
    this.#assertAlive();
    const win = this.#windows.get(winId);
    if (!win) return false;
    const next = Boolean(floating);
    if (win.state.floating === next) return false;
    win.state.floating = next;
    if (this.#tilingMode !== 'floating') {
      this.#autoRetile();
    }
    this.saveLayout();
    return true;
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
   * Automatically arrange visible active-workspace windows into a non-overlapping layout.
   * @param {'grid' | 'horizontal' | 'vertical' | 'master-stack' | 'bsp'} [strategy]
   * @param {{ gap?: number, masterRatio?: number, respectFloating?: boolean }} [options]
   */
  tileWindows(strategy = 'grid', options = {}) {
    const resolvedStrategy = VALID_TILING_STRATEGIES.has(strategy)
      ? strategy
      : 'grid';
    const respectFloating = Boolean(options?.respectFloating);
    const visible = this.#getTileableWindows({ respectFloating });
    if (visible.length === 0) return;

    this.#syncBounds();
    const bounds = this.#getBounds();
    const gap = Number.isFinite(options?.gap)
      ? Math.max(0, Math.round(options.gap))
      : this.#tilingGap;
    const masterRatio = Number.isFinite(options?.masterRatio)
      ? clamp(options.masterRatio, 0.25, 0.8)
      : this.#masterRatio;

    const ordered = this.#orderTileWindows(visible, resolvedStrategy);
    const rects = this.#computeTilingRects(ordered.length, resolvedStrategy, bounds, {
      gap,
      masterRatio,
    });

    this.#suppressSave = true;
    try {
      ordered.forEach((win, idx) => {
        const rawRect = rects[idx];
        win.state.mode = 'normal';
        win.el.dataset.mode = 'normal';
        Object.assign(win.state, this.#clampRect(rawRect, win.app));
        win.state.restoreRect = {
          x: win.state.x,
          y: win.state.y,
          w: win.state.w,
          h: win.state.h,
        };
        this.#applyGeometry(win);
        this.#syncWindowControlStates(win);
        this.#notifyResize(win);
        this.#recordAppRect(win);
      });
    } finally {
      this.#suppressSave = false;
    }

    this.#emit('layout:tile', {
      strategy: resolvedStrategy,
      count: ordered.length,
    });
    this.#announce(`Tiled ${ordered.length} windows`);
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
        this.#recordAppRect(win);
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
   * @returns {{ version: number, windows: Array<object>, appRects: Record<string, object> }}
   */
  exportLayout() {
    for (const win of this.#windows.values()) {
      this.#recordAppRect(win);
    }
    return {
      version: STORAGE_VERSION,
      activeWorkspace: this.#activeWorkspace,
      workspaceCount: this.#workspaceCount,
      tilingMode: this.#tilingMode,
      masterRatio: this.#masterRatio,
      tilingGap: this.#tilingGap,
      windows: [...this.#windows.values()].map((win) => {
        const saved = {
          ...win.state,
          restoreRect: { ...win.state.restoreRect },
        };
        if (win.app.serializeState) {
          saved.savedState = win.app.serializeState(win.body, win.ctx);
        }
        const persistedAtoms = {};
        const persistedAtomKeys = [];
        for (const [key, entry] of win.atoms.entries()) {
          if (!entry.persist) continue;
          try {
            const encoded = JSON.stringify(entry.value);
            if (encoded === undefined) continue;
            persistedAtoms[key] = JSON.parse(encoded);
            persistedAtomKeys.push(key);
          } catch {
            // Skip non-JSON-serializable atom values cleanly
          }
        }
        if (persistedAtomKeys.length > 0) {
          saved.atoms = persistedAtoms;
          saved.persistedAtomKeys = persistedAtomKeys;
        }
        return saved;
      }),
      appRects: Object.fromEntries(
        [...this.#lastAppRects.entries()].map(([k, v]) => [k, { ...v }])
      ),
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
    const isValidPayload = Boolean(
      payload &&
        payload.version === STORAGE_VERSION &&
        Array.isArray(payload.windows)
    );

    if (isValidPayload) {
      this.#lastAppRects.clear();
      if (payload.appRects && typeof payload.appRects === 'object') {
        for (const [id, r] of Object.entries(payload.appRects)) {
          if (
            r &&
            Number.isFinite(r.x) &&
            Number.isFinite(r.y) &&
            Number.isFinite(r.w) &&
            Number.isFinite(r.h)
          ) {
            this.#lastAppRects.set(id, {
              x: Math.round(r.x),
              y: Math.round(r.y),
              w: Math.round(r.w),
              h: Math.round(r.h),
              mode: r.mode === 'maximized' ? 'maximized' : 'normal',
            });
          }
        }
      }

      const sorted = this.#sortSavedEntriesParentFirst(payload.windows);

      this.#suppressSave = true;
      this.#suppressAutoTile = true;
      try {
        for (const winId of [...this.#windows.keys()]) {
          this.close(winId, { force: true });
        }

        if (
          !this.#workspacesLockedByConfig &&
          Number.isInteger(payload.workspaceCount) &&
          payload.workspaceCount >= 1
        ) {
          this.#workspaceCount = clamp(payload.workspaceCount, 1, 9);
          this.#syncWorkspaceLabels();
          if (this.#pagerLockedByConfig === null) {
            this.#showPager = this.#workspaceCount > 1;
          }
        }
        if (Number.isInteger(payload.activeWorkspace)) {
          this.#activeWorkspace = clamp(
            payload.activeWorkspace,
            0,
            this.#workspaceCount - 1
          );
        }

        for (const saved of sorted) {
          if (!saved || !this.#apps.has(saved.appId)) continue;
          const openOpts = { ...saved };
          if (openOpts.transientFor && !this.#windows.has(openOpts.transientFor)) {
            delete openOpts.transientFor;
          }
          const handle = this.open(saved.appId, openOpts);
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
            win.state.shaded =
              Boolean(saved.shaded) && win.state.mode !== 'maximized';
            if (win.state.shaded) {
              win.el.dataset.shaded = 'true';
            } else {
              delete win.el.dataset.shaded;
            }
            win.el.dataset.mode = win.state.mode;
            this.#applyGeometry(win);
            this.#syncWindowControlStates(win);
            this.#recordAppRect(win);
          }
          restoredAny = true;
        }
        this.#syncWorkspaceVisibility();
        this.#renderPager();
      } finally {
        this.#suppressAutoTile = false;
        this.#suppressSave = false;
      }
    }

    const emptyDesktopSaved = isValidPayload && payload.windows.length === 0;
    const restored = restoredAny || emptyDesktopSaved;

    if (!restored && Array.isArray(fallbackAppIds)) {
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
      restored,
      count: this.#windows.size,
    });
    this.saveLayout({ immediate: true });
    return restored;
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
    this.#suppressAutoTile = true;
    try {
      for (const id of [...this.#windows.keys()]) {
        this.close(id, { force: true });
      }
      this.#lastAppRects.clear();
      for (const id of resolvedDefaults) {
        this.open(id);
      }
    } finally {
      this.#suppressAutoTile = false;
      this.#suppressSave = false;
    }

    if (this.#tilingMode !== 'floating') {
      this.#autoRetile();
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

        manager.attachIframeBridge(ctx.winId, iframe, {
          onNavigate: (data) => {
            if (typeof data?.url === 'string' && data.url) {
              activeUrl = data.url;
              urlDisplay.textContent = activeUrl;
              urlDisplay.title = activeUrl;
              extLink.setAttribute('href', activeUrl);
            }
          },
        });

        const ensureFrameUrl = () => {
          const canProxy = Boolean(manager.getProxyUrl());
          const effectiveProxy = proxyEnabled && canProxy;
          const expectedSrc = manager.#resolveFrameUrl(
            activeUrl,
            effectiveProxy
          );
          if (iframe.getAttribute('src') !== expectedSrc) {
            iframe.setAttribute('src', expectedSrc);
          }
        };

        const unsubPopout = manager.on('window:popout', (ev) => {
          if (ev?.detail?.winId === ctx.winId) {
            ensureFrameUrl();
          }
        });
        const unsubRedock = manager.on('window:redock', (ev) => {
          if (ev?.detail?.winId === ctx.winId) {
            ensureFrameUrl();
          }
        });
        ctx.onDestroy(() => {
          unsubPopout();
          unsubRedock();
        });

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
   * Auto-arrange visible desktop icons in a non-overlapping grid and persist coordinates.
   * @param {'column' | 'row'} [strategy]
   */
  arrangeDesktopIcons(strategy = this.#iconArrangeMode) {
    this.#assertAlive();
    const resolved = strategy === 'row' ? 'row' : 'column';
    this.#iconArrangeMode = resolved;
    this.#syncBounds();

    const visibleApps = [...this.#apps.values()].filter((app) =>
      this.#isAppShownOnDesktop(app)
    );
    visibleApps.forEach((app, idx) => {
      const pos = this.#getAutoGridPos(idx, resolved);
      this.#iconPositions.set(app.id, pos);
    });

    this.#renderDesktopIcons();
    this.#saveIcons();
    this.#emit('icons:change', {
      action: 'arrange',
      strategy: resolved,
      icons: this.getDesktopIcons(),
    });
    this.#announce('Desktop icons arranged');
  }

  /**
   * Show or hide the interactive desktop icons layer.
   * @param {boolean} visible
   */
  setDesktopIconsVisible(visible) {
    this.#assertAlive();
    if (!this.#desktopIconsEnabled) return;
    const next = Boolean(visible);
    if (this.#desktopIconsVisible === next) return;
    this.#desktopIconsVisible = next;
    this.#renderDesktopIcons();
    this.#savePrefs();
    this.#emit('icons:change', {
      action: 'visibility',
      visible: this.getDesktopIconsVisible(),
      icons: this.getDesktopIcons(),
    });
  }

  /**
   * Read whether desktop icons are enabled and visible.
   * @returns {boolean}
   */
  getDesktopIconsVisible() {
    return Boolean(this.#desktopIconsEnabled && this.#desktopIconsVisible);
  }

  /**
   * Explicitly pin or hide an application shortcut on the desktop canvas.
   * @param {string} appId
   * @param {boolean} pinned
   */
  setDesktopIconPinned(appId, pinned) {
    this.#assertAlive();
    if (!this.#apps.has(appId)) {
      throw new Error(`Unknown XWM app: ${appId}`);
    }
    if (pinned) {
      this.#hiddenIcons.delete(appId);
      this.#pinnedIcons.add(appId);
    } else {
      this.#pinnedIcons.delete(appId);
      this.#hiddenIcons.add(appId);
      if (this.#selectedIconAppId === appId) {
        this.#selectedIconAppId = null;
      }
    }
    this.#renderDesktopIcons();
    this.#saveIcons();
    this.#emit('icons:change', {
      action: pinned ? 'pin' : 'unpin',
      appId,
      icons: this.getDesktopIcons(),
    });
  }

  /**
   * Check whether a registered app is currently shown on the desktop.
   * @param {string} appId
   * @returns {boolean}
   */
  isDesktopIconPinned(appId) {
    const app = this.#apps.get(appId);
    return app ? this.#isAppShownOnDesktop(app) : false;
  }

  /**
   * Programmatically move a desktop icon within workspace bounds and persist its coordinates.
   * @param {string} appId
   * @param {{ x: number, y: number }} position
   */
  setDesktopIconPosition(appId, position = {}) {
    this.#assertAlive();
    if (!this.#apps.has(appId)) {
      throw new Error(`Unknown XWM app: ${appId}`);
    }
    const current = this.#iconPositions.get(appId) ?? { x: 16, y: 16 };
    const next = this.#clampIconPos(
      Number.isFinite(position.x) ? position.x : current.x,
      Number.isFinite(position.y) ? position.y : current.y
    );
    this.#iconPositions.set(appId, next);
    const btn = this.#iconElements.get(appId);
    if (btn) {
      btn.style.setProperty('--xwm-icon-x', `${next.x}px`);
      btn.style.setProperty('--xwm-icon-y', `${next.y}px`);
    }
    this.#saveIcons();
    this.#emit('icons:change', {
      action: 'move',
      appId,
      position: next,
      icons: this.getDesktopIcons(),
    });
  }

  /**
   * Return current desktop icon metadata and workspace coordinates.
   * @returns {Array<{ appId: string, label: string, x: number, y: number, icon: string, visible: boolean, pinned: boolean }>}
   */
  getDesktopIcons() {
    const out = [];
    for (const app of this.#apps.values()) {
      const visible =
        this.getDesktopIconsVisible() && this.#isAppShownOnDesktop(app);
      const shown = this.#isAppShownOnDesktop(app);
      if (!shown) continue;
      const pos = this.#iconPositions.get(app.id) ?? { x: 16, y: 16 };
      const label =
        typeof app.desktopIcon === 'object' &&
        typeof app.desktopIcon?.label === 'string' &&
        app.desktopIcon.label.trim()
          ? app.desktopIcon.label.trim()
          : app.title;
      out.push({
        appId: app.id,
        label,
        x: pos.x,
        y: pos.y,
        icon: app.icon || ICON_APP_DEFAULT,
        visible,
        pinned: shown,
      });
    }
    return out;
  }

  /**
   * Set custom desktop background color, image URL/Data URI, and/or wallpaper fit mode.
   * Values omitted remain unchanged; passing null or empty string clears that field.
   * @param {{ color?: string | null, image?: string | null, fit?: 'cover'|'contain'|'tile'|'center'|'stretch' }} [options]
   */
  setDesktopBackground(options = {}) {
    this.#assertAlive();
    if (!options || typeof options !== 'object') {
      throw new TypeError('setDesktopBackground expects an options object.');
    }

    if ('color' in options) {
      if (options.color === null || options.color === '') {
        this.#background.color = null;
      } else {
        const cleanColor = sanitizeCssColor(options.color);
        if (!cleanColor) {
          throw new TypeError(
            `Invalid or unsafe background color: "${String(options.color)}".`
          );
        }
        this.#background.color = cleanColor;
      }
    }

    if ('image' in options) {
      if (options.image === null || options.image === '') {
        this.#background.image = null;
      } else {
        const cleanImg = sanitizeBackgroundImage(options.image);
        if (!cleanImg) {
          throw new TypeError(
            'Invalid or unsafe background image URL / Data URI.'
          );
        }
        this.#background.image = cleanImg;
      }
    }

    if ('fit' in options) {
      if (!VALID_BG_FIT_SET.has(options.fit)) {
        throw new TypeError(
          `Invalid background fit "${String(options.fit)}". Expected one of: ${VALID_BG_FITS.join(', ')}.`
        );
      }
      this.#background.fit = options.fit;
    }

    this.#applyDesktopBackground();
    this.#savePrefs();
    const saveResult = this.#saveWallpaper();
    this.#emit('background:change', this.getDesktopBackground());
    return saveResult;
  }

  /**
   * Clear custom background color & uploaded wallpaper, restoring the active Design default.
   */
  resetDesktopBackground() {
    return this.setDesktopBackground({ color: null, image: null, fit: 'cover' });
  }

  /**
   * Read the active custom desktop background state.
   * @returns {{ color: string | null, image: string | null, fit: 'cover'|'contain'|'tile'|'center'|'stretch' }}
   */
  getDesktopBackground() {
    return {
      color: this.#background.color,
      image: this.#background.image,
      fit: this.#background.fit,
    };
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
      desktopBackground: this.getDesktopBackground(),
      desktopIconsVisible: this.getDesktopIconsVisible(),
      desktopIcons: this.getDesktopIcons(),
      bounds: { ...this.#getBounds() },
      focusedId: this.#focusedId,
      activeWorkspace: this.#activeWorkspace,
      workspaceCount: this.#workspaceCount,
      tilingMode: this.#tilingMode,
      masterRatio: this.#masterRatio,
      tilingGap: this.#tilingGap,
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
        workspace: w.state.workspace,
        sticky: w.state.sticky,
        shaded: w.state.shaded,
        alwaysOnTop: w.state.alwaysOnTop,
        transientFor: w.state.transientFor,
        frameless: w.state.frameless,
        floating: w.state.floating,
        drawerOpen: this.isWindowDrawerOpen(w.state.id),
        poppedOut: this.isPoppedOut(w.state.id),
        atoms: Object.fromEntries(
          [...w.atoms.entries()].map(([k, entry]) => [
            k,
            cloneAtomValue(entry.value),
          ])
        ),
      })),
      telemetry: Object.fromEntries(this.#telemetryCache.entries()),
    };
  }

  /**
   * Open the custom desktop, window, panel, or desktop-icon context menu at viewport coordinates.
   * @param {{ x: number, y: number, kind?: 'desktop'|'window'|'panel'|'icon', winId?: string | null, appId?: string | null, items?: Array<object> }} options
   * @returns {HTMLElement | null}
   */
  openContextMenu(options = {}) {
    this.#assertAlive();
    const kind = options.kind || 'desktop';
    const winId = options.winId ?? null;
    const appId = options.appId ?? null;
    const win = winId ? this.#windows.get(winId) ?? null : null;

    let items = Array.isArray(options.items)
      ? options.items
      : kind === 'icon' && appId
        ? this.#buildIconMenuItems(appId)
        : win
          ? this.#buildWindowMenuItems(win)
          : this.#buildDesktopMenuItems();

    if (!options.items && typeof this.#contextMenuBuilder === 'function') {
      const custom = this.#contextMenuBuilder({
        kind,
        winId,
        appId,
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
        : kind === 'icon'
          ? `App actions for ${this.#apps.get(appId)?.title || 'application'}`
          : kind === 'panel'
            ? 'Taskbar actions'
            : 'Desktop actions'
    );
    menu.dataset.xwmContextMenu = '';
    menu.dataset.xwmContextKind = kind;
    if (winId) {
      menu.dataset.xwmContextWin = winId;
    }
    if (appId) {
      menu.dataset.xwmContextApp = appId;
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

    this.#emit('contextmenu:open', { kind, winId, appId, x: left, y: top });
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
      desktopIcons: this.#desktopIconsEl,
      panel: this.#panel,
      pager: this.#pagerEl,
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

    this.#closeSwitcher(false);
    this.#closeDockMenu();
    this.#setTrayMenuOpen(false);
    this.closeContextMenu(false);
    this.#activeIconDragCleanup?.();
    this.#activeIconDragCleanup = null;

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
    for (const fn of this.#customTeardowns) {
      fn();
    }
    this.#customTeardowns = [];
    this.#iconElements.clear();
    this.#iconPositions.clear();
    this.#shortcuts.clear();
    this.#mruOrder = [];
    this.#lastAppRects.clear();
    this.#pinnedIcons.clear();
    this.#hiddenIcons.clear();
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

    const titlebarSlots = doc.createElement('div');
    titlebarSlots.className = 'xwm-titlebar-slots';
    titlebarSlots.dataset.xwmTitlebarSlots = state.id;
    header.appendChild(titlebarSlots);

    const controls = doc.createElement('div');
    controls.className = 'xwm-controls';

    const buttons = { popout: null, min: null, max: null, close: null };

    if (this.#showPopOutButton && app.popOutable) {
      const popoutBtn = doc.createElement('button');
      popoutBtn.type = 'button';
      popoutBtn.className = 'xwm-btn xwm-btn-popout';
      popoutBtn.dataset.act = 'popout';
      popoutBtn.dataset.xwmAct = 'popout';
      popoutBtn.textContent = '[^]';
      controls.appendChild(popoutBtn);
      buttons.popout = popoutBtn;
    }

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

    const drawerEl = doc.createElement('div');
    drawerEl.className = 'xwm-drawer';
    drawerEl.dataset.xwmDrawer = state.id;
    drawerEl.hidden = true;

    const body = doc.createElement('div');
    body.className = 'xwm-body';
    body.dataset.xwmBody = state.id;

    el.append(header, drawerEl, body);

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
      titlebarSlots,
      controls,
      buttons,
      drawerEl,
      body,
      taskbarPill,
      taskbarLabel,
      ac,
      atoms: new Map(),
      titlebarSlotMap: new Map(),
      pip: null,
      ipc: null,
      baseFrameless: false,
      minimizedWithParent: false,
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
      setAtom: (key, value, opts) => this.setAtom(winId, key, value, opts),
      getAtom: (key) => this.getAtom(winId, key),
      hasAtom: (key) => this.hasAtom(winId, key),
      deleteAtom: (key) => this.deleteAtom(winId, key),
      getAtoms: () => this.getAtoms(winId),
      mountTitlebarSlot: (slotId, renderFn) =>
        this.mountTitlebarSlot(winId, slotId, renderFn),
      unmountTitlebarSlot: (slotId) => this.unmountTitlebarSlot(winId, slotId),
      setWindowDrawer: (el, opts) => this.setWindowDrawer(winId, el, opts),
      toggleWindowDrawer: (forceOpen) =>
        this.toggleWindowDrawer(winId, forceOpen),
      isWindowDrawerOpen: () => this.isWindowDrawerOpen(winId),
      popOut: (opts) => this.popOut(winId, opts),
      redock: () => this.redock(winId),
      isPoppedOut: () => this.isPoppedOut(winId),
      moveToWorkspace: (index) => this.moveWindowToWorkspace(winId, index),
      setSticky: (sticky) => this.setWindowSticky(winId, sticky),
      setShaded: (shaded) => this.setShaded(winId, shaded),
      toggleShade: () => this.toggleShade(winId),
      setAlwaysOnTop: (enabled) => this.setAlwaysOnTop(winId, enabled),
      setFloating: (floating) => this.setWindowFloating(winId, floating),
      sendWindowMessage: (type, payload) =>
        this.sendWindowMessage(winId, type, payload),
      sendMessage: (type, payload) =>
        this.sendWindowMessage(winId, type, payload),
      attachIframeBridge: (iframeEl, opts) =>
        this.attachIframeBridge(winId, iframeEl, opts),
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
      titlebarSlots: win.titlebarSlots,
      drawerEl: win.drawerEl,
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
      setAtom: (key, value, opts) => this.setAtom(winId, key, value, opts),
      getAtom: (key) => this.getAtom(winId, key),
      hasAtom: (key) => this.hasAtom(winId, key),
      deleteAtom: (key) => this.deleteAtom(winId, key),
      getAtoms: () => this.getAtoms(winId),
      mountTitlebarSlot: (slotId, renderFn) =>
        this.mountTitlebarSlot(winId, slotId, renderFn),
      unmountTitlebarSlot: (slotId) => this.unmountTitlebarSlot(winId, slotId),
      setWindowDrawer: (el, opts) => this.setWindowDrawer(winId, el, opts),
      toggleWindowDrawer: (forceOpen) =>
        this.toggleWindowDrawer(winId, forceOpen),
      isWindowDrawerOpen: () => this.isWindowDrawerOpen(winId),
      popOut: (opts) => this.popOut(winId, opts),
      redock: () => this.redock(winId),
      isPoppedOut: () => this.isPoppedOut(winId),
      moveToWorkspace: (index) => this.moveWindowToWorkspace(winId, index),
      setSticky: (sticky) => this.setWindowSticky(winId, sticky),
      setShaded: (shaded) => this.setShaded(winId, shaded),
      toggleShade: () => this.toggleShade(winId),
      setAlwaysOnTop: (enabled) => this.setAlwaysOnTop(winId, enabled),
      setFloating: (floating) => this.setWindowFloating(winId, floating),
      sendWindowMessage: (type, payload) =>
        this.sendWindowMessage(winId, type, payload),
      sendMessage: (type, payload) =>
        this.sendWindowMessage(winId, type, payload),
      attachIframeBridge: (iframeEl, opts) =>
        this.attachIframeBridge(winId, iframeEl, opts),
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
    if (win.buttons.popout) {
      const popped = Boolean(win.pip);
      win.buttons.popout.textContent = popped ? '[v]' : '[^]';
      win.buttons.popout.title = popped ? 'Redock window' : 'Pop out window';
      win.buttons.popout.setAttribute(
        'aria-label',
        `${popped ? 'Redock' : 'Pop out'} ${title}`
      );
      win.buttons.popout.disabled = !popped && !this.canPopOut();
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
    const { el, header, dragHandle, state } = win;
    const onWin = (target, type, fn, opts) => {
      target.addEventListener(type, fn, opts);
      win.teardowns.push(() => target.removeEventListener(type, fn, opts));
    };

    onWin(
      el,
      'pointerdown',
      () => {
        if (this.#focusedId !== state.id) {
          this.focus(state.id);
        }
      },
      true
    );

    onWin(header, 'click', (e) => {
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      const act = btn.dataset.act;
      if (act === 'popout') {
        if (this.isPoppedOut(state.id)) {
          this.redock(state.id);
        } else if (this.canPopOut()) {
          void this.popOut(state.id).catch(() => {});
        }
      } else if (act === 'min') {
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
    });

    let middleToggledOnDown = false;
    onWin(header, 'pointerdown', (e) => {
      if (e.button !== 1) return;
      if (e.target.closest('[data-act], [data-xwm-slot]')) return;
      e.preventDefault();
      middleToggledOnDown = true;
      this.toggleShade(state.id);
      Promise.resolve().then(() => {
        middleToggledOnDown = false;
      });
    });

    onWin(header, 'auxclick', (e) => {
      if (e.button !== 1) return;
      if (e.target.closest('[data-act], [data-xwm-slot]')) return;
      e.preventDefault();
      if (middleToggledOnDown) {
        middleToggledOnDown = false;
        return;
      }
      this.toggleShade(state.id);
    });

    onWin(header, 'dblclick', (e) => {
      if (e.target.closest('[data-act], [data-xwm-slot]')) return;
      this.toggleMaximize(state.id);
    });

    if (dragHandle) {
      onWin(dragHandle, 'keydown', (e) => {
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
            this.#recordAppRect(win);
            this.#emit('window:move', {
              winId: state.id,
              appId: state.appId,
              rect: { x: state.x, y: state.y, w: state.w, h: state.h },
            });
            this.#announce(`${state.title} moved ${dirLabel}`);
            this.saveLayout();
          }
        });
    }

    // Drag via OS Pointer Capture + cached workspace bounds + latest-coord RAF
    onWin(header, 'pointerdown', (e) => {
      if (e.button !== 0 || !win.app.draggable) return;
      const interactive = e.target.closest(
        'button, input, select, textarea, a, [data-act], [data-xwm-slot]'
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
      this.#beginPointerDrag(win, e, captureEl, startedOnHandle);
    });

    onWin(win.body, 'pointerdown', (e) => {
      if (e.button !== 0 || !win.app.draggable || state.mode === 'maximized') {
        return;
      }
      const dragTarget = e.target.closest?.('[data-xwm-custom-drag]');
      if (!dragTarget) return;
      const innerInteractive = e.target.closest?.(
        'button, input, select, textarea, a, [data-act]'
      );
      if (innerInteractive && innerInteractive !== dragTarget) return;
      this.#beginPointerDrag(win, e, dragTarget, false);
    });

    // 8-Direction Resize via OS Pointer Capture + cached workspace bounds + latest-coord RAF
    onWin(el, 'pointerdown', (e) => {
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
            this.#recordAppRect(win);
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
      });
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

    if (
      win.app.popOutable &&
      (this.isPoppedOut(win.state.id) || this.canPopOut())
    ) {
      actions.push({
        label: this.isPoppedOut(win.state.id) ? 'Redock' : 'Pop Out',
        run: () => {
          if (this.isPoppedOut(win.state.id)) {
            this.redock(win.state.id);
          } else {
            void this.popOut(win.state.id).catch(() => {});
          }
        },
      });
    }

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

  #seedWindowAtoms(win, app, overrides = {}) {
    const persistedKeys = new Set(
      Array.isArray(overrides.persistedAtomKeys)
        ? overrides.persistedAtomKeys.filter(
            (k) => typeof k === 'string' && k.length > 0
          )
        : []
    );

    const seedSource = (source) => {
      if (!source || typeof source !== 'object') return;
      for (const [key, value] of Object.entries(source)) {
        if (!key) continue;
        const persist =
          key.startsWith(ATOM_PERSIST_PREFIX) || persistedKeys.has(key);
        win.atoms.set(key, { value, persist });
      }
    };

    seedSource(app.defaultAtoms);
    seedSource(overrides.atoms);
  }

  #mirrorStylesToDocument(sourceDoc, targetDoc) {
    const targetHead = targetDoc?.head;
    if (!sourceDoc || !targetHead) return;

    const nodes = sourceDoc.querySelectorAll?.(
      'link[rel="stylesheet"], style'
    );
    if (nodes) {
      for (const node of nodes) {
        const tag = node.tagName?.toLowerCase?.();
        if (tag === 'link') {
          const href = node.getAttribute?.('href') || node.href;
          if (!href) continue;
          const link = targetDoc.createElement('link');
          link.setAttribute('rel', 'stylesheet');
          try {
            const resolvedHref = sourceDoc.baseURI
              ? new URL(href, sourceDoc.baseURI).href
              : href;
            link.setAttribute('href', resolvedHref);
          } catch {
            link.setAttribute('href', href);
          }
          const media = node.getAttribute?.('media');
          if (media) link.setAttribute('media', media);
          targetHead.appendChild(link);
        } else if (tag === 'style') {
          const style = targetDoc.createElement('style');
          style.textContent = node.textContent || '';
          const media = node.getAttribute?.('media');
          if (media) style.setAttribute('media', media);
          targetHead.appendChild(style);
        }
      }
    }

    try {
      const sheets = sourceDoc.styleSheets;
      if (sheets && sheets.length) {
        for (const sheet of sheets) {
          try {
            if (sheet.href) continue;
            const ownerNode = sheet.ownerNode;
            if (
              ownerNode?.tagName?.toLowerCase?.() === 'style' &&
              ownerNode.textContent?.trim()
            ) {
              continue;
            }
            const rules = [...(sheet.cssRules || [])]
              .map((r) => r.cssText)
              .join('\n');
            if (rules) {
              const extraStyle = targetDoc.createElement('style');
              extraStyle.textContent = rules;
              targetHead.appendChild(extraStyle);
            }
          } catch {
            // Ignore cross-origin SecurityError when inspecting cssRules
          }
        }
      }
    } catch {
      // Ignore environments without styleSheets support
    }
  }

  #recordAppRect(win) {
    if (!win || !win.state) return;
    const { state } = win;
    const rr =
      state.mode === 'normal'
        ? { x: state.x, y: state.y, w: state.w, h: state.h }
        : state.restoreRect;
    if (!rr) return;
    const openMode =
      state.mode === 'maximized' ||
      (state.mode === 'minimized' && state.prevMode === 'maximized')
        ? 'maximized'
        : 'normal';
    this.#lastAppRects.set(state.appId, {
      x: rr.x,
      y: rr.y,
      w: rr.w,
      h: rr.h,
      mode: openMode,
    });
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
      if (!win.state.sticky && win.state.workspace !== this.#activeWorkspace) {
        continue;
      }
      if (!top || win.state.zIndex > top.state.zIndex) {
        top = win;
      }
    }
    return top;
  }

  #renormalizeZStack() {
    const normalWins = [];
    const aboveWins = [];
    for (const win of this.#windows.values()) {
      if (win.state.alwaysOnTop) {
        aboveWins.push(win);
      } else {
        normalWins.push(win);
      }
    }
    normalWins.sort((a, b) => a.state.zIndex - b.state.zIndex);
    aboveWins.sort((a, b) => a.state.zIndex - b.state.zIndex);

    normalWins.forEach((win, idx) => {
      win.state.zIndex = 10 + idx;
      win.el.style.zIndex = String(win.state.zIndex);
    });
    aboveWins.forEach((win, idx) => {
      win.state.zIndex = 1000 + idx;
      win.el.style.zIndex = String(win.state.zIndex);
    });

    this.#topZ = 10 + normalWins.length;
    this.#topAboveZ = 1000 + aboveWins.length;
  }

  #syncWorkspaceLabels() {
    const nextLabels = [];
    for (let i = 0; i < this.#workspaceCount; i++) {
      const existing = this.#workspaceLabels[i];
      nextLabels.push(
        typeof existing === 'string' && existing.trim()
          ? existing.trim()
          : String(i + 1)
      );
    }
    this.#workspaceLabels = nextLabels;
  }

  #setupPager() {
    if (!this.#panel) return;
    const doc = this.#panel.ownerDocument || globalThis.document;
    const existing = this.#panel.querySelector?.('[data-xwm-pager]') || null;
    if (existing) {
      this.#pagerEl = existing;
      return;
    }
    const pager = doc.createElement('div');
    pager.className = 'xwm-pager';
    pager.dataset.xwmPager = '';
    pager.setAttribute('role', 'tablist');
    pager.setAttribute('aria-label', 'Workspaces');
    pager.hidden = true;
    const insertBeforeEl = this.#taskbar || this.#tray || null;
    this.#panel.insertBefore(pager, insertBeforeEl);
    this.#pagerEl = pager;
  }

  #renderPager() {
    if (!this.#panel || !this.#pagerEl) return;
    const visible = this.#showPager;
    this.#pagerEl.hidden = !visible;
    if (visible) {
      this.#panel.dataset.xwmHasPager = '';
    } else {
      delete this.#panel.dataset.xwmHasPager;
      this.#pagerEl.replaceChildren();
      return;
    }

    const doc = this.#pagerEl.ownerDocument || globalThis.document;
    const occupied = new Set();
    for (const win of this.#windows.values()) {
      occupied.add(win.state.workspace);
    }

    const buttons = [];
    for (let i = 0; i < this.#workspaceCount; i++) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'xwm-ws-btn';
      btn.dataset.xwmWsBtn = String(i);
      btn.setAttribute('role', 'tab');
      const selected = i === this.#activeWorkspace;
      btn.setAttribute('aria-selected', String(selected));
      btn.setAttribute('aria-label', `Workspace ${this.#workspaceLabels[i] || i + 1}`);
      if (occupied.has(i)) {
        btn.dataset.hasWindows = 'true';
      }
      btn.textContent = this.#workspaceLabels[i] || String(i + 1);
      btn.addEventListener('click', () => this.switchWorkspace(i));
      buttons.push(btn);
    }
    this.#pagerEl.replaceChildren(...buttons);
  }

  #syncWorkspaceVisibility() {
    for (const win of this.#windows.values()) {
      const visible =
        win.state.sticky || win.state.workspace === this.#activeWorkspace;
      if (visible) {
        delete win.el.dataset.xwmWsHidden;
      } else {
        win.el.dataset.xwmWsHidden = '';
      }
      if (win.taskbarPill) {
        win.taskbarPill.hidden = this.#filterTaskbar && !visible;
        if (!this.#filterTaskbar && this.#workspaceCount > 1) {
          win.taskbarPill.dataset.xwmWs = win.state.sticky
            ? '*'
            : String(win.state.workspace + 1);
        } else {
          delete win.taskbarPill.dataset.xwmWs;
        }
      }
    }
  }

  #syncMotifFrameless(win) {
    if (!win) return;
    let frameless = Boolean(win.baseFrameless);
    if (win.atoms.has(MOTIF_HINTS_ATOM)) {
      const hints = win.atoms.get(MOTIF_HINTS_ATOM)?.value;
      if (hints === false) {
        frameless = true;
      } else if (hints && typeof hints === 'object' && 'decorations' in hints) {
        frameless = hints.decorations === false ? true : Boolean(win.baseFrameless);
      }
    }
    win.state.frameless = frameless;
    if (frameless) {
      win.el.dataset.frameless = 'true';
    } else {
      delete win.el.dataset.frameless;
    }
  }

  #collectTransientDescendantInstances(parentWinId) {
    const out = [];
    const queue = [parentWinId];
    const visited = new Set([parentWinId]);
    while (queue.length > 0) {
      const curId = queue.shift();
      for (const child of this.#windows.values()) {
        if (
          child.state.transientFor !== curId ||
          visited.has(child.state.id)
        ) {
          continue;
        }
        visited.add(child.state.id);
        out.push(child);
        queue.push(child.state.id);
      }
    }
    return out;
  }

  #raiseTransientDescendants(parentWin) {
    const descendants = this.#collectTransientDescendantInstances(
      parentWin.state.id
    );
    for (const child of descendants) {
      if (child.state.mode === 'minimized') continue;
      if (child.state.alwaysOnTop) {
        if (this.#topAboveZ >= 1899) this.#renormalizeZStack();
        child.state.zIndex = ++this.#topAboveZ;
      } else {
        if (this.#topZ >= 999) this.#renormalizeZStack();
        child.state.zIndex = ++this.#topZ;
      }
      child.el.style.zIndex = String(child.state.zIndex);
    }
  }

  #sortSavedEntriesParentFirst(entries) {
    const baseSorted = [...entries].sort(
      (a, b) => (a?.zIndex ?? 0) - (b?.zIndex ?? 0)
    );
    const byId = new Map();
    for (const entry of baseSorted) {
      if (entry?.id) byId.set(entry.id, entry);
    }
    const ordered = [];
    const visited = new Set();
    const visit = (entry, stack = new Set()) => {
      const id = entry?.id;
      if (!entry || (id && visited.has(id))) return;
      if (entry.transientFor && byId.has(entry.transientFor)) {
        const parent = byId.get(entry.transientFor);
        if (!stack.has(parent.id)) {
          if (id) stack.add(id);
          visit(parent, stack);
        }
      }
      if (id) visited.add(id);
      ordered.push(entry);
    };
    for (const entry of baseSorted) {
      visit(entry);
    }
    return ordered;
  }

  #beginPointerDrag(win, e, captureEl, startedOnHandle) {
    const { el, state } = win;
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
        this.#recordAppRect(win);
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
      if (!this.#backgroundLockedByConfig.color && 'backgroundColor' in prefs) {
        this.#background.color = sanitizeCssColor(prefs.backgroundColor);
      }
      if (
        !this.#backgroundLockedByConfig.fit &&
        VALID_BG_FIT_SET.has(prefs.backgroundFit)
      ) {
        this.#background.fit = prefs.backgroundFit;
      }
      if (
        !this.#iconVisibilityLockedByConfig &&
        typeof prefs.showDesktopIcons === 'boolean' &&
        this.#desktopIconsEnabled
      ) {
        this.#desktopIconsVisible = prefs.showDesktopIcons;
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
          backgroundColor: this.#background.color,
          backgroundFit: this.#background.fit,
          showDesktopIcons: this.#desktopIconsVisible,
        })
      );
    } catch {
      // Ignore storage quota errors
    }
  }

  #loadPersistedWallpaper() {
    if (!this.#storage || this.#backgroundLockedByConfig.image) return;
    try {
      const raw = this.#storage.getItem(`${this.#storageKey}:wallpaper`);
      if (!raw) return;
      const safe = sanitizeBackgroundImage(raw);
      if (safe) {
        this.#background.image = safe;
      }
    } catch {
      // Ignore storage read errors
    }
  }

  #saveWallpaper() {
    if (!this.#storage || this.#destroyed) {
      return { ok: true };
    }
    const key = `${this.#storageKey}:wallpaper`;
    try {
      if (!this.#background.image) {
        this.#storage.removeItem(key);
      } else {
        this.#storage.setItem(key, this.#background.image);
      }
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error:
          err?.message ||
          'Wallpaper image exceeds browser localStorage quota.',
      };
    }
  }

  #loadPersistedIcons() {
    if (!this.#storage) return;
    try {
      const raw = this.#storage.getItem(`${this.#storageKey}:icons`);
      if (!raw) return;
      const data = JSON.parse(raw);
      if (!data || typeof data !== 'object') return;
      if (Array.isArray(data.pinned)) {
        for (const id of data.pinned) {
          if (typeof id === 'string' && id) this.#pinnedIcons.add(id);
        }
      }
      if (Array.isArray(data.hidden)) {
        for (const id of data.hidden) {
          if (typeof id === 'string' && id && !this.#pinnedIcons.has(id)) {
            this.#hiddenIcons.add(id);
          }
        }
      }
      if (data.positions && typeof data.positions === 'object') {
        for (const [id, pos] of Object.entries(data.positions)) {
          if (
            pos &&
            Number.isFinite(pos.x) &&
            Number.isFinite(pos.y)
          ) {
            this.#iconPositions.set(id, {
              x: Math.round(pos.x),
              y: Math.round(pos.y),
            });
          }
        }
      }
    } catch {
      // Ignore malformed stored icon positions
    }
  }

  #saveIcons() {
    if (!this.#storage || this.#destroyed) return;
    try {
      this.#storage.setItem(
        `${this.#storageKey}:icons`,
        JSON.stringify({
          pinned: [...this.#pinnedIcons],
          hidden: [...this.#hiddenIcons],
          positions: Object.fromEntries(this.#iconPositions.entries()),
        })
      );
    } catch {
      // Ignore storage quota errors
    }
  }

  #applyDesktopBackground() {
    if (!this.#root) return;
    if (this.#background.color) {
      this.#root.dataset.xwmHasBgColor = '';
      this.#root.style.setProperty(
        '--xwm-custom-bg-color',
        this.#background.color
      );
    } else {
      delete this.#root.dataset.xwmHasBgColor;
      this.#root.style.removeProperty('--xwm-custom-bg-color');
    }

    if (this.#background.image) {
      const fitMap = {
        cover: { size: 'cover', repeat: 'no-repeat', pos: 'center center' },
        contain: { size: 'contain', repeat: 'no-repeat', pos: 'center center' },
        tile: { size: 'auto', repeat: 'repeat', pos: 'left top' },
        center: { size: 'auto', repeat: 'no-repeat', pos: 'center center' },
        stretch: { size: '100% 100%', repeat: 'no-repeat', pos: 'center center' },
      };
      const cfg = fitMap[this.#background.fit] || fitMap.cover;
      this.#root.dataset.xwmHasBgImage = '';
      this.#root.style.setProperty(
        '--xwm-custom-bg-image',
        `url("${this.#background.image}")`
      );
      this.#root.style.setProperty('--xwm-custom-bg-size', cfg.size);
      this.#root.style.setProperty('--xwm-custom-bg-repeat', cfg.repeat);
      this.#root.style.setProperty('--xwm-custom-bg-pos', cfg.pos);
    } else {
      delete this.#root.dataset.xwmHasBgImage;
      this.#root.style.removeProperty('--xwm-custom-bg-image');
      this.#root.style.removeProperty('--xwm-custom-bg-size');
      this.#root.style.removeProperty('--xwm-custom-bg-repeat');
      this.#root.style.removeProperty('--xwm-custom-bg-pos');
    }
  }

  #setupDesktopIcons(config) {
    const doc = this.#workspace.ownerDocument || globalThis.document;
    const provided =
      config.desktopIconsEl ||
      this.#workspace.querySelector('[data-xwm-desktop-icons]') ||
      null;

    if (provided) {
      this.#desktopIconsEl = provided;
    } else if (this.#desktopIconsEnabled && doc) {
      const layer = doc.createElement('div');
      if (typeof this.#workspace.insertBefore === 'function') {
        this.#workspace.insertBefore(layer, this.#workspace.firstChild);
      } else {
        this.#workspace.appendChild(layer);
      }
      this.#desktopIconsEl = layer;
    }

    if (this.#desktopIconsEl) {
      this.#desktopIconsEl.classList.add('xwm-desktop-icons');
      this.#desktopIconsEl.dataset.xwmDesktopIcons = '';
      this.#desktopIconsEl.setAttribute('role', 'listbox');
      this.#desktopIconsEl.setAttribute('aria-label', 'Desktop icons');

      const onKeydown = (e) => this.#handleDesktopIconsKeydown(e);
      this.#desktopIconsEl.addEventListener('keydown', onKeydown);
      this.#customTeardowns.push(() =>
        this.#desktopIconsEl?.removeEventListener('keydown', onKeydown)
      );
    }

    const onWorkspacePointerDown = (e) => {
      const rawTarget = e.target;
      const target =
        rawTarget?.nodeType === 1 ? rawTarget : rawTarget?.parentElement;
      if (!target) return;
      if (
        !target.closest?.('[data-xwm-desktop-icon]') &&
        !target.closest?.('[data-xwm-window]') &&
        this.#selectedIconAppId !== null
      ) {
        this.#selectDesktopIcon(null, false);
      }
    };
    this.#workspace.addEventListener('pointerdown', onWorkspacePointerDown);
    this.#customTeardowns.push(() =>
      this.#workspace?.removeEventListener('pointerdown', onWorkspacePointerDown)
    );
  }

  #isAppShownOnDesktop(app) {
    if (!app) return false;
    if (this.#hiddenIcons.has(app.id)) return false;
    if (this.#pinnedIcons.has(app.id)) return true;
    if (
      app.desktopIcon === false ||
      (typeof app.desktopIcon === 'object' && app.desktopIcon?.show === false)
    ) {
      return false;
    }
    if (
      app.desktopIcon === true ||
      (typeof app.desktopIcon === 'object' && app.desktopIcon?.show === true)
    ) {
      return true;
    }
    return this.#includeSystemIcons ? true : !app.system;
  }

  #clampIconPos(x, y) {
    const bounds = this.#getBounds();
    const maxX = Math.max(4, bounds.width - 88);
    const maxY = Math.max(4, bounds.height - 88);
    const roundedX = Math.round((Number.isFinite(x) ? x : 16) / 4) * 4;
    const roundedY = Math.round((Number.isFinite(y) ? y : 16) / 4) * 4;
    return {
      x: Math.round(clamp(roundedX, 4, maxX)),
      y: Math.round(clamp(roundedY, 4, maxY)),
    };
  }

  #getAutoGridPos(slotIndex, strategy = this.#iconArrangeMode) {
    const bounds = this.#getBounds();
    let rawX;
    let rawY;
    if (strategy === 'row') {
      const cols = Math.max(1, Math.floor((bounds.width - 24) / this.#iconCellW));
      const row = Math.floor(slotIndex / cols);
      const col = slotIndex % cols;
      rawX = 16 + col * this.#iconCellW;
      rawY = 16 + row * this.#iconCellH;
    } else {
      const rows = Math.max(1, Math.floor((bounds.height - 24) / this.#iconCellH));
      const col = Math.floor(slotIndex / rows);
      const row = slotIndex % rows;
      rawX = 16 + col * this.#iconCellW;
      rawY = 16 + row * this.#iconCellH;
    }
    return this.#clampIconPos(rawX, rawY);
  }

  #syncIconSelectionDom() {
    const buttons = [...this.#iconElements.entries()];
    const hasSelected =
      this.#selectedIconAppId !== null &&
      this.#iconElements.has(this.#selectedIconAppId);
    let assignedTabStop = false;

    for (const [id, btn] of buttons) {
      const selected = hasSelected && id === this.#selectedIconAppId;
      btn.classList.toggle('is-selected', selected);
      btn.setAttribute('aria-selected', String(selected));
      const isTabStop = selected || (!hasSelected && !assignedTabStop);
      if (isTabStop) assignedTabStop = true;
      btn.setAttribute('tabindex', isTabStop ? '0' : '-1');
    }
  }

  #selectDesktopIcon(appId, moveFocus = false) {
    this.#selectedIconAppId = appId ?? null;
    this.#syncIconSelectionDom();
    if (moveFocus && appId) {
      this.#iconElements.get(appId)?.focus();
    }
  }

  #attachIconInteractions(btn, app, pos) {
    let lastDragAt = 0;
    btn.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || this.#destroyed) return;
      this.#selectDesktopIcon(app.id, false);
      btn.focus();

      this.#activeIconDragCleanup?.();

      const startClientX = e.clientX;
      const startClientY = e.clientY;
      const currentPos = this.#iconPositions.get(app.id) ?? pos;
      const originX = currentPos.x;
      const originY = currentPos.y;
      const pointerType = e.pointerType || 'mouse';
      let latestX = startClientX;
      let latestY = startClientY;
      let moved = false;
      let dirty = false;
      let rafId = 0;
      let finished = false;
      let curX = originX;
      let curY = originY;

      btn.setPointerCapture?.(e.pointerId);

      const commitMove = () => {
        rafId = 0;
        if (!dirty || finished) return;
        dirty = false;
        const dx = latestX - startClientX;
        const dy = latestY - startClientY;
        if (!moved && Math.hypot(dx, dy) < 5) return;

        if (!moved) {
          moved = true;
          btn.classList.add('is-dragging');
        }
        const next = this.#clampIconPos(originX + dx, originY + dy);
        curX = next.x;
        curY = next.y;
        btn.style.setProperty('--xwm-icon-x', `${curX}px`);
        btn.style.setProperty('--xwm-icon-y', `${curY}px`);
      };

      const cleanup = (evType = '') => {
        if (finished) return;
        finished = true;
        if (this.#activeIconDragCleanup === cleanup) {
          this.#activeIconDragCleanup = null;
        }
        btn.removeEventListener('pointermove', onMove);
        btn.removeEventListener('pointerup', onUp);
        btn.removeEventListener('pointercancel', onCancel);
        btn.removeEventListener('lostpointercapture', onLost);

        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
        commitMove();
        btn.classList.remove('is-dragging');

        if (moved) {
          lastDragAt = Date.now();
          this.#iconPositions.set(app.id, { x: curX, y: curY });
          this.#saveIcons();
          this.#emit('icons:change', {
            action: 'move',
            appId: app.id,
            position: { x: curX, y: curY },
            icons: this.getDesktopIcons(),
          });
        } else if (evType === 'pointerup' && pointerType === 'touch') {
          this.open(app.id);
        }
      };

      const onMove = (ev) => {
        if (
          ev.buttons === 0 ||
          (btn.hasPointerCapture && !btn.hasPointerCapture(ev.pointerId))
        ) {
          cleanup();
          return;
        }
        latestX = ev.clientX;
        latestY = ev.clientY;
        dirty = true;
        if (!rafId) {
          rafId = requestAnimationFrame(commitMove);
        }
      };

      const onUp = (ev) => {
        if (btn.hasPointerCapture?.(ev.pointerId)) {
          btn.releasePointerCapture(ev.pointerId);
        }
        cleanup('pointerup');
      };

      const onCancel = (ev) => {
        if (btn.hasPointerCapture?.(ev.pointerId)) {
          btn.releasePointerCapture(ev.pointerId);
        }
        cleanup('pointercancel');
      };

      const onLost = () => cleanup('lostpointercapture');
      this.#activeIconDragCleanup = () => cleanup();

      btn.addEventListener('pointermove', onMove);
      btn.addEventListener('pointerup', onUp);
      btn.addEventListener('pointercancel', onCancel);
      btn.addEventListener('lostpointercapture', onLost);
    });

    btn.addEventListener('dblclick', () => {
      if (Date.now() - lastDragAt < 250) return;
      this.open(app.id);
    });
  }

  #renderDesktopIcons() {
    if (!this.#desktopIconsEl) return;
    this.#desktopIconsEl.hidden =
      !this.#desktopIconsEnabled || !this.#desktopIconsVisible;

    if (!this.#desktopIconsEnabled) {
      this.#iconElements.clear();
      this.#desktopIconsEl.replaceChildren();
      return;
    }

    const doc = this.#desktopIconsEl.ownerDocument || globalThis.document;
    const frag = doc.createDocumentFragment();
    const visibleApps = [...this.#apps.values()].filter((app) =>
      this.#isAppShownOnDesktop(app)
    );
    const occupied = [];
    const newElements = new Map();

    // First lock in any explicit or persisted icon positions
    for (const app of visibleApps) {
      let pos = this.#iconPositions.get(app.id) || null;
      if (
        !pos &&
        typeof app.desktopIcon === 'object' &&
        app.desktopIcon !== null &&
        Number.isFinite(app.desktopIcon.x) &&
        Number.isFinite(app.desktopIcon.y)
      ) {
        pos = this.#clampIconPos(app.desktopIcon.x, app.desktopIcon.y);
        this.#iconPositions.set(app.id, pos);
      } else if (pos) {
        pos = this.#clampIconPos(pos.x, pos.y);
        this.#iconPositions.set(app.id, pos);
      }
      if (pos) {
        occupied.push(pos);
      }
    }

    let autoSlot = 0;
    for (const app of visibleApps) {
      let pos = this.#iconPositions.get(app.id) || null;
      if (!pos) {
        let candidate;
        for (let guard = 0; guard < 256; guard++) {
          candidate = this.#getAutoGridPos(autoSlot++);
          const collides = occupied.some(
            (o) =>
              Math.abs(o.x - candidate.x) < 48 &&
              Math.abs(o.y - candidate.y) < 48
          );
          if (!collides) break;
        }
        pos = candidate || this.#getAutoGridPos(0);
        this.#iconPositions.set(app.id, pos);
        occupied.push(pos);
      }

      const labelText =
        typeof app.desktopIcon === 'object' &&
        typeof app.desktopIcon?.label === 'string' &&
        app.desktopIcon.label.trim()
          ? app.desktopIcon.label.trim()
          : app.title;

      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'xwm-desktop-icon';
      btn.setAttribute('role', 'option');
      btn.dataset.xwmDesktopIcon = app.id;
      btn.title = labelText;
      btn.style.setProperty('--xwm-icon-x', `${pos.x}px`);
      btn.style.setProperty('--xwm-icon-y', `${pos.y}px`);

      const img = doc.createElement('img');
      img.className = 'xwm-desktop-icon-img';
      img.setAttribute('alt', '');
      img.setAttribute('width', '32');
      img.setAttribute('height', '32');
      img.setAttribute('loading', 'lazy');
      img.setAttribute('draggable', 'false');
      img.setAttribute('src', app.icon || ICON_APP_DEFAULT);
      img.addEventListener('error', () => {
        if (img.getAttribute('src') !== ICON_APP_DEFAULT) {
          img.setAttribute('src', ICON_APP_DEFAULT);
        }
      });

      const labelEl = doc.createElement('span');
      labelEl.className = 'xwm-desktop-icon-label';
      labelEl.textContent = labelText;

      btn.append(img, labelEl);
      this.#attachIconInteractions(btn, app, pos);
      newElements.set(app.id, btn);
      frag.appendChild(btn);
    }

    this.#iconElements = newElements;
    this.#desktopIconsEl.replaceChildren(frag);
    this.#syncIconSelectionDom();
  }

  #getIconRect(btn) {
    const rect = btn.getBoundingClientRect?.();
    if (rect && (rect.width > 0 || rect.height > 0)) {
      return rect;
    }
    const pos = this.#iconPositions.get(btn.dataset.xwmDesktopIcon) ?? {
      x: 16,
      y: 16,
    };
    return {
      left: pos.x,
      top: pos.y,
      right: pos.x + 84,
      bottom: pos.y + 84,
      width: 84,
      height: 84,
    };
  }

  #handleDesktopIconsKeydown(e) {
    const rawTarget =
      typeof e.composedPath === 'function' ? e.composedPath()[0] : e.target;
    const current =
      rawTarget?.nodeType === 1 ? rawTarget : rawTarget?.parentElement;
    if (!current || !this.#desktopIconsEl?.contains(current)) return;
    const appId = current.dataset?.xwmDesktopIcon;
    if (!appId || !this.#iconElements.has(appId)) return;

    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      this.open(appId);
      return;
    }

    const visibleBtns = [...this.#iconElements.values()].filter((btn) =>
      typeof btn.checkVisibility === 'function'
        ? btn.checkVisibility()
        : !btn.hidden
    );
    if (visibleBtns.length === 0) return;

    if (e.key === 'Home') {
      e.preventDefault();
      this.#selectDesktopIcon(visibleBtns[0].dataset.xwmDesktopIcon, true);
      visibleBtns[0].scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      return;
    }
    if (e.key === 'End') {
      e.preventDefault();
      const last = visibleBtns[visibleBtns.length - 1];
      this.#selectDesktopIcon(last.dataset.xwmDesktopIcon, true);
      last.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      return;
    }

    if (
      e.altKey &&
      !e.ctrlKey &&
      !e.metaKey &&
      (e.key === 'ArrowLeft' ||
        e.key === 'ArrowRight' ||
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown')
    ) {
      e.preventDefault();
      const step = e.shiftKey ? this.#keyboardStep * 3 : this.#keyboardStep;
      const curPos = this.#iconPositions.get(appId) ?? { x: 16, y: 16 };
      let nx = curPos.x;
      let ny = curPos.y;
      let dir = '';
      if (e.key === 'ArrowLeft') {
        nx -= step;
        dir = 'left';
      } else if (e.key === 'ArrowRight') {
        nx += step;
        dir = 'right';
      } else if (e.key === 'ArrowUp') {
        ny -= step;
        dir = 'up';
      } else if (e.key === 'ArrowDown') {
        ny += step;
        dir = 'down';
      }
      this.setDesktopIconPosition(appId, { x: nx, y: ny });
      const title = this.#apps.get(appId)?.title || appId;
      this.#announce(`${title} icon moved ${dir}`);
      return;
    }

    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.defaultPrevented) {
      return;
    }

    if (
      e.key !== 'ArrowLeft' &&
      e.key !== 'ArrowRight' &&
      e.key !== 'ArrowUp' &&
      e.key !== 'ArrowDown'
    ) {
      return;
    }

    const curRect = this.#getIconRect(current);
    const curCx = (curRect.left + curRect.right) / 2;
    const curCy = (curRect.top + curRect.bottom) / 2;
    const tolerance = 2;

    let bestAligned = null;
    let bestAlignedScore = Infinity;
    let bestAlignedPerp = Infinity;
    let bestFallback = null;
    let bestFallbackScore = Infinity;

    for (const cand of visibleBtns) {
      if (cand === current) continue;
      const r = this.#getIconRect(cand);
      const rCx = (r.left + r.right) / 2;
      const rCy = (r.top + r.bottom) / 2;

      let gap;
      let overlapsPerp;
      let perpOffset;

      if (e.key === 'ArrowRight') {
        if (r.left < curRect.right - tolerance) continue;
        gap = Math.max(0, r.left - curRect.right);
        overlapsPerp = r.bottom > curRect.top && r.top < curRect.bottom;
        perpOffset = Math.abs(rCy - curCy);
      } else if (e.key === 'ArrowLeft') {
        if (r.right > curRect.left + tolerance) continue;
        gap = Math.max(0, curRect.left - r.right);
        overlapsPerp = r.bottom > curRect.top && r.top < curRect.bottom;
        perpOffset = Math.abs(rCy - curCy);
      } else if (e.key === 'ArrowDown') {
        if (r.top < curRect.bottom - tolerance) continue;
        gap = Math.max(0, r.top - curRect.bottom);
        overlapsPerp = r.right > curRect.left && r.left < curRect.right;
        perpOffset = Math.abs(rCx - curCx);
      } else {
        if (r.bottom > curRect.top + tolerance) continue;
        gap = Math.max(0, curRect.top - r.bottom);
        overlapsPerp = r.right > curRect.left && r.left < curRect.right;
        perpOffset = Math.abs(rCx - curCx);
      }

      if (overlapsPerp) {
        if (
          gap < bestAlignedScore ||
          (gap === bestAlignedScore && perpOffset < bestAlignedPerp)
        ) {
          bestAlignedScore = gap;
          bestAlignedPerp = perpOffset;
          bestAligned = cand;
        }
      } else {
        const score = gap + 2 * perpOffset;
        if (score < bestFallbackScore) {
          bestFallbackScore = score;
          bestFallback = cand;
        }
      }
    }

    const nextCandidate = bestAligned || bestFallback;
    if (!nextCandidate) return;

    e.preventDefault();
    this.#selectDesktopIcon(nextCandidate.dataset.xwmDesktopIcon, true);
    nextCandidate.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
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
        defaultRect: { x: 80, y: 40, w: 620, h: 560 },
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

    // 3. Desktop Background & Icons
    const bgSec = makeSection('Desktop Background & Icons');

    const colorRow = doc.createElement('div');
    colorRow.className = 'xwm-sys-bg-row';

    const colorInput = doc.createElement('input');
    colorInput.type = 'color';
    colorInput.className = 'xwm-sys-color-input';
    colorInput.dataset.xwmBgColorInput = '';
    colorInput.setAttribute('aria-label', 'Custom desktop background color');
    colorInput.value = '#0b0d12';

    const colorHexLabel = doc.createElement('span');
    colorHexLabel.className = 'xwm-sys-status';
    colorHexLabel.dataset.xwmBgColorLabel = '';

    const applyColorBtn = doc.createElement('button');
    applyColorBtn.type = 'button';
    applyColorBtn.className = 'xwm-sys-btn';
    applyColorBtn.dataset.xwmBgColorApply = '';
    applyColorBtn.textContent = 'APPLY COLOR';

    const clearColorBtn = doc.createElement('button');
    clearColorBtn.type = 'button';
    clearColorBtn.className = 'xwm-sys-btn';
    clearColorBtn.dataset.xwmBgColorClear = '';
    clearColorBtn.textContent = 'CLEAR COLOR';

    colorInput.addEventListener('input', () => {
      colorHexLabel.textContent = colorInput.value;
      this.setDesktopBackground({ color: colorInput.value });
    });
    colorInput.addEventListener('change', () => {
      colorHexLabel.textContent = colorInput.value;
      this.setDesktopBackground({ color: colorInput.value });
    });
    applyColorBtn.addEventListener('click', () => {
      this.setDesktopBackground({ color: colorInput.value });
    });
    clearColorBtn.addEventListener('click', () => {
      this.setDesktopBackground({ color: null });
    });

    colorRow.append(colorInput, colorHexLabel, applyColorBtn, clearColorBtn);

    const imgRow = doc.createElement('div');
    imgRow.className = 'xwm-sys-bg-row';

    const fileInput = doc.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = 'image/*';
    fileInput.className = 'xwm-sys-file-input';
    fileInput.dataset.xwmBgFileInput = '';
    fileInput.setAttribute('aria-label', 'Upload custom desktop background image');

    const fitSelect = doc.createElement('select');
    fitSelect.className = 'xwm-sys-select';
    fitSelect.dataset.xwmBgFit = '';
    fitSelect.setAttribute('aria-label', 'Background image fit');
    const fitLabels = {
      cover: 'Fill (Cover)',
      contain: 'Fit (Contain)',
      tile: 'Tile',
      center: 'Center',
      stretch: 'Stretch',
    };
    for (const fit of VALID_BG_FITS) {
      const opt = doc.createElement('option');
      opt.value = fit;
      opt.textContent = fitLabels[fit];
      fitSelect.appendChild(opt);
    }

    const clearImgBtn = doc.createElement('button');
    clearImgBtn.type = 'button';
    clearImgBtn.className = 'xwm-sys-btn';
    clearImgBtn.dataset.xwmBgImageClear = '';
    clearImgBtn.textContent = 'CLEAR IMAGE';

    const resetBgBtn = doc.createElement('button');
    resetBgBtn.type = 'button';
    resetBgBtn.className = 'xwm-sys-btn xwm-sys-btn-danger';
    resetBgBtn.dataset.xwmBgReset = '';
    resetBgBtn.textContent = 'RESET WALLPAPER';

    const bgPreview = doc.createElement('div');
    bgPreview.className = 'xwm-sys-bg-preview';
    bgPreview.dataset.xwmBgPreview = '';

    const bgStatus = doc.createElement('div');
    bgStatus.className = 'xwm-sys-status';
    bgStatus.dataset.xwmBgStatus = '';

    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      bgStatus.textContent = 'Processing wallpaper image...';
      try {
        const dataUrl = await optimizeWallpaperFile(file);
        const saveRes = this.setDesktopBackground({ image: dataUrl });
        if (saveRes && saveRes.ok === false) {
          bgStatus.textContent = `Applied for session (${saveRes.error})`;
        }
      } catch (err) {
        bgStatus.textContent = `Error: ${err.message}`;
      } finally {
        fileInput.value = '';
      }
    });

    fitSelect.addEventListener('change', () => {
      this.setDesktopBackground({ fit: fitSelect.value });
    });
    clearImgBtn.addEventListener('click', () => {
      this.setDesktopBackground({ image: null });
    });
    resetBgBtn.addEventListener('click', () => {
      this.resetDesktopBackground();
    });

    imgRow.append(fileInput, fitSelect, clearImgBtn, resetBgBtn);

    const iconsRow = doc.createElement('div');
    iconsRow.className = 'xwm-sys-bg-row';

    const iconsToggleLabel = doc.createElement('label');
    iconsToggleLabel.className = 'xwm-sys-checkbox';
    const iconsToggle = doc.createElement('input');
    iconsToggle.type = 'checkbox';
    iconsToggle.dataset.xwmIconsToggle = '';
    const iconsToggleText = doc.createElement('span');
    iconsToggleText.textContent = 'Show Desktop Icons';
    iconsToggleLabel.append(iconsToggle, iconsToggleText);

    const arrangeIconsBtn = doc.createElement('button');
    arrangeIconsBtn.type = 'button';
    arrangeIconsBtn.className = 'xwm-sys-btn';
    arrangeIconsBtn.dataset.xwmIconsArrange = '';
    arrangeIconsBtn.textContent = 'ARRANGE ICONS';

    iconsToggle.addEventListener('change', () => {
      this.setDesktopIconsVisible(iconsToggle.checked);
    });
    arrangeIconsBtn.addEventListener('click', () => {
      this.arrangeDesktopIcons();
    });

    iconsRow.append(iconsToggleLabel, arrangeIconsBtn);

    bgSec.append(colorRow, imgRow, bgPreview, bgStatus, iconsRow);

    // 4. Taskbar Position & Workspace Actions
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
      { label: 'Master-Stack', run: () => this.tileWindows('master-stack') },
      { label: 'BSP Tile', run: () => this.tileWindows('bsp') },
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

    const tileModeButtons = new Map();
    for (const [mId, mLabel] of [
      ['floating', 'Auto-Tile: Off'],
      ['grid', 'Auto-Tile: Grid'],
      ['master-stack', 'Auto-Tile: Master'],
      ['bsp', 'Auto-Tile: BSP'],
    ]) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'xwm-sys-btn';
      btn.dataset.xwmTileMode = mId;
      btn.textContent = mLabel;
      btn.addEventListener('click', () => this.setTilingMode(mId));
      panelRow.appendChild(btn);
      tileModeButtons.set(mId, btn);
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

    wrap.append(designSec, themeSec, bgSec, panelSec, proxySec);
    body.appendChild(wrap);

    const syncUi = () => {
      const curDesign = this.getDesign();
      const curTheme = this.getTheme();
      const curPanel = this.getPanelPosition();
      const curBg = this.getDesktopBackground();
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
      for (const [mId, btn] of tileModeButtons) {
        const active = mId === this.#tilingMode;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', String(active));
      }

      if (curBg.color && /^#[0-9a-f]{6}$/i.test(curBg.color)) {
        colorInput.value = curBg.color;
      }
      colorHexLabel.textContent = curBg.color ? curBg.color : 'Design default';
      clearColorBtn.disabled = !curBg.color;
      clearImgBtn.disabled = !curBg.image;
      resetBgBtn.disabled = !curBg.color && !curBg.image;
      fitSelect.value = curBg.fit;

      if (curBg.color) {
        bgPreview.style.setProperty('background-color', curBg.color);
      } else {
        bgPreview.style.removeProperty('background-color');
      }
      if (curBg.image) {
        bgPreview.style.setProperty('background-image', `url("${curBg.image}")`);
        bgPreview.style.setProperty(
          'background-size',
          curBg.fit === 'tile'
            ? 'auto'
            : curBg.fit === 'stretch'
              ? '100% 100%'
              : curBg.fit === 'contain'
                ? 'contain'
                : 'cover'
        );
      } else {
        bgPreview.style.removeProperty('background-image');
      }

      const parts = [];
      if (curBg.color) parts.push(`Color ${curBg.color}`);
      if (curBg.image) {
        const kb = Math.max(1, Math.round(curBg.image.length / 1024));
        parts.push(`Custom image (~${kb} KB, ${curBg.fit})`);
      }
      bgStatus.textContent =
        parts.length > 0
          ? `Active: ${parts.join(' + ')}`
          : 'Active: Built-in Design wallpaper';

      iconsToggle.checked = this.getDesktopIconsVisible();
      iconsToggle.disabled = !this.#desktopIconsEnabled;
      arrangeIconsBtn.disabled = !this.#desktopIconsEnabled;
    };

    const offs = [
      this.on('design:change', syncUi),
      this.on('theme:change', syncUi),
      this.on('panel:change', syncUi),
      this.on('background:change', syncUi),
      this.on('icons:change', syncUi),
      this.on('layout:mode', syncUi),
    ];
    ctx.onDestroy(() => {
      for (const off of offs) off();
    });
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
        id: 'tile-master-stack',
        label: 'Tile Master-Stack',
        onSelect: () => this.tileWindows('master-stack'),
      },
      {
        id: 'tile-bsp',
        label: 'Tile BSP',
        onSelect: () => this.tileWindows('bsp'),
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
      {
        id: 'autotile-cycle',
        label: `Auto-Tile: ${this.#tilingMode}`,
        onSelect: () => {
          const seq = ['floating', 'grid', 'master-stack', 'bsp'];
          this.setTilingMode(seq[(seq.indexOf(this.#tilingMode) + 1) % seq.length]);
        },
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
        id: 'tile-master-stack',
        label: 'Tile Master-Stack',
        onSelect: () => this.tileWindows('master-stack'),
      },
      {
        id: 'tile-bsp',
        label: 'Tile BSP',
        onSelect: () => this.tileWindows('bsp'),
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
      {
        id: 'autotile-cycle',
        label: `Auto-Tile: ${this.#tilingMode}`,
        onSelect: () => {
          const seq = ['floating', 'grid', 'master-stack', 'bsp'];
          this.setTilingMode(seq[(seq.indexOf(this.#tilingMode) + 1) % seq.length]);
        },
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
        label: 'Desktop Background & Settings...',
        onSelect: () => this.open(SYSTEM_APP_IDS.SETTINGS),
      });
    }

    if (this.#desktopIconsEnabled) {
      items.push(
        { type: 'separator' },
        {
          id: 'arrange-icons',
          label: 'Arrange Desktop Icons (Grid)',
          onSelect: () => this.arrangeDesktopIcons(),
        },
        {
          id: 'toggle-desktop-icons',
          label: this.#desktopIconsVisible
            ? 'Hide Desktop Icons'
            : 'Show Desktop Icons',
          onSelect: () =>
            this.setDesktopIconsVisible(!this.#desktopIconsVisible),
        }
      );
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

  #buildIconMenuItems(appId) {
    const app = this.#apps.get(appId);
    if (!app) return [];
    const shown = this.#isAppShownOnDesktop(app);
    const items = [
      {
        id: 'icon-open',
        label: `Open ${app.title}`,
        onSelect: () => this.open(appId),
      },
      { type: 'separator' },
      {
        id: 'icon-pin-toggle',
        label: shown ? 'Remove from Desktop' : 'Pin to Desktop',
        onSelect: () => this.setDesktopIconPinned(appId, !shown),
      },
    ];

    if (shown) {
      items.push({
        id: 'icon-reset-pos',
        label: 'Reset Icon Position',
        onSelect: () => {
          this.#iconPositions.delete(appId);
          this.#renderDesktopIcons();
          this.#saveIcons();
          this.#emit('icons:change', {
            action: 'reset-pos',
            appId,
            icons: this.getDesktopIcons(),
          });
        },
      });
    }

    if (this.#desktopIconsEnabled) {
      items.push(
        { type: 'separator' },
        {
          id: 'arrange-icons',
          label: 'Arrange Desktop Icons (Grid)',
          onSelect: () => this.arrangeDesktopIcons(),
        }
      );
    }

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

    if (win.app.popOutable && (this.isPoppedOut(winId) || this.canPopOut())) {
      items.push({
        id: this.isPoppedOut(winId) ? 'redock' : 'popout',
        label: this.isPoppedOut(winId) ? 'Redock Window' : 'Pop Out Window',
        onSelect: () => {
          if (this.isPoppedOut(winId)) {
            this.redock(winId);
          } else {
            void this.popOut(winId).catch(() => {});
          }
        },
      });
    }

    items.push(
      {
        id: 'shade',
        label: win.state.shaded ? 'Unshade Window' : 'Shade Window',
        onSelect: () => this.toggleShade(winId),
      },
      {
        id: 'always-on-top',
        label: 'Always on Top',
        role: 'menuitemradio',
        checked: win.state.alwaysOnTop,
        onSelect: () => this.setAlwaysOnTop(winId, !win.state.alwaysOnTop),
      },
      {
        id: 'floating-toggle',
        label: 'Floating (Exempt Auto-Tile)',
        role: 'menuitemradio',
        checked: win.state.floating,
        onSelect: () => this.setWindowFloating(winId, !win.state.floating),
      }
    );

    if (this.#workspaceCount > 1) {
      items.push({
        id: 'sticky-toggle',
        label: 'Sticky (All Workspaces)',
        role: 'menuitemradio',
        checked: win.state.sticky,
        onSelect: () => this.setWindowSticky(winId, !win.state.sticky),
      });
      for (let i = 0; i < this.#workspaceCount; i++) {
        if (i === win.state.workspace) continue;
        const label = this.#workspaceLabels[i] || String(i + 1);
        items.push({
          id: `move-ws-${i}`,
          label: `Move to Workspace ${label}`,
          onSelect: () => this.moveWindowToWorkspace(winId, i),
        });
      }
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

    for (const [id, pos] of [...this.#iconPositions.entries()]) {
      const clampedIcon = this.#clampIconPos(pos.x, pos.y);
      this.#iconPositions.set(id, clampedIcon);
      const btn = this.#iconElements.get(id);
      if (btn) {
        btn.style.setProperty('--xwm-icon-x', `${clampedIcon.x}px`);
        btn.style.setProperty('--xwm-icon-y', `${clampedIcon.y}px`);
      }
    }

    if (this.#tilingMode !== 'floating') {
      this.#autoRetile();
    }
  }

  #getTileableWindows({ respectFloating = false } = {}) {
    return [...this.#windows.values()].filter((w) => {
      if (w.state.mode === 'minimized' || w.pip) return false;
      if (w.state.transientFor) return false;
      if (!w.state.sticky && w.state.workspace !== this.#activeWorkspace) {
        return false;
      }
      if (respectFloating && w.state.floating) return false;
      return true;
    });
  }

  #orderTileWindows(visible, strategy) {
    if (strategy !== 'master-stack' || visible.length <= 1) {
      return visible;
    }
    const focused = this.#focusedId
      ? visible.find((w) => w.state.id === this.#focusedId)
      : null;
    if (!focused || focused === visible[0]) {
      return visible;
    }
    return [focused, ...visible.filter((w) => w !== focused)];
  }

  #computeTilingRects(count, strategy, bounds, { gap = 0, masterRatio = 0.55 } = {}) {
    const bw = Math.max(this.#minWidth, Math.floor(bounds.width));
    const bh = Math.max(this.#minHeight, Math.floor(bounds.height));
    const g = Math.max(0, Math.round(gap));

    if (count <= 0) return [];

    if (strategy === 'master-stack') {
      const usableW = Math.max(120, bw - 2 * g);
      const usableH = Math.max(80, bh - 2 * g);
      if (count === 1) {
        return [{ x: g, y: g, w: usableW, h: usableH }];
      }
      const innerW = Math.max(120, usableW - g);
      const masterW = Math.floor(innerW * clamp(masterRatio, 0.25, 0.8));
      const stackW = innerW - masterW;
      const stackX = g + masterW + g;
      const m = count - 1;
      const totalStackH = Math.max(80, usableH - (m - 1) * g);
      const cellH = Math.floor(totalStackH / m);
      const rects = [{ x: g, y: g, w: masterW, h: usableH }];
      let curY = g;
      for (let i = 0; i < m; i++) {
        const isLast = i === m - 1;
        const h = isLast ? g + usableH - curY : cellH;
        rects.push({ x: stackX, y: curY, w: stackW, h });
        curY += h + g;
      }
      return rects;
    }

    if (strategy === 'bsp') {
      const rects = [];
      let rem = {
        x: g,
        y: g,
        w: Math.max(120, bw - 2 * g),
        h: Math.max(80, bh - 2 * g),
      };
      for (let i = 0; i < count - 1; i++) {
        if (rem.w >= rem.h) {
          const leftW = Math.floor((rem.w - g) / 2);
          const rightW = rem.w - g - leftW;
          rects.push({ x: rem.x, y: rem.y, w: leftW, h: rem.h });
          rem = { x: rem.x + leftW + g, y: rem.y, w: rightW, h: rem.h };
        } else {
          const topH = Math.floor((rem.h - g) / 2);
          const bottomH = rem.h - g - topH;
          rects.push({ x: rem.x, y: rem.y, w: rem.w, h: topH });
          rem = { x: rem.x, y: rem.y + topH + g, w: rem.w, h: bottomH };
        }
      }
      rects.push(rem);
      return rects;
    }

    let cols;
    let rows;
    if (strategy === 'horizontal') {
      cols = count;
      rows = 1;
    } else if (strategy === 'vertical') {
      cols = 1;
      rows = count;
    } else {
      cols = Math.ceil(Math.sqrt(count));
      rows = Math.ceil(count / cols);
    }

    const usableW = Math.max(120, bw - (cols + 1) * g);
    const usableH = Math.max(80, bh - (rows + 1) * g);
    const cellW = Math.floor(usableW / cols);
    const cellH = Math.floor(usableH / rows);
    const rects = [];
    for (let idx = 0; idx < count; idx++) {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const x = g + col * (cellW + g);
      const y = g + row * (cellH + g);
      const isLastCol = col === cols - 1 || idx === count - 1;
      const isLastRow = row === rows - 1;
      const w = isLastCol ? bw - g - x : cellW;
      const h = isLastRow ? bh - g - y : cellH;
      rects.push({ x, y, w, h });
    }
    return rects;
  }

  #autoRetile() {
    if (this.#destroyed || this.#tilingMode === 'floating' || this.#suppressAutoTile) {
      return;
    }
    this.tileWindows(this.#tilingMode, {
      gap: this.#tilingGap,
      masterRatio: this.#masterRatio,
      respectFloating: true,
    });
  }

  #registerDefaultShortcuts() {
    if (!this.#shortcutsEnabled) return;
    const cfg = this.#shortcutsConfig || {};

    this.registerShortcut(
      'Alt+Tab',
      (ev, ctx) => this.#handleAltTab(ev, ctx, 1),
      { description: 'Cycle open windows forward (MRU)', allowInInputs: true }
    );
    this.registerShortcut(
      'Alt+Shift+Tab',
      (ev, ctx) => this.#handleAltTab(ev, ctx, -1),
      { description: 'Cycle open windows backward (MRU)', allowInInputs: true }
    );
    this.registerShortcut(
      'Alt+ArrowLeft',
      (_ev, { focusedWinId }) => {
        if (focusedWinId) this.snapWindow(focusedWinId, 'left');
      },
      { description: 'Dock focused window left' }
    );
    this.registerShortcut(
      'Alt+ArrowRight',
      (_ev, { focusedWinId }) => {
        if (focusedWinId) this.snapWindow(focusedWinId, 'right');
      },
      { description: 'Dock focused window right' }
    );
    this.registerShortcut(
      'Alt+ArrowUp',
      (_ev, { focusedWinId }) => {
        if (focusedWinId) this.setMode(focusedWinId, 'maximized');
      },
      { description: 'Maximize focused window' }
    );
    this.registerShortcut(
      'Alt+ArrowDown',
      (_ev, { focusedWinId }) => {
        if (!focusedWinId) return;
        const win = this.#windows.get(focusedWinId);
        if (win?.state.mode === 'maximized') {
          this.setMode(focusedWinId, 'normal');
        } else {
          this.snapWindow(focusedWinId, 'bottom');
        }
      },
      { description: 'Restore or dock focused window bottom' }
    );

    for (let n = 1; n <= 9; n++) {
      const wsIndex = n - 1;
      this.registerShortcut(
        `Alt+${n}`,
        () => {
          if (this.#workspaceCount > 1 && wsIndex < this.#workspaceCount) {
            this.switchWorkspace(wsIndex);
          }
        },
        { description: `Switch to workspace ${n}` }
      );
      this.registerShortcut(
        `Alt+Shift+${n}`,
        (_ev, { focusedWinId }) => {
          if (
            this.#workspaceCount > 1 &&
            wsIndex < this.#workspaceCount &&
            focusedWinId
          ) {
            this.moveWindowToWorkspace(focusedWinId, wsIndex);
          }
        },
        { description: `Move focused window to workspace ${n}` }
      );
    }

    if (cfg.closeShortcut === true) {
      this.registerShortcut(
        'Alt+W',
        (_ev, { focusedWinId }) => {
          if (focusedWinId) this.close(focusedWinId);
        },
        { description: 'Close focused window' }
      );
    }
  }

  #getRegisteredShortcutCombos() {
    return [...this.#shortcuts.keys()];
  }

  #getShortcutPolicyMap() {
    const map = {};
    for (const [combo, list] of this.#shortcuts.entries()) {
      map[combo] = { allowInInputs: list.some((e) => e.allowInInputs) };
    }
    return map;
  }

  #broadcastShortcutsSync() {
    const shortcuts = this.#getRegisteredShortcutCombos();
    const shortcutPolicies = this.#getShortcutPolicyMap();
    for (const win of this.#windows.values()) {
      if (!win.ipc) continue;
      this.sendWindowMessage(win.state.id, 'xwm:shortcuts-sync', {
        shortcuts,
        shortcutPolicies,
      });
    }
  }

  #dispatchShortcut(normalizedCombo, rawEvent, meta = {}) {
    if (!this.#shortcutsEnabled || this.#destroyed || !normalizedCombo) {
      return false;
    }
    const list = this.#shortcuts.get(normalizedCombo);
    if (!list || list.length === 0) return false;

    const inInput = Boolean(meta.inInput);
    const eligible = list.filter(
      (entry) => !inInput || entry.allowInInputs || normalizedCombo === 'Escape'
    );
    if (eligible.length === 0) return false;

    const focusedWinId = this.#focusedId || meta.winId || null;
    const context = {
      wm: this,
      focusedWinId,
      focusedHandle: focusedWinId ? this.getWindow(focusedWinId) : null,
      combo: normalizedCombo,
      fromIframe: Boolean(meta.fromIframe),
    };

    for (const entry of eligible) {
      const handled = entry.handler(rawEvent || null, context);
      if (handled !== false) {
        return true;
      }
    }
    return false;
  }

  #getSwitcherCandidates() {
    const seen = new Set();
    const visible = [];
    for (const id of this.#mruOrder) {
      const win = this.#windows.get(id);
      if (!win) continue;
      if (!win.state.sticky && win.state.workspace !== this.#activeWorkspace) {
        continue;
      }
      seen.add(id);
      visible.push(win);
    }
    for (const win of this.#windows.values()) {
      if (seen.has(win.state.id)) continue;
      if (!win.state.sticky && win.state.workspace !== this.#activeWorkspace) {
        continue;
      }
      visible.push(win);
    }
    return visible;
  }

  #handleAltTab(rawEvent, ctx, dir) {
    const candidates = this.#getSwitcherCandidates();
    if (candidates.length === 0) return true;

    if (!rawEvent || ctx.fromIframe) {
      const nextIdx =
        candidates.length === 1
          ? 0
          : dir > 0
            ? 1
            : candidates.length - 1;
      const target = candidates[nextIdx];
      if (target) {
        if (target.state.mode === 'minimized') {
          this.setMode(target.state.id, target.state.prevMode || 'normal');
        }
        this.focus(target.state.id);
      }
      return true;
    }

    if (!this.#switcherState) {
      const initialIdx =
        candidates.length === 1
          ? 0
          : dir > 0
            ? 1
            : candidates.length - 1;
      this.#switcherState = {
        candidates,
        index: initialIdx,
      };
    } else {
      const total = this.#switcherState.candidates.length;
      if (total > 0) {
        this.#switcherState.index =
          (this.#switcherState.index + dir + total) % total;
      }
    }

    this.#renderSwitcherHud();
    return true;
  }

  #renderSwitcherHud() {
    if (!this.#switcherState) return;
    const doc = this.#root.ownerDocument || globalThis.document;
    if (!this.#switcherEl) {
      const el = doc.createElement('div');
      el.className = 'xwm-switcher';
      el.dataset.xwmSwitcher = '';
      el.setAttribute('role', 'listbox');
      el.setAttribute('aria-label', 'Switch window');
      this.#root.appendChild(el);
      this.#switcherEl = el;
    }

    const { candidates, index } = this.#switcherState;
    const nodes = candidates.map((win, i) => {
      const item = doc.createElement('div');
      item.className =
        i === index ? 'xwm-switcher-item is-selected' : 'xwm-switcher-item';
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', String(i === index));
      item.dataset.xwmSwitcherWin = win.state.id;
      const suffix = win.state.mode === 'minimized' ? ' [MIN]' : '';
      item.textContent = `${win.state.title}${suffix}`;
      return item;
    });

    this.#switcherEl.replaceChildren(...nodes);
  }

  #closeSwitcher(commit) {
    if (!this.#switcherState) return;
    const { candidates, index } = this.#switcherState;
    const selected = commit ? candidates[index] : null;
    this.#switcherState = null;
    if (this.#switcherEl) {
      this.#switcherEl.remove();
      this.#switcherEl = null;
    }
    if (selected && this.#windows.has(selected.state.id)) {
      if (selected.state.mode === 'minimized') {
        this.setMode(selected.state.id, selected.state.prevMode || 'normal');
      }
      this.focus(selected.state.id);
    }
  }

  #handleIpcMessage(win, data) {
    if (!win || !data || typeof data !== 'object') return;
    const type = typeof data.type === 'string' ? data.type : '';
    if (!type) return;

    const winId = win.state.id;

    if (type === 'xwm:frame-nav') {
      win.ipc?.onNavigate?.(data);
      if (
        win.ipc?.syncTitle &&
        typeof data.title === 'string' &&
        data.title.trim()
      ) {
        this.setTitle(winId, data.title.trim());
      }
      return;
    }

    if (type === 'xwm:title') {
      if (typeof data.title === 'string' && data.title.trim()) {
        this.setTitle(winId, data.title.trim());
      }
      return;
    }

    if (type === 'xwm:focus') {
      if (win.state.mode !== 'minimized') {
        this.focus(winId);
      }
      return;
    }

    if (type === 'xwm:key') {
      const combo =
        typeof data.combo === 'string'
          ? normalizeShortcutCombo(data.combo)
          : eventToShortcutCombo(data);
      if (combo) {
        this.#dispatchShortcut(combo, null, {
          fromIframe: true,
          winId,
          inInput: Boolean(data.inInput),
        });
      }
      return;
    }

    if (type === 'xwm:atom') {
      if (!win.ipc?.allowIframeAtoms) return;
      if (typeof data.key === 'string' && data.key) {
        this.setAtom(winId, data.key, data.value, {
          persist: Boolean(data.persist),
        });
      }
      return;
    }

    win.ipc?.onMessage?.(type, data);
    if (
      type === 'xwm:frame-error' ||
      type === 'xwm:telemetry-error' ||
      type === 'xwm:ipc-custom' ||
      data.channel === 'xwm:ipc'
    ) {
      this.#emit('window:ipc', {
        winId,
        appId: win.state.appId,
        type,
        payload: 'payload' in data ? data.payload : data,
      });
    }
  }

  #initGlobalEvents() {
    const doc = this.#root.ownerDocument || globalThis.document;
    const onGlobal = (target, type, fn) => {
      target.addEventListener(type, fn);
      this.#customTeardowns.push(() => target.removeEventListener(type, fn));
    };

    if (this.#startBtn && this.#startMenu) {
      onGlobal(this.#startBtn, 'click', () => {
        this.#setStartMenuOpen(this.#startMenu.hidden, false);
      });

      onGlobal(this.#startMenu, 'keydown', (e) => {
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
      });
    }

    if (this.#trayMenuBtn && this.#trayMenu) {
      onGlobal(this.#trayMenuBtn, 'click', () => {
        this.#setTrayMenuOpen(this.#trayMenu.hidden, false);
      });

      onGlobal(this.#trayMenu, 'keydown', (e) => {
        this.#handleMenuKeydown(e, this.#trayMenu, () => {
          this.#setTrayMenuOpen(false);
          this.#trayMenuBtn?.focus();
        });
      });
    }

    if (typeof globalThis.ResizeObserver === 'function') {
      this.#resizeObserver = new globalThis.ResizeObserver(() => {
        this.closeContextMenu(false);
        this.#handleWorkspaceResize();
      });
      this.#resizeObserver.observe(this.#workspace);
    } else if (typeof globalThis.addEventListener === 'function') {
      onGlobal(globalThis, 'resize', () => {
        this.closeContextMenu(false);
        this.#handleWorkspaceResize();
      });
    }

    if (typeof globalThis.addEventListener === 'function') {
      onGlobal(globalThis, 'pagehide', () => {
        if (this.#pendingSave) {
          if (this.#saveTimer !== null) {
            clearTimeout(this.#saveTimer);
            this.#saveTimer = null;
          }
          this.#flushSave();
        }
      });

      onGlobal(globalThis, 'blur', () => {
        this.#closeSwitcher(false);
        this.closeContextMenu(false);
        this.#setTrayMenuOpen(false);
      });

      onGlobal(globalThis, 'message', (ev) => {
        if (this.#destroyed || !ev?.data || typeof ev.data !== 'object') {
          return;
        }
        for (const win of this.#windows.values()) {
          const iframeWin = win.ipc?.iframeEl?.contentWindow;
          if (iframeWin && ev.source === iframeWin) {
            this.#handleIpcMessage(win, ev.data);
            break;
          }
        }
      });
    }

    if (doc) {
      onGlobal(doc, 'keydown', (e) => {
        if (this.#destroyed || !this.#shortcutsEnabled) return;
        const combo = eventToShortcutCombo(e);
        if (!combo) return;
        if (this.#switcherState && combo === 'Escape') {
          e.preventDefault();
          this.#closeSwitcher(false);
          return;
        }
        const target =
          e.target?.nodeType === 1 ? e.target : e.target?.parentElement;
        const inInput = isEditableTarget(target);
        if (
          this.#dispatchShortcut(combo, e, {
            fromIframe: false,
            winId: this.#focusedId,
            inInput,
          })
        ) {
          e.preventDefault();
        }
      });

      onGlobal(doc, 'keyup', (e) => {
        if (!this.#switcherState) return;
        if (e.key === 'Alt' || !e.altKey) {
          e.preventDefault();
          this.#closeSwitcher(true);
        }
      });
    }

    onGlobal(this.#root, 'contextmenu', (e) => {
        if (!this.#contextMenuEnabled || this.#destroyed) return;
        if (e.ctrlKey) {
          this.closeContextMenu(false);
          return;
        }
        const rawTarget = e.target;
        const target =
          rawTarget?.nodeType === 1 ? rawTarget : rawTarget?.parentElement;
        if (!target) return;
        if (target.closest?.('.xwm-body, .xwm-drawer')) {
          this.closeContextMenu(false);
          return;
        }

        const iconBtn = target.closest?.('[data-xwm-desktop-icon]');
        if (iconBtn?.dataset?.xwmDesktopIcon && this.#apps.has(iconBtn.dataset.xwmDesktopIcon)) {
          e.preventDefault();
          const appId = iconBtn.dataset.xwmDesktopIcon;
          this.#selectDesktopIcon(appId, false);
          this.openContextMenu({
            x: e.clientX ?? 0,
            y: e.clientY ?? 0,
            kind: 'icon',
            appId,
          });
          return;
        }

        const startApp = target.closest?.('[data-xwm-start-app]');
        if (startApp?.dataset?.xwmStartApp && this.#apps.has(startApp.dataset.xwmStartApp)) {
          e.preventDefault();
          this.openContextMenu({
            x: e.clientX ?? 0,
            y: e.clientY ?? 0,
            kind: 'icon',
            appId: startApp.dataset.xwmStartApp,
          });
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
      });

    if (doc) {
      onGlobal(doc, 'pointerdown', (e) => {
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
      });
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
