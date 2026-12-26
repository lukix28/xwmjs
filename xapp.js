/**
 * xappjs — Zero-dependency WebAssembly App Engine & Lifecycle Host for xwmjs.
 *
 * Features:
 * - Standalone WASM module instantiation with per-instance resource isolation
 * - Optional WebAssembly.Module caching for instant reopen after full instance teardown
 * - Contiguous RGBA framebuffer blitting (putImageData) + dynamic ResizeObserver support
 * - Standard xapp_abi_v1 math/time/random/WebAudio imports + minimal WASI stubs
 * - Titlebar slots (Pause/Resume, Fullscreen, Drawer/Inspector) & V2 collapsible control drawer
 * - Separate manual vs automatic pause tracking (minimize, workspace hide, tab visibility)
 * - Native Fullscreen API with graceful maximize fallback and clean Esc exit sync
 * - Guaranteed close teardown (RAF, AudioContext, ResizeObserver, canvas backing store, WASM refs)
 * - Automatic binary (xapp_get_state_ptr/size/load_state) + JSON state persistence & restore
 * - Strict zero-innerHTML DOM construction and EventTarget lifecycle events
 */

export const XAPP_VERSION = '1.0.0';
export const XAPP_STORAGE_VERSION = 1;

const WAVE_TYPES = Object.freeze(['sine', 'square', 'sawtooth', 'triangle']);

const SVG_NS = 'http://www.w3.org/2000/svg';

function createIconEl(doc, name) {
  if (typeof doc.createElementNS !== 'function') {
    const span = doc.createElement('span');
    span.setAttribute('aria-hidden', 'true');
    const glyphMap = {
      pause: '||',
      play: '>',
      fullscreen: '[]',
      'exit-fullscreen': '><',
      drawer: '≡',
    };
    span.textContent = glyphMap[name] || '*';
    return span;
  }
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', '13');
  svg.setAttribute('height', '13');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.6');
  svg.setAttribute('stroke-linecap', 'square');
  svg.setAttribute('stroke-linejoin', 'miter');
  svg.setAttribute('aria-hidden', 'true');

  if (name === 'pause') {
    const p1 = doc.createElementNS(SVG_NS, 'rect');
    p1.setAttribute('x', '3.5');
    p1.setAttribute('y', '3');
    p1.setAttribute('width', '3');
    p1.setAttribute('height', '10');
    p1.setAttribute('fill', 'currentColor');
    p1.setAttribute('stroke', 'none');
    const p2 = doc.createElementNS(SVG_NS, 'rect');
    p2.setAttribute('x', '9.5');
    p2.setAttribute('y', '3');
    p2.setAttribute('width', '3');
    p2.setAttribute('height', '10');
    p2.setAttribute('fill', 'currentColor');
    p2.setAttribute('stroke', 'none');
    svg.append(p1, p2);
  } else if (name === 'play') {
    const tri = doc.createElementNS(SVG_NS, 'polygon');
    tri.setAttribute('points', '4,2.5 13,8 4,13.5');
    tri.setAttribute('fill', 'currentColor');
    tri.setAttribute('stroke', 'none');
    svg.appendChild(tri);
  } else if (name === 'fullscreen') {
    const path = doc.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', 'M2.5 6V2.5H6M10 2.5H13.5V6M13.5 10V13.5H10M6 13.5H2.5V10');
    svg.appendChild(path);
  } else if (name === 'exit-fullscreen') {
    const path = doc.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', 'M6 2.5V6H2.5M10 2.5V6H13.5M13.5 10H10V13.5M2.5 10H6V13.5');
    svg.appendChild(path);
  } else if (name === 'drawer') {
    const path = doc.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', 'M2.5 4H13.5M2.5 8H13.5M2.5 12H13.5');
    svg.appendChild(path);
  }
  return svg;
}

/**
 * Encode a Uint8Array to Base64 without blowing the call stack on large buffers.
 * @param {Uint8Array} bytes
 * @returns {string}
 */
export function encodeBytesBase64(bytes) {
  if (!(bytes instanceof Uint8Array)) {
    bytes = new Uint8Array(bytes || 0);
  }
  if (bytes.length === 0) return '';
  if (typeof globalThis.btoa === 'function') {
    const CHUNK = 0x8000;
    const parts = [];
    for (let i = 0; i < bytes.length; i += CHUNK) {
      parts.push(String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK)));
    }
    return globalThis.btoa(parts.join(''));
  }
  if (typeof globalThis.Buffer === 'function') {
    return globalThis.Buffer.from(bytes).toString('base64');
  }
  throw new Error('No Base64 encoder available in this environment.');
}

/**
 * Decode a Base64 string back to a Uint8Array.
 * @param {string} base64
 * @returns {Uint8Array}
 */
export function decodeBytesBase64(base64) {
  if (typeof base64 !== 'string' || base64.length === 0) {
    return new Uint8Array(0);
  }
  if (typeof globalThis.atob === 'function') {
    const binary = globalThis.atob(base64);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  }
  if (typeof globalThis.Buffer === 'function') {
    const buf = globalThis.Buffer.from(base64, 'base64');
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength).slice();
  }
  throw new Error('No Base64 decoder available in this environment.');
}

function nowMs() {
  if (typeof globalThis.performance?.now === 'function') {
    return globalThis.performance.now();
  }
  return Date.now();
}

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function formatBytesKB(bytes) {
  const n = Number(bytes) || 0;
  if (n <= 0) return '0 KB';
  if (n < 1024) return `${n} B`;
  const kb = n / 1024;
  return kb >= 1024 ? `${(kb / 1024).toFixed(2)} MB` : `${Math.round(kb)} KB`;
}

function mapKeyCode(ev) {
  if (!ev) return 0;
  if (Number.isInteger(ev.keyCode) && ev.keyCode > 0) {
    return ev.keyCode;
  }
  const code = typeof ev.code === 'string' ? ev.code : '';
  if (code === 'ArrowLeft') return 37;
  if (code === 'ArrowUp') return 38;
  if (code === 'ArrowRight') return 39;
  if (code === 'ArrowDown') return 40;
  if (code === 'Space') return 32;
  if (code === 'Enter') return 13;
  if (code === 'Escape') return 27;
  if (code === 'Backspace') return 8;
  if (code === 'Tab') return 9;
  if (code.startsWith('Key') && code.length === 4) {
    return code.charCodeAt(3);
  }
  if (code.startsWith('Digit') && code.length === 6) {
    return code.charCodeAt(5);
  }
  const key = typeof ev.key === 'string' ? ev.key : '';
  if (key === 'ArrowLeft') return 37;
  if (key === 'ArrowUp') return 38;
  if (key === 'ArrowRight') return 39;
  if (key === 'ArrowDown') return 40;
  if (key === ' ') return 32;
  if (key === 'Enter') return 13;
  if (key === 'Escape') return 27;
  if (key.length === 1) return key.toUpperCase().charCodeAt(0);
  return 0;
}

function isNavGameKey(keyCode) {
  return (
    keyCode === 32 ||
    keyCode === 37 ||
    keyCode === 38 ||
    keyCode === 39 ||
    keyCode === 40
  );
}

function createWasiStubs(getMemory) {
  return {
    fd_write: () => 0,
    fd_close: () => 0,
    fd_seek: () => 0,
    fd_read: () => 0,
    fd_fdstat_get: () => 0,
    proc_exit: () => {},
    environ_sizes_get: (countPtr, bufSizePtr) => {
      const mem = getMemory();
      if (mem) {
        const view = new DataView(mem.buffer);
        view.setUint32(countPtr, 0, true);
        view.setUint32(bufSizePtr, 0, true);
      }
      return 0;
    },
    environ_get: () => 0,
    clock_time_get: (_id, _prec, outPtr) => {
      const mem = getMemory();
      if (mem) {
        const view = new DataView(mem.buffer);
        const ns = BigInt(Math.round(nowMs() * 1e6));
        view.setBigUint64(outPtr, ns, true);
      }
      return 0;
    },
    random_get: (bufPtr, bufLen) => {
      const mem = getMemory();
      if (mem && bufLen > 0) {
        const target = new Uint8Array(mem.buffer, bufPtr, bufLen);
        if (typeof globalThis.crypto?.getRandomValues === 'function') {
          globalThis.crypto.getRandomValues(target);
        } else {
          for (let i = 0; i < bufLen; i++) {
            target[i] = Math.floor(Math.random() * 256);
          }
        }
      }
      return 0;
    },
  };
}

function createEmitter() {
  const listeners = new Map();
  return {
    on(event, fn) {
      if (typeof fn !== 'function') return () => {};
      let set = listeners.get(event);
      if (!set) {
        set = new Set();
        listeners.set(event, set);
      }
      set.add(fn);
      return () => {
        set.delete(fn);
        if (set.size === 0) listeners.delete(event);
      };
    },
    off(event, fn) {
      const set = listeners.get(event);
      if (!set) return;
      set.delete(fn);
      if (set.size === 0) listeners.delete(event);
    },
    emit(event, detail) {
      const set = listeners.get(event);
      if (!set || set.size === 0) return;
      const ev =
        typeof globalThis.CustomEvent === 'function'
          ? new globalThis.CustomEvent(event, { detail })
          : { type: event, detail };
      for (const fn of [...set]) {
        try {
          fn(ev);
        } catch {
          // Keep host event loop resilient against subscriber errors
        }
      }
    },
    clear() {
      listeners.clear();
    },
  };
}

function createDefaultStorage() {
  try {
    return globalThis.localStorage || null;
  } catch {
    return null;
  }
}

function safeStorageGet(storage, key) {
  if (!storage || typeof storage.getItem !== 'function') return null;
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function safeStorageSet(storage, key, value) {
  if (!storage || typeof storage.setItem !== 'function') return false;
  try {
    storage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function safeStorageRemove(storage, key) {
  if (!storage || typeof storage.removeItem !== 'function') return false;
  try {
    storage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

/**
 * WebAssembly App Host integrated with an XWindowManager instance.
 */
export class XAppHost {
  #wm;
  #storage;
  #storageKey;
  #autoPauseOnMinimize;
  #autoPauseOnWorkspaceHide;
  #autoPauseOnTabHide;
  #cacheModules;
  #maxSavedStateBytes;
  #emitter = createEmitter();
  #apps = new Map();
  #instances = new Map();
  #appToWin = new Map();
  #moduleCache = new Map();
  #freedInstancesCount = 0;
  #teardowns = [];
  #destroyed = false;

  /**
   * @param {import('./xwm.js').XWindowManager} wm
   * @param {object} [options]
   */
  constructor(wm, options = {}) {
    if (!wm || typeof wm.registerApp !== 'function') {
      throw new TypeError('XAppHost requires a valid XWindowManager instance.');
    }
    this.#wm = wm;
    this.#storage =
      options.storage === undefined ? createDefaultStorage() : options.storage;
    this.#storageKey =
      typeof options.storageKey === 'string' && options.storageKey.trim()
        ? options.storageKey.trim()
        : 'xapp_state_v1';
    this.#autoPauseOnMinimize = options.autoPauseOnMinimize !== false;
    this.#autoPauseOnWorkspaceHide = options.autoPauseOnWorkspaceHide !== false;
    this.#autoPauseOnTabHide = options.autoPauseOnTabHide !== false;
    this.#cacheModules = options.cacheModules !== false;
    this.#maxSavedStateBytes =
      Number.isFinite(options.maxSavedStateBytes) && options.maxSavedStateBytes > 0
        ? Math.floor(options.maxSavedStateBytes)
        : 2 * 1024 * 1024;

    this.#bindGlobalListeners();
  }

  #bindGlobalListeners() {
    const wm = this.#wm;

    const unsubMode = wm.on?.('window:mode', (ev) => {
      const d = ev?.detail;
      if (!d) return;
      const rt = this.#instances.get(d.winId);
      if (!rt || rt.destroyed) return;
      if (this.#autoPauseOnMinimize) {
        if (d.mode === 'minimized') {
          this.#setAutoPause(rt, 'minimize', true);
          this.saveState(rt.winId);
        } else if (d.prevMode === 'minimized') {
          this.#setAutoPause(rt, 'minimize', false);
        }
      }
      this.#syncRuntimeUi(rt);
      this.#emitMetrics();
    });
    if (typeof unsubMode === 'function') this.#teardowns.push(unsubMode);

    const unsubWs = wm.on?.('workspace:change', (ev) => {
      if (!this.#autoPauseOnWorkspaceHide) return;
      const activeWs = ev?.detail?.active;
      if (!Number.isInteger(activeWs)) return;
      for (const rt of this.#instances.values()) {
        if (rt.destroyed) continue;
        const winState = this.#wm.getWindow?.(rt.winId)?.state;
        if (!winState) continue;
        const hidden = !winState.sticky && winState.workspace !== activeWs;
        this.#setAutoPause(rt, 'workspace', hidden);
      }
    });
    if (typeof unsubWs === 'function') this.#teardowns.push(unsubWs);

    const unsubWinWs = wm.on?.('window:workspace', (ev) => {
      if (!this.#autoPauseOnWorkspaceHide) return;
      const d = ev?.detail;
      if (!d) return;
      const rt = this.#instances.get(d.winId);
      if (!rt || rt.destroyed) return;
      const activeWs =
        typeof this.#wm.getActiveWorkspace === 'function'
          ? this.#wm.getActiveWorkspace()
          : 0;
      const hidden = !d.sticky && d.workspace !== activeWs;
      this.#setAutoPause(rt, 'workspace', hidden);
    });
    if (typeof unsubWinWs === 'function') this.#teardowns.push(unsubWinWs);

    const doc = globalThis.document;
    if (doc && typeof doc.addEventListener === 'function') {
      const onVis = () => {
        if (!this.#autoPauseOnTabHide) return;
        const hidden = Boolean(doc.hidden);
        for (const rt of this.#instances.values()) {
          if (rt.destroyed) continue;
          this.#setAutoPause(rt, 'tab', hidden);
        }
      };
      doc.addEventListener('visibilitychange', onVis);
      this.#teardowns.push(() => doc.removeEventListener('visibilitychange', onVis));

      const onFsChange = () => {
        const fsEl = doc.fullscreenElement || null;
        for (const rt of this.#instances.values()) {
          if (rt.destroyed) continue;
          if (rt.fullscreenMode === 'native' && fsEl !== rt.viewport) {
            rt.isFullscreen = false;
            rt.fullscreenMode = null;
            rt.viewport?.removeAttribute('data-xapp-fullscreen');
            this.#syncRuntimeUi(rt);
            this.#emitter.emit('app:fullscreen', {
              winId: rt.winId,
              appId: rt.appId,
              fullscreen: false,
              mode: 'native',
            });
            this.#emitMetrics();
          } else if (fsEl === rt.viewport && !rt.isFullscreen) {
            rt.isFullscreen = true;
            rt.fullscreenMode = 'native';
            rt.viewport?.setAttribute('data-xapp-fullscreen', 'true');
            this.#syncRuntimeUi(rt);
            this.#emitter.emit('app:fullscreen', {
              winId: rt.winId,
              appId: rt.appId,
              fullscreen: true,
              mode: 'native',
            });
            this.#emitMetrics();
          }
        }
      };
      doc.addEventListener('fullscreenchange', onFsChange);
      this.#teardowns.push(() =>
        doc.removeEventListener('fullscreenchange', onFsChange)
      );
    }
  }

  /**
   * Subscribe to XAppHost lifecycle events.
   * @param {string} event
   * @param {(ev: CustomEvent) => void} listener
   * @returns {() => void}
   */
  on(event, listener) {
    return this.#emitter.on(event, listener);
  }

  /**
   * Unsubscribe from an XAppHost lifecycle event.
   * @param {string} event
   * @param {(ev: CustomEvent) => void} listener
   */
  off(event, listener) {
    this.#emitter.off(event, listener);
  }

  /**
   * Register a WebAssembly application with the underlying XWindowManager.
   * Chainable.
   * @param {object} def
   * @returns {this}
   */
  registerWasmApp(def) {
    this.#assertAlive();
    if (!def || typeof def.id !== 'string' || !def.id.trim()) {
      throw new TypeError('registerWasmApp requires a non-empty string "id".');
    }
    if (typeof def.title !== 'string' || !def.title.trim()) {
      throw new TypeError('registerWasmApp requires a non-empty string "title".');
    }
    if (!def.wasmUrl && !def.wasmBytes && typeof def.loadWasm !== 'function') {
      throw new TypeError(
        `registerWasmApp("${def.id}") requires wasmUrl, wasmBytes, or loadWasm.`
      );
    }

    const appDef = {
      ...def,
      id: def.id.trim(),
      title: def.title.trim(),
      category: typeof def.category === 'string' ? def.category : 'WASM',
      pixelated: def.pixelated !== false,
      allowAudio: def.allowAudio !== false,
      singleton: def.singleton !== false,
    };

    this.#apps.set(appDef.id, appDef);

    const defaultW = Number.isFinite(appDef.width) ? appDef.width : 320;
    const defaultH = Number.isFinite(appDef.height) ? appDef.height : 240;

    this.#wm.registerApp({
      id: appDef.id,
      title: appDef.title,
      category: appDef.category,
      icon: appDef.icon || null,
      singleton: appDef.singleton,
      system: Boolean(appDef.system),
      defaultRect: appDef.defaultRect || {
        x: 64,
        y: 48,
        w: Math.max(360, defaultW + 32),
        h: Math.max(280, defaultH + 64),
      },
      minWidth: Number.isFinite(appDef.minWidth) ? appDef.minWidth : 240,
      minHeight: Number.isFinite(appDef.minHeight) ? appDef.minHeight : 180,
      defaultAtoms: appDef.defaultAtoms || { _XAPP_RUNTIME: 'wasm-v1' },
      onMount: (body, ctx) => {
        this.#mountApp(appDef, body, ctx);
        return () => this.#teardownInstance(ctx.winId);
      },
    });

    return this;
  }

  /**
   * Look up a running app runtime handle by winId or appId.
   * @param {string} id
   * @returns {object | null}
   */
  getInstance(id) {
    if (!id) return null;
    const byWin = this.#instances.get(id);
    if (byWin && !byWin.destroyed) return byWin.publicApi;
    const winId = this.#appToWin.get(id);
    if (winId) {
      const byApp = this.#instances.get(winId);
      if (byApp && !byApp.destroyed) return byApp.publicApi;
    }
    return null;
  }

  #resolveRuntime(id) {
    if (!id) return null;
    const byWin = this.#instances.get(id);
    if (byWin && !byWin.destroyed) return byWin;
    const winId = this.#appToWin.get(id);
    if (winId) {
      const byApp = this.#instances.get(winId);
      if (byApp && !byApp.destroyed) return byApp;
    }
    return null;
  }

  /**
   * List currently running WASM app summaries.
   * @returns {Array<object>}
   */
  getRunningApps() {
    const out = [];
    for (const rt of this.#instances.values()) {
      if (rt.destroyed) continue;
      out.push(this.#snapshotInstance(rt));
    }
    return out;
  }

  /**
   * Compute live host memory, instance, freed, and saved-state metrics.
   * @returns {object}
   */
  getMetrics() {
    const instances = [];
    let totalWasmMemoryBytes = 0;
    for (const rt of this.#instances.values()) {
      if (rt.destroyed) continue;
      const snap = this.#snapshotInstance(rt);
      totalWasmMemoryBytes += snap.memoryBytes;
      instances.push(snap);
    }

    const savedStateApps = [];
    for (const appId of this.#apps.keys()) {
      if (this.hasSavedState(appId)) {
        const meta = this.loadSavedState(appId);
        savedStateApps.push({
          appId,
          title: this.#apps.get(appId)?.title || appId,
          bytes: meta?.byteSize || 0,
          savedAt: meta?.savedAt || null,
          running: this.#appToWin.has(appId),
        });
      }
    }

    return {
      version: XAPP_VERSION,
      registeredApps: this.#apps.size,
      activeInstances: instances.length,
      totalWasmMemoryBytes,
      freedInstancesCount: this.#freedInstancesCount,
      cachedModulesCount: this.#moduleCache.size,
      savedStateApps,
      instances,
    };
  }

  /**
   * Manually pause a running WASM app.
   * @param {string} id winId or appId
   * @returns {boolean}
   */
  pause(id) {
    const rt = this.#resolveRuntime(id);
    if (!rt) return false;
    if (rt.manualPaused) return false;
    rt.manualPaused = true;
    this.#updatePauseState(rt, 'manual');
    this.saveState(rt.winId);
    return true;
  }

  /**
   * Manually resume a paused WASM app.
   * @param {string} id winId or appId
   * @returns {boolean}
   */
  resume(id) {
    const rt = this.#resolveRuntime(id);
    if (!rt) return false;
    if (!rt.manualPaused) return false;
    rt.manualPaused = false;
    this.#updatePauseState(rt, 'manual');
    return true;
  }

  /**
   * Toggle manual pause/resume on a running WASM app.
   * @param {string} id winId or appId
   * @returns {boolean} New paused state
   */
  togglePause(id) {
    const rt = this.#resolveRuntime(id);
    if (!rt) return false;
    if (rt.manualPaused) {
      this.resume(rt.winId);
    } else {
      this.pause(rt.winId);
    }
    return this.#isPaused(rt);
  }

  /**
   * Enter native fullscreen on the app viewport, falling back to window maximize.
   * @param {string} id winId or appId
   * @returns {Promise<boolean>}
   */
  async enterFullscreen(id) {
    const rt = this.#resolveRuntime(id);
    if (!rt || !rt.viewport) return false;
    if (rt.isFullscreen) return true;

    const vp = rt.viewport;
    if (typeof vp.requestFullscreen === 'function') {
      try {
        await vp.requestFullscreen();
        if (!rt.destroyed) {
          rt.isFullscreen = true;
          rt.fullscreenMode = 'native';
          vp.setAttribute('data-xapp-fullscreen', 'true');
          this.#syncRuntimeUi(rt);
          this.#emitter.emit('app:fullscreen', {
            winId: rt.winId,
            appId: rt.appId,
            fullscreen: true,
            mode: 'native',
          });
          this.#emitMetrics();
        }
        return true;
      } catch {
        // Fallback cleanly to maximized window mode when Fullscreen API is blocked
      }
    }

    const winState = this.#wm.getWindow?.(rt.winId)?.state;
    rt.prevModeBeforeFs = winState?.mode || 'normal';
    rt.isFullscreen = true;
    rt.fullscreenMode = 'maximize-fallback';
    vp.setAttribute('data-xapp-fullscreen', 'true');
    if (this.#wm.setMode) {
      this.#wm.setMode(rt.winId, 'maximized');
    }
    this.#syncRuntimeUi(rt);
    this.#emitter.emit('app:fullscreen', {
      winId: rt.winId,
      appId: rt.appId,
      fullscreen: true,
      mode: 'maximize-fallback',
    });
    this.#emitMetrics();
    return true;
  }

  /**
   * Exit fullscreen mode for an app.
   * @param {string} id winId or appId
   * @returns {Promise<boolean>}
   */
  async exitFullscreen(id) {
    const rt = this.#resolveRuntime(id);
    if (!rt || !rt.isFullscreen) return false;

    const mode = rt.fullscreenMode;
    const doc = rt.viewport?.ownerDocument || globalThis.document;
    if (
      mode === 'native' &&
      doc &&
      doc.fullscreenElement === rt.viewport &&
      typeof doc.exitFullscreen === 'function'
    ) {
      try {
        await doc.exitFullscreen();
      } catch {
        // Continue cleanup even if document already left fullscreen
      }
    } else if (mode === 'maximize-fallback' && this.#wm.setMode) {
      this.#wm.setMode(rt.winId, rt.prevModeBeforeFs || 'normal');
    }

    if (!rt.destroyed) {
      rt.isFullscreen = false;
      rt.fullscreenMode = null;
      rt.viewport?.removeAttribute('data-xapp-fullscreen');
      this.#syncRuntimeUi(rt);
      this.#emitter.emit('app:fullscreen', {
        winId: rt.winId,
        appId: rt.appId,
        fullscreen: false,
        mode: mode || 'native',
      });
      this.#emitMetrics();
    }
    return true;
  }

  /**
   * Toggle fullscreen mode for an app.
   * @param {string} id winId or appId
   * @returns {Promise<boolean>} New fullscreen state
   */
  async toggleFullscreen(id) {
    const rt = this.#resolveRuntime(id);
    if (!rt) return false;
    if (rt.isFullscreen) {
      await this.exitFullscreen(rt.winId);
      return false;
    }
    await this.enterFullscreen(rt.winId);
    return rt.isFullscreen;
  }

  /**
   * Persist a running WASM app's binary and/or JSON state immediately.
   * @param {string} id winId or appId
   * @returns {boolean}
   */
  saveState(id) {
    const rt = this.#resolveRuntime(id);
    if (!rt || !rt.exports || !this.#storage) return false;

    const payload = {
      v: XAPP_STORAGE_VERSION,
      appId: rt.appId,
      savedAt: new Date().toISOString(),
    };
    let hasData = false;

    if (
      typeof rt.exports.xapp_get_state_ptr === 'function' &&
      typeof rt.exports.xapp_get_state_size === 'function' &&
      rt.memory
    ) {
      const ptr = rt.exports.xapp_get_state_ptr() >>> 0;
      const size = rt.exports.xapp_get_state_size() >>> 0;
      const buf = rt.memory.buffer;
      if (size > 0 && size <= this.#maxSavedStateBytes && ptr + size <= buf.byteLength) {
        const snapshot = new Uint8Array(buf, ptr, size).slice();
        payload.binary = encodeBytesBase64(snapshot);
        payload.binarySize = size;
        hasData = true;
      }
    }

    if (typeof rt.def.serializeState === 'function') {
      try {
        const json = rt.def.serializeState(rt.publicApi);
        if (json !== undefined) {
          payload.json = json;
          hasData = true;
        }
      } catch {
        // Ignore app-level serialization error so host teardown always completes
      }
    }

    if (!hasData) return false;

    const serialized = JSON.stringify(payload);
    if (serialized.length > this.#maxSavedStateBytes * 2) return false;

    const ok = safeStorageSet(this.#storage, this.#getStateKey(rt.appId), serialized);
    if (ok) {
      rt.lastSavedBytes = serialized.length;
      rt.lastSavedAt = payload.savedAt;
      this.#syncRuntimeUi(rt);
      this.#emitter.emit('app:state-save', {
        winId: rt.winId,
        appId: rt.appId,
        bytes: serialized.length,
        savedAt: payload.savedAt,
      });
      this.#emitMetrics();
    }
    return ok;
  }

  /**
   * Read saved state envelope for an appId.
   * @param {string} appId
   * @returns {object | null}
   */
  loadSavedState(appId) {
    if (!appId || !this.#storage) return null;
    const raw = safeStorageGet(this.#storage, this.#getStateKey(appId));
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || parsed.v !== XAPP_STORAGE_VERSION) {
        return null;
      }
      return {
        ...parsed,
        byteSize: raw.length,
      };
    } catch {
      return null;
    }
  }

  /**
   * Check whether persisted state exists for an appId.
   * @param {string} appId
   * @returns {boolean}
   */
  hasSavedState(appId) {
    return this.loadSavedState(appId) !== null;
  }

  /**
   * Clear persisted state for an appId.
   * @param {string} appId
   * @returns {boolean}
   */
  clearSavedState(appId) {
    if (!appId) return false;
    const ok = safeStorageRemove(this.#storage, this.#getStateKey(appId));
    const rt = this.#resolveRuntime(appId);
    if (rt) {
      rt.lastSavedBytes = 0;
      rt.lastSavedAt = null;
      this.#syncRuntimeUi(rt);
    }
    this.#emitMetrics();
    return ok;
  }

  /**
   * Clear saved state and reset a running app back to its initial state.
   * @param {string} id winId or appId
   * @returns {boolean}
   */
  resetApp(id) {
    const rt = this.#resolveRuntime(id);
    if (!rt) {
      return this.clearSavedState(id);
    }
    this.clearSavedState(rt.appId);
    if (typeof rt.exports?.xapp_reset === 'function') {
      rt.exports.xapp_reset();
    } else if (typeof rt.exports?.xapp_init === 'function') {
      rt.exports.xapp_init(rt.width, rt.height);
    }
    this.#renderFrame(rt);
    this.#syncRuntimeUi(rt);
    this.#emitMetrics();
    return true;
  }

  /**
   * Destroy the host, tearing down all active WASM instances and global listeners.
   */
  destroy() {
    if (this.#destroyed) return;
    this.#destroyed = true;
    for (const winId of [...this.#instances.keys()]) {
      this.#teardownInstance(winId);
    }
    for (const off of this.#teardowns) {
      try {
        off();
      } catch {
        // Best-effort cleanup
      }
    }
    this.#teardowns.length = 0;
    this.#moduleCache.clear();
    this.#emitter.clear();
  }

  #getStateKey(appId) {
    return `${this.#storageKey}:${appId}`;
  }

  #assertAlive() {
    if (this.#destroyed) {
      throw new Error('XAppHost instance has been destroyed.');
    }
  }

  #isPaused(rt) {
    return Boolean(rt.manualPaused || rt.autoPauseReasons.size > 0);
  }

  #setAutoPause(rt, reason, paused) {
    const wasPaused = this.#isPaused(rt);
    if (paused) {
      rt.autoPauseReasons.add(reason);
    } else {
      rt.autoPauseReasons.delete(reason);
    }
    const isNowPaused = this.#isPaused(rt);
    if (wasPaused !== isNowPaused) {
      this.#applyPauseTransition(rt, isNowPaused, reason);
    } else {
      this.#syncRuntimeUi(rt);
    }
  }

  #updatePauseState(rt, reason) {
    const isNowPaused = this.#isPaused(rt);
    if (isNowPaused === rt.effectivePaused) {
      this.#syncRuntimeUi(rt);
      return;
    }
    this.#applyPauseTransition(rt, isNowPaused, reason);
  }

  #applyPauseTransition(rt, paused, reason) {
    rt.effectivePaused = paused;
    if (paused) {
      if (rt.rafId !== null && typeof globalThis.cancelAnimationFrame === 'function') {
        globalThis.cancelAnimationFrame(rt.rafId);
        rt.rafId = null;
      }
      if (rt.audioCtx && rt.audioCtx.state === 'running' && typeof rt.audioCtx.suspend === 'function') {
        rt.audioCtx.suspend().catch(() => {});
      }
      rt.exports?.xapp_pause?.();
      try {
        rt.def.onPause?.(rt.publicApi);
      } catch {
        // Keep lifecycle resilient
      }
      this.#syncRuntimeUi(rt);
      this.#emitter.emit('app:pause', {
        winId: rt.winId,
        appId: rt.appId,
        reason,
        manual: rt.manualPaused,
      });
    } else {
      rt.lastFrameTime = nowMs();
      if (rt.audioCtx && !rt.muted && rt.audioCtx.state === 'suspended' && typeof rt.audioCtx.resume === 'function') {
        rt.audioCtx.resume().catch(() => {});
      }
      rt.exports?.xapp_resume?.();
      try {
        rt.def.onResume?.(rt.publicApi);
      } catch {
        // Keep lifecycle resilient
      }
      this.#syncRuntimeUi(rt);
      if (rt.readyResolved && !rt.destroyed) {
        this.#scheduleLoop(rt);
      }
      this.#emitter.emit('app:resume', {
        winId: rt.winId,
        appId: rt.appId,
        reason,
      });
    }
    this.#emitMetrics();
  }

  #snapshotInstance(rt) {
    const memoryBytes = rt.memory?.buffer?.byteLength || 0;
    return {
      winId: rt.winId,
      appId: rt.appId,
      title: rt.def.title,
      status: rt.error
        ? 'error'
        : !rt.readyResolved
          ? 'loading'
          : rt.effectivePaused
            ? rt.autoPauseReasons.has('minimize')
              ? 'minimized'
              : 'paused'
            : 'running',
      paused: rt.effectivePaused,
      manualPaused: rt.manualPaused,
      autoPauseReasons: [...rt.autoPauseReasons],
      fullscreen: rt.isFullscreen,
      fullscreenMode: rt.fullscreenMode,
      width: rt.width,
      height: rt.height,
      fps: rt.fps,
      memoryBytes,
      muted: rt.muted,
      savedBytes: rt.lastSavedBytes,
      savedAt: rt.lastSavedAt,
    };
  }

  #emitMetrics() {
    this.#emitter.emit('metrics:change', this.getMetrics());
  }

  #mountApp(appDef, body, ctx) {
    const doc = body.ownerDocument || globalThis.document;

    const viewport = doc.createElement('div');
    viewport.className = 'xapp-viewport';
    viewport.dataset.xappApp = appDef.id;
    viewport.dataset.xappWin = ctx.winId;
    if (appDef.pixelated) {
      viewport.dataset.xappPixelated = 'true';
    }

    const canvas = doc.createElement('canvas');
    canvas.className = 'xapp-canvas';
    canvas.tabIndex = 0;
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', `${appDef.title} WebAssembly viewport`);
    const initW = Number.isFinite(appDef.width) ? appDef.width : 320;
    const initH = Number.isFinite(appDef.height) ? appDef.height : 240;
    canvas.width = initW;
    canvas.height = initH;

    const pauseOverlay = doc.createElement('div');
    pauseOverlay.className = 'xapp-pause-overlay';
    pauseOverlay.hidden = true;
    const pauseBadge = doc.createElement('div');
    pauseBadge.className = 'xapp-pause-badge';
    const pauseTitle = doc.createElement('span');
    pauseTitle.className = 'xapp-pause-title';
    pauseTitle.textContent = 'PAUSED';
    const resumeBtn = doc.createElement('button');
    resumeBtn.type = 'button';
    resumeBtn.className = 'xwm-btn xapp-resume-btn';
    resumeBtn.textContent = 'RESUME';
    pauseBadge.append(pauseTitle, resumeBtn);
    pauseOverlay.appendChild(pauseBadge);

    const statusBanner = doc.createElement('div');
    statusBanner.className = 'xapp-status-banner';
    statusBanner.textContent = 'LOADING WASM...';

    const fsBar = doc.createElement('div');
    fsBar.className = 'xapp-fs-bar';
    const fsTitle = doc.createElement('span');
    fsTitle.className = 'xapp-fs-title';
    fsTitle.textContent = appDef.title;
    const fsPauseBtn = doc.createElement('button');
    fsPauseBtn.type = 'button';
    fsPauseBtn.className = 'xwm-btn xapp-fs-btn';
    fsPauseBtn.textContent = 'PAUSE';
    const fsExitBtn = doc.createElement('button');
    fsExitBtn.type = 'button';
    fsExitBtn.className = 'xwm-btn xapp-fs-btn';
    fsExitBtn.textContent = 'EXIT FULLSCREEN';
    fsBar.append(fsTitle, fsPauseBtn, fsExitBtn);

    viewport.append(canvas, pauseOverlay, statusBanner, fsBar);
    body.classList.add('xapp-window-body');
    body.appendChild(viewport);

    // Build V2 Collapsible Control Drawer
    const drawer = doc.createElement('div');
    drawer.className = 'xapp-drawer';
    const statsRow = doc.createElement('div');
    statsRow.className = 'xapp-drawer-stats';
    const statStatus = doc.createElement('span');
    statStatus.className = 'xapp-stat';
    const statMem = doc.createElement('span');
    statMem.className = 'xapp-stat';
    const statFps = doc.createElement('span');
    statFps.className = 'xapp-stat';
    const statSaved = doc.createElement('span');
    statSaved.className = 'xapp-stat';
    statsRow.append(statStatus, statMem, statFps, statSaved);

    const actionsRow = doc.createElement('div');
    actionsRow.className = 'xapp-drawer-actions';
    const saveBtn = doc.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'xwm-btn';
    saveBtn.textContent = 'SAVE STATE';
    const resetBtn = doc.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'xwm-btn';
    resetBtn.textContent = 'RESET';
    const muteBtn = doc.createElement('button');
    muteBtn.type = 'button';
    muteBtn.className = 'xwm-btn';
    muteBtn.textContent = 'AUDIO: ON';
    actionsRow.append(saveBtn, resetBtn, muteBtn);

    const customPanel = doc.createElement('div');
    customPanel.className = 'xapp-custom-panel';
    drawer.append(statsRow, actionsRow, customPanel);
    ctx.setWindowDrawer?.(drawer, { open: false });

    const existingSave = this.loadSavedState(appDef.id);

    const rt = {
      winId: ctx.winId,
      appId: appDef.id,
      def: appDef,
      ctx,
      listenerTeardowns: [],
      viewport,
      canvas,
      canvasCtx: null,
      imageData: null,
      pauseOverlay,
      pauseTitle,
      statusBanner,
      fsPauseBtn,
      fsExitBtn,
      statStatus,
      statMem,
      statFps,
      statSaved,
      muteBtn,
      customPanel,
      slotButtons: {},
      instance: null,
      exports: null,
      memory: null,
      audioCtx: null,
      resizeObserver: null,
      rafId: null,
      width: initW,
      height: initH,
      lastFrameTime: nowMs(),
      fpsAccum: 0,
      fpsFrames: 0,
      fps: 0,
      muted: !appDef.allowAudio,
      manualPaused: false,
      autoPauseReasons: new Set(),
      effectivePaused: false,
      isFullscreen: false,
      fullscreenMode: null,
      prevModeBeforeFs: 'normal',
      readyResolved: false,
      destroyed: false,
      error: null,
      lastSavedBytes: existingSave?.byteSize || 0,
      lastSavedAt: existingSave?.savedAt || null,
      ready: null,
      publicApi: null,
    };

    const publicApi = {
      winId: rt.winId,
      appId: rt.appId,
      get canvas() {
        return rt.canvas;
      },
      get viewport() {
        return rt.viewport;
      },
      get exports() {
        return rt.exports;
      },
      get memory() {
        return rt.memory;
      },
      get width() {
        return rt.width;
      },
      get height() {
        return rt.height;
      },
      get paused() {
        return rt.effectivePaused;
      },
      get fullscreen() {
        return rt.isFullscreen;
      },
      get muted() {
        return rt.muted;
      },
      get memoryBytes() {
        return rt.memory?.buffer?.byteLength || 0;
      },
      get ready() {
        return rt.ready;
      },
      pause: () => this.pause(rt.winId),
      resume: () => this.resume(rt.winId),
      togglePause: () => this.togglePause(rt.winId),
      enterFullscreen: () => this.enterFullscreen(rt.winId),
      exitFullscreen: () => this.exitFullscreen(rt.winId),
      toggleFullscreen: () => this.toggleFullscreen(rt.winId),
      saveState: () => this.saveState(rt.winId),
      reset: () => this.resetApp(rt.winId),
      renderNow: () => this.#renderFrame(rt),
      setMuted: (muted) => {
        rt.muted = Boolean(muted);
        if (rt.audioCtx) {
          if (rt.muted && typeof rt.audioCtx.suspend === 'function') {
            rt.audioCtx.suspend().catch(() => {});
          } else if (
            !rt.muted &&
            !rt.effectivePaused &&
            typeof rt.audioCtx.resume === 'function'
          ) {
            rt.audioCtx.resume().catch(() => {});
          }
        }
        this.#syncRuntimeUi(rt);
      },
      readMemoryBytes: (ptr, size) => {
        if (!rt.memory || size <= 0) return new Uint8Array(0);
        const buf = rt.memory.buffer;
        if (ptr + size > buf.byteLength) return new Uint8Array(0);
        return new Uint8Array(buf, ptr, size).slice();
      },
      writeMemoryBytes: (ptr, bytes) => {
        if (!rt.memory || !bytes) return false;
        const src = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
        const buf = rt.memory.buffer;
        if (ptr + src.byteLength > buf.byteLength) return false;
        new Uint8Array(buf, ptr, src.byteLength).set(src);
        return true;
      },
    };
    rt.publicApi = publicApi;

    // Titlebar Extension Slots: Pause/Resume, Fullscreen, Drawer/Inspector
    ctx.mountTitlebarSlot?.('xapp-controls', (slotEl) => {
      const pauseBtn = doc.createElement('button');
      pauseBtn.type = 'button';
      pauseBtn.className = 'xwm-btn xapp-slot-btn';
      pauseBtn.dataset.xappAct = 'pause';
      pauseBtn.title = 'Pause / Resume';
      pauseBtn.setAttribute('aria-label', `Pause ${appDef.title}`);
      pauseBtn.appendChild(createIconEl(doc, 'pause'));
      pauseBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.togglePause(rt.winId);
      });

      const fsBtn = doc.createElement('button');
      fsBtn.type = 'button';
      fsBtn.className = 'xwm-btn xapp-slot-btn';
      fsBtn.dataset.xappAct = 'fullscreen';
      fsBtn.title = 'Toggle Fullscreen';
      fsBtn.setAttribute('aria-label', `Toggle fullscreen for ${appDef.title}`);
      fsBtn.appendChild(createIconEl(doc, 'fullscreen'));
      fsBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.toggleFullscreen(rt.winId);
      });

      const drawerBtn = doc.createElement('button');
      drawerBtn.type = 'button';
      drawerBtn.className = 'xwm-btn xapp-slot-btn';
      drawerBtn.dataset.xappAct = 'drawer';
      drawerBtn.title = 'Controls & Memory Info';
      drawerBtn.setAttribute('aria-label', `Toggle controls for ${appDef.title}`);
      drawerBtn.appendChild(createIconEl(doc, 'drawer'));
      drawerBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        ctx.toggleWindowDrawer?.();
      });

      rt.slotButtons = { pauseBtn, fsBtn, drawerBtn };
      slotEl.append(pauseBtn, fsBtn, drawerBtn);
    });

    // Wire overlay / fullscreen / drawer buttons (cleanup via listenerTeardowns — avoids Node 18 AbortSignal MaxListenersExceededWarning)
    const on = (el, type, fn, opts) => {
      if (!el || typeof el.addEventListener !== 'function') return;
      el.addEventListener(type, fn, opts);
      rt.listenerTeardowns.push(() => el.removeEventListener?.(type, fn, opts));
    };

    on(resumeBtn, 'click', () => {
      this.resume(rt.winId);
      canvas.focus?.();
    });
    on(fsPauseBtn, 'click', () => this.togglePause(rt.winId));
    on(fsExitBtn, 'click', () => this.exitFullscreen(rt.winId));
    on(saveBtn, 'click', () => this.saveState(rt.winId));
    on(resetBtn, 'click', () => this.resetApp(rt.winId));
    on(muteBtn, 'click', () => publicApi.setMuted(!rt.muted));

    // Input forwarding: keyboard + pointer
    const getCanvasCoords = (ev) => {
      const rect = canvas.getBoundingClientRect?.();
      if (!rect || rect.width <= 0 || rect.height <= 0) {
        return { x: 0, y: 0 };
      }
      const x = Math.floor(((ev.clientX - rect.left) / rect.width) * rt.width);
      const y = Math.floor(((ev.clientY - rect.top) / rect.height) * rt.height);
      return {
        x: clamp(x, 0, Math.max(0, rt.width - 1)),
        y: clamp(y, 0, Math.max(0, rt.height - 1)),
      };
    };

    on(canvas, 'pointerdown', (ev) => {
      if (rt.destroyed || !rt.exports) return;
      canvas.focus?.();
      const { x, y } = getCanvasCoords(ev);
      const buttons = Number.isFinite(ev.buttons) ? ev.buttons : ev.button === 2 ? 2 : 1;
      rt.exports.xapp_on_pointer?.(x, y, buttons, 1);
      if (rt.effectivePaused) this.#renderFrame(rt);
    });
    on(canvas, 'pointermove', (ev) => {
      if (rt.destroyed || !rt.exports) return;
      const { x, y } = getCanvasCoords(ev);
      const buttons = Number.isFinite(ev.buttons) ? ev.buttons : 0;
      rt.exports.xapp_on_pointer?.(x, y, buttons, 0);
    });
    on(canvas, 'pointerup', (ev) => {
      if (rt.destroyed || !rt.exports) return;
      const { x, y } = getCanvasCoords(ev);
      rt.exports.xapp_on_pointer?.(x, y, 0, 2);
      if (rt.effectivePaused) this.#renderFrame(rt);
    });
    on(
      canvas,
      'wheel',
      (ev) => {
        if (rt.destroyed || !rt.exports) return;
        const { x, y } = getCanvasCoords(ev);
        const delta = ev.deltaY < 0 ? 1 : ev.deltaY > 0 ? -1 : 0;
        if (delta !== 0) {
          ev.preventDefault?.();
          rt.exports.xapp_on_pointer?.(x, y, delta, 3);
          if (rt.effectivePaused) this.#renderFrame(rt);
        }
      },
      { passive: false }
    );
    on(canvas, 'keydown', (ev) => {
      if (rt.destroyed || !rt.exports) return;
      const code = mapKeyCode(ev);
      if (isNavGameKey(code)) ev.preventDefault?.();
      if (code === 80 && !ev.ctrlKey && !ev.altKey && !ev.metaKey && appDef.allowPShortcut) {
        this.togglePause(rt.winId);
        return;
      }
      rt.exports.xapp_on_key?.(code, 1);
    });
    on(canvas, 'keyup', (ev) => {
      if (rt.destroyed || !rt.exports) return;
      const code = mapKeyCode(ev);
      rt.exports.xapp_on_key?.(code, 0);
    });

    if (typeof globalThis.ResizeObserver === 'function') {
      rt.resizeObserver = new globalThis.ResizeObserver(() => {
        if (rt.destroyed || !rt.exports?.xapp_resize) return;
        const rect = viewport.getBoundingClientRect?.();
        if (!rect || rect.width < 16 || rect.height < 16) return;
        const w = Math.max(64, Math.floor(rect.width));
        const h = Math.max(64, Math.floor(rect.height));
        if (w !== rt.width || h !== rt.height) {
          rt.exports.xapp_resize(w, h);
          this.#syncFramebufferDims(rt);
          this.#renderFrame(rt);
        }
      });
      rt.resizeObserver.observe(viewport);
    }

    this.#instances.set(ctx.winId, rt);
    this.#appToWin.set(appDef.id, ctx.winId);

    // Check if window opened while minimized or on another workspace
    const activeWs =
      typeof this.#wm.getActiveWorkspace === 'function'
        ? this.#wm.getActiveWorkspace()
        : 0;
    if (this.#autoPauseOnMinimize && ctx.state?.mode === 'minimized') {
      rt.autoPauseReasons.add('minimize');
    }
    if (
      this.#autoPauseOnWorkspaceHide &&
      !ctx.state?.sticky &&
      Number.isInteger(ctx.state?.workspace) &&
      ctx.state.workspace !== activeWs
    ) {
      rt.autoPauseReasons.add('workspace');
    }
    if (this.#autoPauseOnTabHide && globalThis.document?.hidden) {
      rt.autoPauseReasons.add('tab');
    }
    rt.effectivePaused = this.#isPaused(rt);

    this.#syncRuntimeUi(rt);
    this.#emitMetrics();

    rt.ready = this.#bootInstance(rt);
    return publicApi;
  }

  async #compileOrLoadModule(appDef) {
    if (appDef.wasmBytes) {
      const bytes =
        appDef.wasmBytes instanceof Uint8Array
          ? appDef.wasmBytes
          : new Uint8Array(appDef.wasmBytes);
      return WebAssembly.compile(bytes);
    }
    if (typeof appDef.loadWasm === 'function') {
      const loaded = await appDef.loadWasm();
      if (loaded instanceof WebAssembly.Module) return loaded;
      const bytes = loaded instanceof Uint8Array ? loaded : new Uint8Array(loaded);
      return WebAssembly.compile(bytes);
    }
    const cacheKey = appDef.wasmUrl;
    if (this.#cacheModules && this.#moduleCache.has(cacheKey)) {
      return this.#moduleCache.get(cacheKey);
    }
    const res = await fetch(appDef.wasmUrl);
    if (!res.ok) {
      throw new Error(`Failed to fetch WASM "${appDef.wasmUrl}" (HTTP ${res.status})`);
    }
    const buf = await res.arrayBuffer();
    const mod = await WebAssembly.compile(buf);
    if (this.#cacheModules) {
      this.#moduleCache.set(cacheKey, mod);
    }
    return mod;
  }

  #playBeep(rt, freq, durationMs, waveType, volume) {
    if (rt.destroyed || rt.muted || rt.effectivePaused || !rt.def.allowAudio) return;
    const AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (typeof AudioCtx !== 'function') return;
    try {
      if (!rt.audioCtx) {
        rt.audioCtx = new AudioCtx();
      }
      const ctx = rt.audioCtx;
      if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
        ctx.resume().catch(() => {});
      }
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const waveIdx = clamp(Math.floor(waveType || 0), 0, WAVE_TYPES.length - 1);
      osc.type = WAVE_TYPES[waveIdx];
      osc.frequency.value = clamp(Number(freq) || 440, 20, 12000);
      const durSec = clamp((Number(durationMs) || 80) / 1000, 0.01, 2.0);
      const vol = clamp(Number(volume) || 0.08, 0.001, 0.4);
      const now = ctx.currentTime;
      gain.gain.setValueAtTime(vol, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + durSec);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + durSec + 0.01);
    } catch {
      // Audio playback is best-effort (e.g., before user gesture)
    }
  }

  async #bootInstance(rt) {
    try {
      const mod = await this.#compileOrLoadModule(rt.def);
      if (rt.destroyed) return false;

      const customEnv = rt.def.imports?.env || {};
      const importObj = {
        ...rt.def.imports,
        env: {
          xapp_rand: () => Math.random(),
          xapp_now: () => nowMs(),
          xapp_sin: (x) => Math.sin(x),
          xapp_cos: (x) => Math.cos(x),
          xapp_sqrt: (x) => Math.sqrt(x),
          xapp_atan2: (y, x) => Math.atan2(y, x),
          xapp_pow: (a, b) => Math.pow(a, b),
          xapp_floor: (x) => Math.floor(x),
          xapp_log: (x) => Math.log(x),
          xapp_beep: (freq, durationMs, waveType, volume) =>
            this.#playBeep(rt, freq, durationMs, waveType, volume),
          ...customEnv,
        },
        wasi_snapshot_preview1: {
          ...createWasiStubs(() => rt.memory),
          ...(rt.def.imports?.wasi_snapshot_preview1 || {}),
        },
      };

      const instance = await WebAssembly.instantiate(mod, importObj);
      if (rt.destroyed) return false;

      rt.instance = instance;
      rt.exports = instance.exports || {};
      rt.memory = rt.exports.memory || customEnv.memory || null;

      if (typeof rt.exports._initialize === 'function') {
        rt.exports._initialize();
      }

      if (typeof rt.exports.xapp_init === 'function') {
        rt.exports.xapp_init(rt.width, rt.height);
      }
      this.#syncFramebufferDims(rt);

      // Prepare 2D context once framebuffer dimensions are known
      if (typeof rt.canvas.getContext === 'function') {
        rt.canvasCtx = rt.canvas.getContext('2d', { alpha: false });
      }

      // Restore persisted state if present
      const saved = this.loadSavedState(rt.appId);
      let restored = false;
      if (saved) {
        if (
          typeof saved.binary === 'string' &&
          saved.binary.length > 0 &&
          typeof rt.exports.xapp_get_state_ptr === 'function' &&
          typeof rt.exports.xapp_load_state === 'function' &&
          rt.memory
        ) {
          const bytes = decodeBytesBase64(saved.binary);
          const ptr = rt.exports.xapp_get_state_ptr() >>> 0;
          const buf = rt.memory.buffer;
          if (bytes.length > 0 && ptr + bytes.length <= buf.byteLength) {
            new Uint8Array(buf, ptr, bytes.length).set(bytes);
            rt.exports.xapp_load_state(ptr, bytes.length);
            restored = true;
          }
        }
        if (saved.json !== undefined && typeof rt.def.deserializeState === 'function') {
          try {
            rt.def.deserializeState(rt.publicApi, saved.json);
            restored = true;
          } catch {
            // Ignore stale JSON payload from previous app versions
          }
        }
        if (restored) {
          this.#emitter.emit('app:state-restore', {
            winId: rt.winId,
            appId: rt.appId,
            bytes: saved.byteSize,
            savedAt: saved.savedAt,
          });
        }
      }

      try {
        rt.def.onInit?.(rt.publicApi);
      } catch {
        // Keep host running
      }

      if (typeof rt.def.onControlPanel === 'function') {
        try {
          rt.def.onControlPanel(rt.customPanel, rt.publicApi);
        } catch {
          // Keep host running
        }
      }

      rt.readyResolved = true;
      rt.statusBanner.hidden = true;
      rt.lastFrameTime = nowMs();

      // Render initial frame so canvas is never blank even when opened paused
      this.#renderFrame(rt);
      this.#syncRuntimeUi(rt);

      if (!rt.effectivePaused) {
        this.#scheduleLoop(rt);
      }

      this.#emitter.emit('app:start', {
        winId: rt.winId,
        appId: rt.appId,
        restored,
        memoryBytes: rt.memory?.buffer?.byteLength || 0,
      });
      this.#emitMetrics();
      return true;
    } catch (err) {
      if (rt.destroyed) return false;
      rt.error = err;
      rt.statusBanner.hidden = false;
      rt.statusBanner.textContent = `WASM ERROR: ${err?.message || String(err)}`;
      rt.statusBanner.dataset.error = 'true';
      this.#syncRuntimeUi(rt);
      this.#emitMetrics();
      return false;
    }
  }

  #syncFramebufferDims(rt) {
    if (!rt.exports) return;
    const w =
      typeof rt.exports.xapp_get_framebuffer_width === 'function'
        ? rt.exports.xapp_get_framebuffer_width() | 0
        : rt.width;
    const h =
      typeof rt.exports.xapp_get_framebuffer_height === 'function'
        ? rt.exports.xapp_get_framebuffer_height() | 0
        : rt.height;
    if (w > 0 && h > 0 && (w !== rt.width || h !== rt.height || rt.canvas.width !== w || rt.canvas.height !== h)) {
      rt.width = w;
      rt.height = h;
      rt.canvas.width = w;
      rt.canvas.height = h;
      rt.imageData = null;
    }
  }

  #renderFrame(rt) {
    if (rt.destroyed || !rt.exports) return;
    if (typeof rt.exports.xapp_render === 'function') {
      rt.exports.xapp_render();
    }
    this.#syncFramebufferDims(rt);

    if (
      typeof rt.exports.xapp_get_framebuffer_ptr === 'function' &&
      rt.memory &&
      rt.canvasCtx
    ) {
      const ptr = rt.exports.xapp_get_framebuffer_ptr() >>> 0;
      const byteLen = rt.width * rt.height * 4;
      // Always read memory.buffer fresh in case WASM linear memory grew
      const buf = rt.memory.buffer;
      if (byteLen > 0 && ptr + byteLen <= buf.byteLength) {
        const pixels = new Uint8ClampedArray(buf, ptr, byteLen);
        if (typeof globalThis.ImageData === 'function') {
          if (!rt.imageData || rt.imageData.width !== rt.width || rt.imageData.height !== rt.height) {
            rt.imageData = new globalThis.ImageData(rt.width, rt.height);
          }
          rt.imageData.data.set(pixels);
          rt.canvasCtx.putImageData(rt.imageData, 0, 0);
        } else if (typeof rt.canvasCtx.createImageData === 'function') {
          const img = rt.canvasCtx.createImageData(rt.width, rt.height);
          img.data.set(pixels);
          rt.canvasCtx.putImageData(img, 0, 0);
        }
      }
    }

    try {
      rt.def.onRender?.(rt.publicApi);
    } catch {
      // Keep render loop resilient
    }
  }

  #scheduleLoop(rt) {
    if (
      rt.destroyed ||
      rt.effectivePaused ||
      rt.rafId !== null ||
      typeof globalThis.requestAnimationFrame !== 'function'
    ) {
      return;
    }
    const tick = () => {
      rt.rafId = null;
      if (rt.destroyed || rt.effectivePaused) return;

      const t = nowMs();
      const dtMs = clamp(t - rt.lastFrameTime, 0, 100);
      rt.lastFrameTime = t;

      rt.exports?.xapp_step?.(dtMs);
      try {
        rt.def.onStep?.(rt.publicApi, dtMs);
      } catch {
        // Keep step loop resilient
      }

      this.#renderFrame(rt);

      rt.fpsAccum += dtMs;
      rt.fpsFrames++;
      if (rt.fpsAccum >= 500) {
        rt.fps = Math.round((rt.fpsFrames * 1000) / rt.fpsAccum);
        rt.fpsAccum = 0;
        rt.fpsFrames = 0;
        this.#syncRuntimeUi(rt);
      }

      this.#scheduleLoop(rt);
    };
    rt.rafId = globalThis.requestAnimationFrame(tick);
  }

  #syncRuntimeUi(rt) {
    if (rt.destroyed) return;
    const paused = rt.effectivePaused;
    const statusLabel = rt.error
      ? 'ERROR'
      : !rt.readyResolved
        ? 'LOADING'
        : paused
          ? rt.autoPauseReasons.has('minimize')
            ? 'MINIMIZED'
            : 'PAUSED'
          : rt.isFullscreen
            ? 'FULLSCREEN'
            : 'RUNNING';

    rt.viewport.dataset.xappState = statusLabel.toLowerCase();
    rt.pauseOverlay.hidden = !paused || !rt.readyResolved;
    rt.pauseTitle.textContent = rt.manualPaused
      ? 'PAUSED'
      : rt.autoPauseReasons.has('minimize')
        ? 'MINIMIZED (PAUSED)'
        : rt.autoPauseReasons.has('workspace')
          ? 'INACTIVE WORKSPACE (PAUSED)'
          : 'PAUSED';

    rt.statStatus.textContent = `STATUS: ${statusLabel}`;
    rt.statMem.textContent = `MEM: ${formatBytesKB(rt.memory?.buffer?.byteLength || 0)}`;
    rt.statFps.textContent = `FPS: ${paused ? 0 : rt.fps}`;
    rt.statSaved.textContent = `SAVED: ${formatBytesKB(rt.lastSavedBytes)}`;
    rt.muteBtn.textContent = rt.muted ? 'AUDIO: OFF' : 'AUDIO: ON';
    rt.fsPauseBtn.textContent = paused ? 'RESUME' : 'PAUSE';

    const { pauseBtn, fsBtn } = rt.slotButtons;
    const doc = rt.viewport.ownerDocument || globalThis.document;
    if (pauseBtn && doc) {
      pauseBtn.replaceChildren(createIconEl(doc, paused ? 'play' : 'pause'));
      pauseBtn.title = paused ? 'Resume' : 'Pause';
      pauseBtn.setAttribute(
        'aria-label',
        `${paused ? 'Resume' : 'Pause'} ${rt.def.title}`
      );
      pauseBtn.setAttribute('aria-pressed', String(paused));
    }
    if (fsBtn && doc) {
      fsBtn.replaceChildren(
        createIconEl(doc, rt.isFullscreen ? 'exit-fullscreen' : 'fullscreen')
      );
      fsBtn.title = rt.isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen';
      fsBtn.setAttribute('aria-pressed', String(rt.isFullscreen));
    }
  }

  #teardownInstance(winId) {
    const rt = this.#instances.get(winId);
    if (!rt || rt.destroyed) return;

    // 1. Persist state BEFORE freeing WASM instance memory
    if (rt.readyResolved && rt.exports) {
      this.saveState(winId);
    }

    const appId = rt.appId;
    const freedBytes = rt.memory?.buffer?.byteLength || 0;

    // 2. Mark destroyed & exit fullscreen if currently active
    rt.destroyed = true;
    const doc = rt.viewport?.ownerDocument || globalThis.document;
    if (
      rt.isFullscreen &&
      rt.fullscreenMode === 'native' &&
      doc &&
      doc.fullscreenElement === rt.viewport &&
      typeof doc.exitFullscreen === 'function'
    ) {
      doc.exitFullscreen().catch(() => {});
    }

    // 3. Stop RAF loop, ResizeObserver, AbortController listeners
    if (rt.rafId !== null && typeof globalThis.cancelAnimationFrame === 'function') {
      globalThis.cancelAnimationFrame(rt.rafId);
      rt.rafId = null;
    }
    if (rt.resizeObserver) {
      try {
        rt.resizeObserver.disconnect();
      } catch {
        // Ignore disconnect error
      }
      rt.resizeObserver = null;
    }
    for (const off of rt.listenerTeardowns) {
      try {
        off();
      } catch {
        // Ignore teardown errors
      }
    }
    rt.listenerTeardowns.length = 0;

    // 4. Close AudioContext
    if (rt.audioCtx) {
      try {
        rt.audioCtx.close?.();
      } catch {
        // Ignore close error
      }
      rt.audioCtx = null;
    }

    // 5. Release canvas backing store & drop all WASM memory/instance references
    if (rt.canvas) {
      rt.canvas.width = 0;
      rt.canvas.height = 0;
    }
    rt.imageData = null;
    rt.canvasCtx = null;
    rt.exports = null;
    rt.memory = null;
    rt.instance = null;

    this.#instances.delete(winId);
    if (this.#appToWin.get(appId) === winId) {
      this.#appToWin.delete(appId);
    }
    this.#freedInstancesCount++;

    this.#emitter.emit('app:close', {
      winId,
      appId,
      freedBytes,
      savedBytes: rt.lastSavedBytes,
      freedInstancesCount: this.#freedInstancesCount,
    });
    this.#emitMetrics();
  }
}

/**
 * Convenience factory mirroring createDesktop() from xwmjs.
 * @param {import('./xwm.js').XWindowManager} wm
 * @param {object} [options]
 * @returns {XAppHost}
 */
export function createAppHost(wm, options = {}) {
  return new XAppHost(wm, options);
}

export default XAppHost;
