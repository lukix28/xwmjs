import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import {
  XWindowManager,
  createDesktop,
  XWM_VERSION,
  STORAGE_VERSION,
  XWM_DESIGNS,
  XWM_THEMES,
  SYSTEM_APP_IDS,
} from '../xwm.js';
import { installDomGlobals, createMemoryStorage } from './dom-harness.js';

const ROOT_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..'
);

function createMountedDesktop(opts = {}) {
  const env = installDomGlobals(opts.viewport);
  const target = opts.target ?? env.document.body;
  const wm = createDesktop(target, {
    saveDebounceMs: 0,
    ...opts.desktopOpts,
  });
  const { workspace } = wm.getElements();
  workspace._setMockRect(
    opts.workspaceWidth ?? 1000,
    opts.workspaceHeight ?? 700
  );
  return { env, wm };
}

test('createDesktop / XWindowManager.mount creates zero-boilerplate shell cleanly', () => {
  const { env, wm } = createMountedDesktop({
    desktopOpts: {
      theme: 'light',
      panelPosition: 'top',
      trayBadges: [{ label: 'REDIS', telemetryKey: 'redis', initialValue: '0ms' }],
      trayActions: [{ label: 'TILE', onClick: () => wm.tileWindows() }],
    },
  });

  try {
    assert.equal(XWM_VERSION, '2.0.0');
    assert.equal(STORAGE_VERSION, 1);

    const els = wm.getElements();
    assert.equal(els.root.dataset.xwmTheme, 'light');
    assert.equal(els.root.dataset.xwmPanelPos, 'top');
    assert.equal('xwmFullscreen' in els.root.dataset, true);
    assert.equal(els.workspace.tagName, 'MAIN');
    assert.equal(els.announcer.getAttribute('aria-live'), 'polite');
    assert.equal(
      els.root.querySelector('[data-xwm-telemetry="redis"]').textContent,
      '0ms'
    );

    // Mounted inside sub-container should NOT lock fullscreen or duplicate <main>
    const sub = env.document.createElement('section');
    env.document.body.appendChild(sub);
    const embedded = XWindowManager.mount(sub, { storage: null });
    const subEls = embedded.getElements();
    assert.equal('xwmFullscreen' in subEls.root.dataset, false);
    assert.notEqual(subEls.workspace.tagName, 'MAIN');
    assert.equal(subEls.workspace.getAttribute('role'), 'region');

    embedded.destroy({ removeDom: true });
    assert.equal(sub.childElementCount, 0);
  } finally {
    wm.destroy();
    env.cleanup();
  }
});

test('Bring-Your-Own-DOM constructor compatibility and validation', () => {
  const env = installDomGlobals();
  try {
    assert.throws(
      () => new XWindowManager({}),
      /requires a workspace element/i
    );

    const doc = env.document;
    const root = doc.createElement('div');
    root.id = 'xwm-root';
    const workspace = doc.createElement('main');
    workspace._setMockRect(1200, 760);
    const startMenu = doc.createElement('div');
    startMenu.hidden = true;
    const panel = doc.createElement('footer');
    panel.id = 'xwm-panel';
    const startBtn = doc.createElement('button');
    const taskbar = doc.createElement('div');
    const tray = doc.createElement('div');
    tray.id = 'xwm-tray';

    panel.append(startBtn, taskbar, tray);
    root.append(workspace, startMenu, panel);
    doc.body.appendChild(root);

    const wm = new XWindowManager({
      root,
      workspace,
      taskbar,
      startBtn,
      startMenu,
      storage: createMemoryStorage(),
    });

    assert.equal(root.classList.contains('xwm-root'), true);
    assert.equal('xwmFullscreen' in root.dataset, true);
    assert.equal(panel.classList.contains('xwm-panel'), true);
    assert.equal(tray.classList.contains('xwm-tray'), true);

    wm.registerApp({
      id: 'fleet',
      title: 'Fleet',
      defaultRect: { x: 20, y: 20, w: 500, h: 300 },
    });
    const win = wm.open('fleet');
    assert.equal(win.winId, 'fleet');
    assert.equal(win.el.getAttribute('role'), 'dialog');

    wm.destroy();
  } finally {
    env.cleanup();
  }
});

test('app registration, singleton focus/restore, and monotonic non-singleton IDs', () => {
  const { env, wm } = createMountedDesktop();
  try {
    assert.throws(() => wm.open('missing'), /Unknown XWM app/);

    const chained = wm
      .registerApp({
        id: 'single',
        title: 'Single',
        defaultRect: { x: 10, y: 10, w: 300, h: 200 },
      })
      .registerApp({
        id: 'multi',
        title: 'Multi',
        singleton: false,
        defaultRect: { x: 10, y: 10, w: 300, h: 200 },
      });
    assert.equal(chained, wm);
    assert.equal(wm.getApps({ includeSystem: false }).length, 2);
    assert.equal(wm.getApps().length, 4); // 2 user apps + 2 default system apps

    const s1 = wm.open('single');
    s1.minimize();
    assert.equal(s1.state.mode, 'minimized');
    const s2 = wm.open('single');
    assert.equal(s2.winId, s1.winId);
    assert.equal(s1.state.mode, 'normal');

    const m1 = wm.open('multi');
    const m2 = wm.open('multi');
    const m3 = wm.open('multi');
    assert.notEqual(m1.winId, m2.winId);
    assert.notEqual(m2.winId, m3.winId);
    assert.equal(wm.getSnapshot().windows.length, 4);

    assert.equal(wm.unregisterApp('multi', { closeOpen: true }), true);
    assert.equal(wm.getSnapshot().windows.length, 1);
    assert.equal(wm.unregisterApp('missing'), false);
  } finally {
    wm.destroy();
    env.cleanup();
  }
});

test('O(1) focus switching preserves taskbar pills and renormalizes z-index stack', () => {
  const { env, wm } = createMountedDesktop();
  try {
    wm.registerApp({ id: 'a', title: 'Alpha' }).registerApp({
      id: 'b',
      title: 'Beta',
    });

    const a = wm.open('a');
    const b = wm.open('b');
    const { taskbar } = wm.getElements();
    const pillA = taskbar.querySelector('[data-xwm-task="a"]');
    const pillB = taskbar.querySelector('[data-xwm-task="b"]');

    const events = [];
    wm.on('window:blur', (e) => events.push(['blur', e.detail.winId]));
    wm.on('window:focus', (e) => events.push(['focus', e.detail.winId]));

    wm.focus('a');
    assert.equal(taskbar.querySelector('[data-xwm-task="a"]'), pillA);
    assert.equal(taskbar.querySelector('[data-xwm-task="b"]'), pillB);
    assert.equal(a.el.classList.contains('is-focused'), true);
    assert.equal(b.el.classList.contains('is-focused'), false);
    assert.equal(pillA.classList.contains('is-active'), true);
    assert.equal(pillB.classList.contains('is-active'), false);
    assert.deepEqual(events, [
      ['blur', 'b'],
      ['focus', 'a'],
    ]);

    wm.setTitle('a', 'Alpha Updated');
    assert.equal(taskbar.querySelector('[data-xwm-task="a"]'), pillA);
    assert.equal(pillA.textContent, 'Alpha Updated');

    // Trigger z-index renormalization (> 1000)
    for (let i = 0; i < 1010; i++) {
      wm.focus(i % 2 === 0 ? 'b' : 'a');
    }
    assert.ok(a.state.zIndex < 50 && b.state.zIndex < 50);
  } finally {
    wm.destroy();
    env.cleanup();
  }
});

test('zero-drift layout persistence, custom storage, serializeState, and fallback', () => {
  const storage = createMemoryStorage();
  const env1 = installDomGlobals();
  const wm1 = createDesktop(env1.document.body, {
    storage,
    storageKey: 'persist_test',
    saveDebounceMs: 0,
  });

  try {
    wm1.getElements().workspace._setMockRect(1200, 800);
    wm1.registerApp({
      id: 'cfg',
      title: 'Config',
      serializeState: (body) => ({ note: body.dataset.note || 'empty' }),
      onMount(body, ctx) {
        body.dataset.note = ctx.savedState?.note ?? 'default';
      },
    });

    const w1 = wm1.open('cfg', { x: 145, y: 92, w: 420, h: 310 });
    w1.body.dataset.note = 'persisted-value';
    wm1.saveLayout({ immediate: true });
    wm1.destroy();
  } finally {
    env1.cleanup();
  }

  // Reopen in fresh manager with same storage and assert zero coordinate drift
  const env2 = installDomGlobals();
  const wm2 = createDesktop(env2.document.body, {
    storage,
    storageKey: 'persist_test',
    saveDebounceMs: 0,
  });
  try {
    wm2.getElements().workspace._setMockRect(1200, 800);
    let restoredState = null;
    wm2.registerApp({
      id: 'cfg',
      title: 'Config',
      onMount(_body, ctx) {
        restoredState = ctx.savedState;
      },
    });
    const ok = wm2.restoreLayout(['cfg']);
    assert.equal(ok, true);
    const rect = wm2.getRect('cfg');
    assert.deepEqual(rect, { x: 145, y: 92, w: 420, h: 310 });
    assert.deepEqual(restoredState, { note: 'persisted-value' });

    // Corrupted JSON falls back cleanly
    storage.setItem('persist_test', '{broken-json');
    const wm3 = createDesktop(env2.document.body, {
      storage,
      storageKey: 'persist_test',
      saveDebounceMs: 0,
    });
    wm3.registerApp({
      id: 'cfg',
      title: 'Config',
      defaultRect: { x: 25, y: 25, w: 320, h: 220 },
    });
    assert.equal(wm3.restoreLayout(['cfg']), false);
    assert.deepEqual(wm3.getRect('cfg'), { x: 25, y: 25, w: 320, h: 220 });
    wm3.destroy();
  } finally {
    wm2.destroy();
    env2.cleanup();
  }
});

test('pointer capture drag, lostpointercapture cleanup, and 8-direction resize clamping', () => {
  const { env, wm } = createMountedDesktop({
    workspaceWidth: 800,
    workspaceHeight: 600,
  });

  try {
    const resizes = [];
    wm.registerApp({
      id: 'box',
      title: 'Box',
      defaultRect: { x: 100, y: 100, w: 300, h: 200 },
      minWidth: 260,
      minHeight: 160,
      maxWidth: 500,
      maxHeight: 400,
      onResize: (_body, m) => resizes.push(m),
    });

    const win = wm.open('box');
    const { workspace } = wm.getElements();

    // Pointer drag with threshold + RAF + clamping + lostpointercapture
    win.header.dispatchEvent(
      new env.MockEvent('pointerdown', {
        bubbles: true,
        button: 0,
        pointerId: 7,
        clientX: 150,
        clientY: 110,
      })
    );
    assert.equal(win.header.hasPointerCapture(7), true);

    // Move by >= 4px
    win.header.dispatchEvent(
      new env.MockEvent('pointermove', {
        pointerId: 7,
        buttons: 1,
        clientX: 1100,
        clientY: 900,
      })
    );
    assert.equal(win.el.classList.contains('is-dragging'), true);
    assert.equal(workspace.classList.contains('is-interacting'), true);

    env.flushRAF();
    assert.deepEqual(win.getRect(), { x: 500, y: 400, w: 300, h: 200 });

    env.losePointerCapture(win.header, 7);
    assert.equal(win.el.classList.contains('is-dragging'), false);
    assert.equal(workspace.classList.contains('is-interacting'), false);

    // North-west resize checks opposite edge pinning + maxWidth clamp
    const nw = win.el.querySelector('[data-xwm-resize="nw"]');
    nw.dispatchEvent(
      new env.MockEvent('pointerdown', {
        bubbles: true,
        button: 0,
        pointerId: 9,
        clientX: 500,
        clientY: 400,
      })
    );
    nw.dispatchEvent(
      new env.MockEvent('pointermove', {
        pointerId: 9,
        buttons: 1,
        clientX: 100,
        clientY: 100,
      })
    );
    env.flushRAF();
    // Original right edge was 500 + 300 = 800; maxWidth=500 -> x=300, w=500
    // Original bottom edge was 400 + 200 = 600; maxHeight=400 -> y=200, h=400
    assert.deepEqual(win.getRect(), { x: 300, y: 200, w: 500, h: 400 });
    assert.ok(resizes.length >= 1);

    // ev.buttons === 0 fallback cleans up safely
    nw.dispatchEvent(
      new env.MockEvent('pointermove', {
        pointerId: 9,
        buttons: 0,
        clientX: 250,
        clientY: 250,
      })
    );
    assert.equal(win.el.classList.contains('is-resizing'), false);
    assert.equal(workspace.classList.contains('is-interacting'), false);
  } finally {
    wm.destroy();
    env.cleanup();
  }
});

test('keyboard window movement, single-pointer dock menu, and aria-live announcer', () => {
  const { env, wm } = createMountedDesktop({
    workspaceWidth: 1000,
    workspaceHeight: 700,
  });

  try {
    wm.registerApp({
      id: 'kbd',
      title: 'Keyboard Pane',
      defaultRect: { x: 100, y: 100, w: 300, h: 200 },
    });
    const win = wm.open('kbd');
    const handle = win.el.querySelector('[data-xwm-act="move"]');
    const { announcer } = wm.getElements();

    handle.dispatchEvent(
      new env.MockEvent('keydown', { key: 'ArrowRight', cancelable: true })
    );
    assert.equal(win.getRect().x, 116);
    assert.match(announcer.textContent, /moved right/);

    handle.dispatchEvent(
      new env.MockEvent('keydown', {
        key: 'ArrowDown',
        shiftKey: true,
        cancelable: true,
      })
    );
    assert.equal(win.getRect().y, 148);

    handle.dispatchEvent(
      new env.MockEvent('keydown', {
        key: 'ArrowLeft',
        altKey: true,
        cancelable: true,
      })
    );
    assert.equal(win.getRect().x, 112);

    // Click drag handle without dragging opens dock menu
    handle.click();
    const menu = win.el.querySelector('[data-xwm-dock-menu="kbd"]');
    assert.ok(menu);
    const items = menu.querySelectorAll('.xwm-dock-item');
    assert.equal(items.length, 5);
    items[0].click(); // Dock Left
    assert.deepEqual(win.getRect(), { x: 0, y: 0, w: 500, h: 700 });
    assert.equal(win.el.querySelector('[data-xwm-dock-menu="kbd"]'), null);
  } finally {
    wm.destroy();
    env.cleanup();
  }
});

test('layouts: tileWindows (grid, horizontal, vertical), cascadeWindows, snapWindow', () => {
  const { env, wm } = createMountedDesktop({
    workspaceWidth: 1000,
    workspaceHeight: 600,
  });

  try {
    wm.registerApp({
      id: 'w',
      title: 'Pane',
      singleton: false,
      defaultRect: { x: 20, y: 20, w: 300, h: 200 },
    });
    const w1 = wm.open('w');
    const w2 = wm.open('w');

    wm.tileWindows('horizontal');
    assert.deepEqual(w1.getRect(), { x: 0, y: 0, w: 500, h: 600 });
    assert.deepEqual(w2.getRect(), { x: 500, y: 0, w: 500, h: 600 });

    wm.tileWindows('vertical');
    assert.deepEqual(w1.getRect(), { x: 0, y: 0, w: 1000, h: 300 });
    assert.deepEqual(w2.getRect(), { x: 0, y: 300, w: 1000, h: 300 });

    wm.snapWindow(w1.winId, 'bottom-right');
    assert.deepEqual(w1.getRect(), { x: 500, y: 300, w: 500, h: 300 });

    wm.cascadeWindows(30);
    assert.equal(w1.getRect().x, 16);
    assert.equal(w2.getRect().x, 46);

    wm.minimizeAll();
    assert.equal(w1.state.mode, 'minimized');
    assert.equal(w2.state.mode, 'minimized');
  } finally {
    wm.destroy();
    env.cleanup();
  }
});

test('telemetry deduplication, late-join hydration, batch push, and auto-unbind on close', () => {
  const { env, wm } = createMountedDesktop();
  try {
    wm.pushTelemetry('rtt', '2.5ms');
    assert.equal(wm.getTelemetry('rtt'), '2.5ms');

    let mountEl = null;
    wm.registerApp({
      id: 'tel',
      title: 'Telemetry',
      onMount(body, ctx) {
        mountEl = env.document.createElement('span');
        body.appendChild(mountEl);
        ctx.bindTelemetry('rtt', mountEl, { format: (v) => `RTT=${v}` });
      },
    });

    const win = wm.open('tel');
    // Late-join hydration from cache
    assert.equal(mountEl.textContent, 'RTT=2.5ms');

    // Deduplication: pushing same value avoids mutating DOM textContent
    let writes = 0;
    const origDesc = Object.getOwnPropertyDescriptor(
      Object.getPrototypeOf(Object.getPrototypeOf(mountEl)),
      'textContent'
    );
    Object.defineProperty(mountEl, 'textContent', {
      configurable: true,
      get: () => origDesc.get.call(mountEl),
      set: (val) => {
        writes += 1;
        origDesc.set.call(mountEl, val);
      },
    });

    wm.pushTelemetry('rtt', '2.5ms');
    assert.equal(writes, 0);

    wm.pushTelemetryBatch({ rtt: '3.1ms', cpu: '42%' });
    assert.equal(writes, 1);
    assert.equal(mountEl.textContent, 'RTT=3.1ms');

    // Closing window automatically unbinds ctx.bindTelemetry
    win.close();
    wm.pushTelemetry('rtt', '9.9ms');
    assert.equal(writes, 1);
    assert.equal(mountEl.textContent, 'RTT=3.1ms');
  } finally {
    wm.destroy();
    env.cleanup();
  }
});

test('cancelable close hooks, ctx.signal abort, and destroy teardown', () => {
  const { env, wm } = createMountedDesktop();
  try {
    let allowClose = false;
    let signalAborted = false;
    let destroyed = false;

    wm.registerApp({
      id: 'guarded',
      title: 'Guarded',
      onMount(_body, ctx) {
        ctx.signal.addEventListener('abort', () => {
          signalAborted = true;
        });
        ctx.onBeforeClose(() => allowClose);
        ctx.onDestroy(() => {
          destroyed = true;
        });
      },
    });

    const win = wm.open('guarded');
    assert.equal(win.close(), false);
    assert.equal(signalAborted, false);

    // Event-level cancellation
    allowClose = true;
    const off = wm.on('window:beforeclose', (e) => e.preventDefault());
    assert.equal(win.close(), false);
    off();

    assert.equal(win.close(), true);
    assert.equal(signalAborted, true);
    assert.equal(destroyed, true);

    assert.ok(env.getObserverCount() >= 1);
    wm.destroy({ removeDom: true });
    assert.equal(env.getObserverCount(), 0);
    assert.throws(() => wm.open('guarded'), /destroyed/);
  } finally {
    env.cleanup();
  }
});

test('security: zero unsafe HTML sinks in xwm.js and safe text rendering for XSS payloads', () => {
  const source = fs.readFileSync(path.join(ROOT_DIR, 'xwm.js'), 'utf8');
  assert.equal(
    /\.innerHTML\b|\.outerHTML\b|document\.write\s*\(|\beval\s*\(/.test(source),
    false,
    'xwm.js must not contain innerHTML, outerHTML, document.write, or eval'
  );

  const { env, wm } = createMountedDesktop();
  try {
    const payload = '<img src=x onerror=alert(1)>';
    wm.registerApp({
      id: 'xss',
      title: payload,
      category: '<script>',
    });
    const win = wm.open('xss');
    assert.equal(win.titleEl.textContent, payload);
    assert.equal(win.el.querySelectorAll('img').length, 0);
    assert.equal(
      wm.getElements().startMenu.querySelectorAll('script').length,
      0
    );
  } finally {
    wm.destroy();
    env.cleanup();
  }
});

test('all 8 designs operate orthogonally to dark/light/high-contrast and persist prefs', () => {
  const storage = createMemoryStorage();
  const env = installDomGlobals();
  const wm = createDesktop(env.document.body, {
    storage,
    storageKey: 'design_prefs_test',
    saveDebounceMs: 0,
  });

  try {
    assert.deepEqual(wm.getAvailableDesigns(), [...XWM_DESIGNS]);
    assert.deepEqual(wm.getAvailableThemes(), [...XWM_THEMES]);
    assert.equal(wm.getDesign(), 'industrial');
    assert.equal(wm.getTheme(), 'dark');

    const changes = [];
    wm.on('design:change', (e) => changes.push(e.detail.design));

    for (const design of XWM_DESIGNS) {
      wm.setDesign(design);
      assert.equal(wm.getDesign(), design);
      assert.equal(wm.getElements().root.dataset.xwmDesign, design);
    }
    assert.equal(changes.length, XWM_DESIGNS.length);
    assert.throws(() => wm.setDesign('nonexistent'), /Invalid design/);

    wm.setDesign('nyancat');
    wm.setTheme('high-contrast');
    wm.setPanelPosition('top');
    assert.equal(wm.getSnapshot().design, 'nyancat');
    assert.equal(wm.getSnapshot().theme, 'high-contrast');
    assert.equal(wm.getSnapshot().panelPosition, 'top');
    wm.destroy();

    // Fresh instance with same storage restores saved design/theme/panelPosition
    const wm2 = createDesktop(env.document.body, {
      storage,
      storageKey: 'design_prefs_test',
      saveDebounceMs: 0,
    });
    assert.equal(wm2.getDesign(), 'nyancat');
    assert.equal(wm2.getTheme(), 'high-contrast');
    assert.equal(wm2.getPanelPosition(), 'top');
    wm2.destroy();
  } finally {
    env.cleanup();
  }
});

test('default Start Menu system entries (Settings & Application Manager) + systemApps opt-out', () => {
  const { env, wm } = createMountedDesktop();
  try {
    const { startMenu } = wm.getElements();
    const sysSection = startMenu.querySelector('[data-xwm-start-system]');
    assert.ok(sysSection);
    assert.ok(
      sysSection.querySelector(`[data-xwm-start-app="${SYSTEM_APP_IDS.SETTINGS}"]`)
    );
    assert.ok(
      sysSection.querySelector(`[data-xwm-start-app="${SYSTEM_APP_IDS.APP_MANAGER}"]`)
    );

    // Open Settings and interact with design & theme controls
    const settingsWin = wm.open(SYSTEM_APP_IDS.SETTINGS);
    const macBtn = settingsWin.body.querySelector('[data-xwm-design-choice="macos"]');
    const lightBtn = settingsWin.body.querySelector('[data-xwm-theme-choice="light"]');
    assert.ok(macBtn);
    assert.ok(lightBtn);
    macBtn.click();
    lightBtn.click();
    assert.equal(wm.getDesign(), 'macos');
    assert.equal(wm.getTheme(), 'light');

    // Opt-out via systemApps: false
    const sub = env.document.createElement('div');
    env.document.body.appendChild(sub);
    const bare = createDesktop(sub, { storage: null, systemApps: false });
    assert.equal(bare.getApps().length, 0);
    assert.equal(
      bare.getElements().startMenu.querySelector('[data-xwm-start-system]'),
      null
    );
    bare.destroy({ removeDom: true });
  } finally {
    wm.destroy();
    env.cleanup();
  }
});

test('app icon sanitization and Application Manager addWebApp / removeWebApp with metadata proxy', async () => {
  const storage = createMemoryStorage();
  const env = installDomGlobals();
  const origFetch = globalThis.fetch;

  globalThis.fetch = async (url) => {
    assert.match(String(url), /\/__xwm_proxy\/meta\?url=/);
    return {
      ok: true,
      async json() {
        return {
          url: 'https://example.org/',
          finalUrl: 'https://example.org/',
          title: 'Example Remote Site',
          faviconUrl: 'https://example.org/icon.svg',
          proxiedFaviconUrl:
            '/__xwm_proxy/raw?url=https%3A%2F%2Fexample.org%2Ficon.svg',
        };
      },
    };
  };

  const wm = createDesktop(env.document.body, {
    storage,
    storageKey: 'webapp_test',
    proxyUrl: '/__xwm_proxy',
    saveDebounceMs: 0,
  });

  try {
    // Unsafe javascript: icon URL is rejected
    wm.registerApp({
      id: 'unsafe-icon',
      title: 'Unsafe Icon',
      icon: 'javascript:alert(1)',
    });
    const unsafeSummary = wm.getApps().find((a) => a.id === 'unsafe-icon');
    assert.equal(unsafeSummary.icon, null);

    // Add web app with omitted title -> auto-resolves title + proxied favicon
    const added = await wm.addWebApp({
      url: 'example.org',
      open: true,
    });
    assert.equal(added.title, 'Example Remote Site');
    assert.equal(
      added.icon,
      '/__xwm_proxy/raw?url=https%3A%2F%2Fexample.org%2Ficon.svg'
    );
    assert.equal(added.useProxy, true);

    const webWin = wm.getWindow(added.id);
    assert.ok(webWin);
    const iframe = webWin.body.querySelector('iframe.xwm-web-frame');
    assert.ok(iframe);
    assert.equal(iframe.getAttribute('title'), 'Example Remote Site');
    assert.equal(
      iframe.getAttribute('src'),
      '/__xwm_proxy/frame?url=https%3A%2F%2Fexample.org%2F'
    );
    assert.ok(webWin.header.querySelector('img.xwm-app-icon'));

    // Fresh instance restores persisted web apps automatically
    wm.destroy();
    const wm2 = createDesktop(env.document.body, {
      storage,
      storageKey: 'webapp_test',
      proxyUrl: '/__xwm_proxy',
      saveDebounceMs: 0,
    });
    assert.equal(wm2.getWebApps().length, 1);
    assert.equal(wm2.getWebApps()[0].title, 'Example Remote Site');

    // Removing web app cleans registry and storage
    assert.equal(wm2.removeWebApp(added.id), true);
    assert.equal(wm2.getWebApps().length, 0);
    wm2.destroy();
  } finally {
    globalThis.fetch = origFetch;
    env.cleanup();
  }
});

test('informational tray clock/date and icon-triggered window-sorting & reset menu', () => {
  const { env, wm } = createMountedDesktop({
    workspaceWidth: 1000,
    workspaceHeight: 600,
    desktopOpts: {
      defaultApps: ['a', 'b'],
    },
  });

  try {
    const els = wm.getElements();
    assert.ok(els.clock);
    assert.match(
      els.clock.querySelector('[data-xwm-clock-time]').textContent,
      /^\d{2}:\d{2}$/
    );
    assert.match(
      els.clock.querySelector('[data-xwm-clock-date]').textContent,
      /^\d{4}-\d{2}-\d{2}$/
    );

    wm.registerApp({
      id: 'a',
      title: 'Alpha',
      defaultRect: { x: 20, y: 20, w: 300, h: 200 },
    }).registerApp({
      id: 'b',
      title: 'Beta',
      defaultRect: { x: 40, y: 40, w: 300, h: 200 },
    });
    const winA = wm.open('a');
    const winB = wm.open('b');

    assert.ok(els.trayMenuBtn);
    assert.ok(els.trayMenu);
    assert.equal(els.trayMenu.hidden, true);

    // Open tray menu and trigger Tile Side-by-Side
    els.trayMenuBtn.click();
    assert.equal(els.trayMenu.hidden, false);
    assert.equal(els.trayMenuBtn.getAttribute('aria-expanded'), 'true');
    const tileHoriz = els.trayMenu.querySelector(
      '[data-xwm-menu-action="tile-horizontal"]'
    );
    assert.ok(tileHoriz);
    tileHoriz.click();
    assert.equal(els.trayMenu.hidden, true);
    assert.deepEqual(winA.getRect(), { x: 0, y: 0, w: 500, h: 600 });
    assert.deepEqual(winB.getRect(), { x: 500, y: 0, w: 500, h: 600 });

    // Close one window, then use Reset Layout from tray menu -> restores both defaultApps
    winB.close();
    assert.equal(wm.getSnapshot().windows.length, 1);
    els.trayMenuBtn.click();
    els.trayMenu.querySelector('[data-xwm-menu-action="reset-layout"]').click();
    assert.equal(wm.getSnapshot().windows.length, 2);

    // Escape closes tray menu and returns focus to button
    els.trayMenuBtn.click();
    els.trayMenu.dispatchEvent(
      new env.MockEvent('keydown', { key: 'Escape', cancelable: true })
    );
    assert.equal(els.trayMenu.hidden, true);
    assert.equal(env.document.activeElement, els.trayMenuBtn);

    // Opt-out check for showClock: false and showTrayMenu: false
    const sub = env.document.createElement('div');
    env.document.body.appendChild(sub);
    const bare = createDesktop(sub, {
      storage: null,
      showClock: false,
      showTrayMenu: false,
    });
    assert.equal(bare.getElements().clock, null);
    assert.equal(bare.getElements().trayMenuBtn, null);
    bare.destroy({ removeDom: true });
  } finally {
    wm.destroy();
    env.cleanup();
  }
});

test('custom context menu on desktop, window frames, taskbar pills, body pass-through, and Ctrl+Right-Click native bypass', () => {
  const { env, wm } = createMountedDesktop({
    workspaceWidth: 1000,
    workspaceHeight: 700,
    desktopOpts: {
      defaultApps: ['one'],
    },
  });

  try {
    wm.registerApp({
      id: 'one',
      title: 'Primary Window',
      defaultRect: { x: 80, y: 80, w: 360, h: 240 },
    });
    const win = wm.open('one');
    const els = wm.getElements();
    els.root._setMockRect(1000, 740);

    // 1. Right-click on desktop background opens desktop context menu
    const desktopEvt = new env.MockEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: 120,
      clientY: 140,
      ctrlKey: false,
    });
    els.workspace.dispatchEvent(desktopEvt);
    assert.equal(desktopEvt.defaultPrevented, true);
    const desktopMenu = els.root.querySelector('[data-xwm-context-menu]');
    assert.ok(desktopMenu);
    assert.equal(desktopMenu.dataset.xwmContextKind, 'desktop');
    desktopMenu.querySelector('[data-xwm-menu-action="toggle-theme"]').click();
    assert.equal(wm.getTheme(), 'light');
    assert.equal(els.root.querySelector('[data-xwm-context-menu]'), null);

    // 2. Right-click on window titlebar opens window context menu
    const frameEvt = new env.MockEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: 160,
      clientY: 95,
      ctrlKey: false,
    });
    win.header.dispatchEvent(frameEvt);
    assert.equal(frameEvt.defaultPrevented, true);
    const winMenu = els.root.querySelector('[data-xwm-context-menu]');
    assert.ok(winMenu);
    assert.equal(winMenu.dataset.xwmContextKind, 'window');
    assert.equal(winMenu.dataset.xwmContextWin, 'one');
    winMenu.querySelector('[data-xwm-menu-action="dock-left"]').click();
    assert.deepEqual(win.getRect(), { x: 0, y: 0, w: 500, h: 700 });

    // 3. Right-click on taskbar pill opens window context menu too
    const pill = els.taskbar.querySelector('[data-xwm-task="one"]');
    const pillEvt = new env.MockEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: 80,
      clientY: 710,
      ctrlKey: false,
    });
    pill.dispatchEvent(pillEvt);
    assert.equal(pillEvt.defaultPrevented, true);
    const pillMenu = els.root.querySelector('[data-xwm-context-menu]');
    assert.equal(pillMenu.dataset.xwmContextKind, 'window');
    pillMenu.querySelector('[data-xwm-menu-action="minimize"]').click();
    assert.equal(win.state.mode, 'minimized');
    win.restore();

    // 4. Right-click inside .xwm-body does NOT hijack native browser menu
    const bodyEvt = new env.MockEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: 150,
      clientY: 200,
      ctrlKey: false,
    });
    win.body.dispatchEvent(bodyEvt);
    assert.equal(bodyEvt.defaultPrevented, false);
    assert.equal(els.root.querySelector('[data-xwm-context-menu]'), null);

    // 5. Ctrl + Right-Click on desktop and titlebar opens native browser menu (defaultPrevented === false)
    wm.openContextMenu({ x: 50, y: 50, kind: 'desktop' });
    assert.ok(els.root.querySelector('[data-xwm-context-menu]'));

    const ctrlDesktopEvt = new env.MockEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: 120,
      clientY: 140,
      ctrlKey: true,
    });
    els.workspace.dispatchEvent(ctrlDesktopEvt);
    assert.equal(ctrlDesktopEvt.defaultPrevented, false);
    assert.equal(els.root.querySelector('[data-xwm-context-menu]'), null);

    const ctrlFrameEvt = new env.MockEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: 160,
      clientY: 95,
      ctrlKey: true,
    });
    win.header.dispatchEvent(ctrlFrameEvt);
    assert.equal(ctrlFrameEvt.defaultPrevented, false);
    assert.equal(els.root.querySelector('[data-xwm-context-menu]'), null);
  } finally {
    wm.destroy();
    env.cleanup();
  }
});

test('working desktop icons: auto-shortcuts, selection, dblclick launch, drag persistence, spatial nav & pinning', () => {
  const storage = createMemoryStorage();
  const env1 = installDomGlobals();
  const wm1 = createDesktop(env1.document.body, {
    storage,
    storageKey: 'desktop_icons_test',
    saveDebounceMs: 0,
  });

  try {
    const els = wm1.getElements();
    els.workspace._setMockRect(1000, 600);
    els.root._setMockRect(1000, 640);
    wm1.arrangeDesktopIcons('column');

    wm1
      .registerApp({
        id: 'app1',
        title: 'First Tool',
      })
      .registerApp({
        id: 'app2',
        title: 'Second Tool',
      })
      .registerApp({
        id: 'hidden-app',
        title: 'No Shortcut',
        desktopIcon: false,
      });

    // Only non-system user apps without desktopIcon:false show by default
    const icon1 = els.desktopIcons.querySelector('[data-xwm-desktop-icon="app1"]');
    const icon2 = els.desktopIcons.querySelector('[data-xwm-desktop-icon="app2"]');
    const hiddenEl = els.desktopIcons.querySelector('[data-xwm-desktop-icon="hidden-app"]');
    const settingsIcon = els.desktopIcons.querySelector(
      `[data-xwm-desktop-icon="${SYSTEM_APP_IDS.SETTINGS}"]`
    );
    assert.ok(icon1);
    assert.ok(icon2);
    assert.equal(hiddenEl, null);
    assert.equal(settingsIcon, null);
    assert.equal(icon1.querySelector('img').getAttribute('src').startsWith('data:image/svg+xml'), true);

    // Double-click launches window
    icon1.dispatchEvent(new env1.MockEvent('dblclick', { bubbles: true }));
    assert.ok(wm1.getWindow('app1'));

    // Drag threshold < 5px selects without moving; >= 5px moves, rounds to 4px, clamps & persists
    icon1.dispatchEvent(
      new env1.MockEvent('pointerdown', {
        bubbles: true,
        button: 0,
        pointerId: 11,
        clientX: 20,
        clientY: 20,
      })
    );
    icon1.dispatchEvent(
      new env1.MockEvent('pointermove', {
        pointerId: 11,
        buttons: 1,
        clientX: 22,
        clientY: 21,
      })
    );
    env1.flushRAF();
    assert.equal(icon1.classList.contains('is-selected'), true);
    assert.equal(icon1.classList.contains('is-dragging'), false);

    icon1.dispatchEvent(
      new env1.MockEvent('pointermove', {
        pointerId: 11,
        buttons: 1,
        clientX: 245,
        clientY: 163,
      })
    );
    env1.flushRAF();
    assert.equal(icon1.classList.contains('is-dragging'), true);
    icon1.dispatchEvent(
      new env1.MockEvent('pointerup', {
        pointerId: 11,
        buttons: 0,
        clientX: 245,
        clientY: 163,
      })
    );
    assert.equal(icon1.classList.contains('is-dragging'), false);

    const movedEntry = wm1.getDesktopIcons().find((i) => i.appId === 'app1');
    assert.ok(movedEntry.x > 200);
    assert.equal(movedEntry.x % 4, 0);
    assert.equal(movedEntry.y % 4, 0);

    // Spatial keyboard navigation & Enter launch
    icon1._setMockRect(84, 84, movedEntry.x, movedEntry.y);
    icon2._setMockRect(84, 84, 16, 112);
    icon2.focus();
    icon2.dispatchEvent(
      new env1.MockEvent('keydown', {
        key: 'ArrowRight',
        bubbles: true,
        cancelable: true,
      })
    );
    assert.equal(env1.document.activeElement?.dataset?.xwmDesktopIcon, 'app1');

    // Alt + Arrow nudges icon position via keyboard
    const beforeNudgeX = movedEntry.x;
    icon1.dispatchEvent(
      new env1.MockEvent('keydown', {
        key: 'ArrowRight',
        altKey: true,
        bubbles: true,
        cancelable: true,
      })
    );
    const afterNudge = wm1.getDesktopIcons().find((i) => i.appId === 'app1');
    assert.equal(afterNudge.x, beforeNudgeX + 16);

    // Pin Settings via right-click on Start Menu item & verify icon context menu + Ctrl+Right-Click bypass
    const startSettingsItem = els.startMenu.querySelector(
      `[data-xwm-start-app="${SYSTEM_APP_IDS.SETTINGS}"]`
    );
    const startCtxEvt = new env1.MockEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: 40,
      clientY: 300,
    });
    startSettingsItem.dispatchEvent(startCtxEvt);
    assert.equal(startCtxEvt.defaultPrevented, true);
    const pinMenu = els.root.querySelector('[data-xwm-context-menu]');
    assert.equal(pinMenu.dataset.xwmContextKind, 'icon');
    pinMenu.querySelector('[data-xwm-menu-action="icon-pin-toggle"]').click();
    assert.ok(
      els.desktopIcons.querySelector(
        `[data-xwm-desktop-icon="${SYSTEM_APP_IDS.SETTINGS}"]`
      )
    );

    const freshIcon1 = els.desktopIcons.querySelector('[data-xwm-desktop-icon="app1"]');
    const ctrlIconEvt = new env1.MockEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      ctrlKey: true,
      clientX: 200,
      clientY: 200,
    });
    freshIcon1.dispatchEvent(ctrlIconEvt);
    assert.equal(ctrlIconEvt.defaultPrevented, false);

    // Visibility toggle + Arrange Icons
    wm1.setDesktopIconsVisible(false);
    assert.equal(els.desktopIcons.hidden, true);
    wm1.setDesktopIconsVisible(true);
    assert.equal(els.desktopIcons.hidden, false);

    const savedX = afterNudge.x;
    const savedY = afterNudge.y;
    wm1.destroy();

    // Fresh instance restores icon coordinates & pinned Settings icon
    const env2 = installDomGlobals();
    const wm2 = createDesktop(env2.document.body, {
      storage,
      storageKey: 'desktop_icons_test',
      saveDebounceMs: 0,
    });
    wm2.getElements().workspace._setMockRect(1000, 600);
    wm2.registerApp({ id: 'app1', title: 'First Tool' });
    wm2.registerApp({ id: 'app2', title: 'Second Tool' });
    const restoredApp1 = wm2.getDesktopIcons().find((i) => i.appId === 'app1');
    assert.equal(restoredApp1.x, savedX);
    assert.equal(restoredApp1.y, savedY);
    assert.equal(wm2.isDesktopIconPinned(SYSTEM_APP_IDS.SETTINGS), true);

    wm2.arrangeDesktopIcons('column');
    const arrangedApp1 = wm2.getDesktopIcons().find((i) => i.appId === 'app1');
    assert.equal(arrangedApp1.x, 16);

    wm2.destroy();
    env2.cleanup();
  } finally {
    env1.cleanup();
  }
});

test('custom desktop backgrounds: color + uploaded image data URI persistence, sanitization & Settings UI', () => {
  const storage = createMemoryStorage();
  const env1 = installDomGlobals();
  const sampleDataImg =
    'data:image/svg+xml,%3Csvg%20xmlns%3D%27http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%27%20viewBox%3D%270%200%204%204%27%3E%3Crect%20width%3D%274%27%20height%3D%274%27%20fill%3D%27%2310b981%27%2F%3E%3C%2Fsvg%3E';

  const wm1 = createDesktop(env1.document.body, {
    storage,
    storageKey: 'bg_persist_test',
    saveDebounceMs: 0,
  });

  try {
    const els = wm1.getElements();

    // Unsafe CSS color / image injection must be rejected
    assert.throws(
      () => wm1.setDesktopBackground({ color: 'red; background: url(evil)' }),
      /Invalid or unsafe background color/
    );
    assert.throws(
      () => wm1.setDesktopBackground({ image: 'javascript:alert(1)' }),
      /Invalid or unsafe background image/
    );

    // Valid custom color + image + fit applies cleanly
    const saveRes = wm1.setDesktopBackground({
      color: '#1e3a5f',
      image: sampleDataImg,
      fit: 'tile',
    });
    assert.equal(saveRes.ok, true);
    assert.equal('xwmHasBgColor' in els.root.dataset, true);
    assert.equal('xwmHasBgImage' in els.root.dataset, true);
    assert.equal(els.root.style.getPropertyValue('--xwm-custom-bg-color'), '#1e3a5f');
    assert.equal(els.root.style.getPropertyValue('--xwm-custom-bg-repeat'), 'repeat');
    assert.equal(els.root.style.getPropertyValue('--xwm-custom-bg-size'), 'auto');

    // Settings UI controls update and stay in sync
    const settingsWin = wm1.open(SYSTEM_APP_IDS.SETTINGS);
    const colorInput = settingsWin.body.querySelector('[data-xwm-bg-color-input]');
    const fitSelect = settingsWin.body.querySelector('[data-xwm-bg-fit]');
    assert.ok(colorInput);
    assert.ok(fitSelect);
    assert.equal(fitSelect.value, 'tile');
    fitSelect.value = 'contain';
    fitSelect.dispatchEvent(new env1.MockEvent('change', { bubbles: true }));
    assert.equal(wm1.getDesktopBackground().fit, 'contain');

    wm1.destroy();

    // Fresh instance restores color, image, and fit from storage
    const env2 = installDomGlobals();
    const wm2 = createDesktop(env2.document.body, {
      storage,
      storageKey: 'bg_persist_test',
      saveDebounceMs: 0,
    });
    const restoredBg = wm2.getDesktopBackground();
    assert.equal(restoredBg.color, '#1e3a5f');
    assert.equal(restoredBg.image, sampleDataImg);
    assert.equal(restoredBg.fit, 'contain');
    assert.equal(
      wm2.getElements().root.style.getPropertyValue('--xwm-custom-bg-color'),
      '#1e3a5f'
    );

    // Reset clears both storage and DOM attributes
    wm2.resetDesktopBackground();
    assert.deepEqual(wm2.getDesktopBackground(), {
      color: null,
      image: null,
      fit: 'cover',
    });
    assert.equal('xwmHasBgColor' in wm2.getElements().root.dataset, false);
    assert.equal('xwmHasBgImage' in wm2.getElements().root.dataset, false);
    assert.equal(storage.getItem('bg_persist_test:wallpaper'), null);

    wm2.destroy();
    env2.cleanup();
  } finally {
    env1.cleanup();
  }
});

test('layout persistence preserves empty desktop, remembered closed-app bounds, focus z-order, and clock on dock-menu close', () => {
  const storage = createMemoryStorage();
  const env1 = installDomGlobals();
  const wm1 = createDesktop(env1.document.body, {
    storage,
    storageKey: 'window_state_persist_test',
    saveDebounceMs: 0,
  });

  try {
    wm1.getElements().workspace._setMockRect(1200, 800);
    wm1
      .registerApp({
        id: 'alpha',
        title: 'Alpha',
        defaultRect: { x: 20, y: 20, w: 320, h: 220 },
      })
      .registerApp({
        id: 'beta',
        title: 'Beta',
        defaultRect: { x: 80, y: 80, w: 360, h: 240 },
      });

    wm1.restoreLayout(['alpha', 'beta']);
    const alpha = wm1.getWindow('alpha');
    const beta = wm1.getWindow('beta');
    assert.ok(alpha && beta);

    // Move & resize alpha, focus alpha above beta (z-order focus save), then verify across reload
    alpha.setRect({ x: 340, y: 150, w: 480, h: 310 });
    wm1.focus('beta');
    wm1.focus('alpha');
    wm1.destroy();

    const env2 = installDomGlobals();
    const wm2 = createDesktop(env2.document.body, {
      storage,
      storageKey: 'window_state_persist_test',
      saveDebounceMs: 0,
    });
    wm2.getElements().workspace._setMockRect(1200, 800);
    wm2
      .registerApp({
        id: 'alpha',
        title: 'Alpha',
        defaultRect: { x: 20, y: 20, w: 320, h: 220 },
      })
      .registerApp({
        id: 'beta',
        title: 'Beta',
        defaultRect: { x: 80, y: 80, w: 360, h: 240 },
      });

    assert.equal(wm2.restoreLayout(['alpha', 'beta']), true);
    assert.equal(wm2.getSnapshot().focusedId, 'alpha');
    assert.deepEqual(wm2.getRect('alpha'), { x: 340, y: 150, w: 480, h: 310 });

    // Open beta dock menu, close beta -> clock timer remains intact and desktop closes cleanly to empty
    const betaHandleBtn = wm2.getWindow('beta').el.querySelector('[data-xwm-act="move"]');
    betaHandleBtn.click();
    assert.ok(wm2.getWindow('beta').el.querySelector('[data-xwm-dock-menu="beta"]'));
    let timerCleared = false;
    const origClearInterval = globalThis.clearInterval;
    globalThis.clearInterval = (id) => {
      timerCleared = true;
      return origClearInterval(id);
    };
    try {
      wm2.close('beta');
      assert.equal(timerCleared, false, 'Closing a window with dock menu open must not clear clock interval');
    } finally {
      globalThis.clearInterval = origClearInterval;
    }

    // Close remaining window alpha -> empty desktop must persist across reload instead of reopening defaults!
    wm2.close('alpha');
    assert.equal(wm2.getSnapshot().windows.length, 0);
    wm2.destroy();

    const env3 = installDomGlobals();
    const wm3 = createDesktop(env3.document.body, {
      storage,
      storageKey: 'window_state_persist_test',
      saveDebounceMs: 0,
    });
    wm3.getElements().workspace._setMockRect(1200, 800);
    wm3
      .registerApp({
        id: 'alpha',
        title: 'Alpha',
        defaultRect: { x: 20, y: 20, w: 320, h: 220 },
      })
      .registerApp({
        id: 'beta',
        title: 'Beta',
        defaultRect: { x: 80, y: 80, w: 360, h: 240 },
      });

    assert.equal(wm3.restoreLayout(['alpha', 'beta']), true);
    assert.equal(wm3.getSnapshot().windows.length, 0);

    // Reopening previously closed alpha remembers its saved size & position!
    const reopenedAlpha = wm3.open('alpha');
    assert.deepEqual(reopenedAlpha.getRect(), { x: 340, y: 150, w: 480, h: 310 });

    // Reset layout clears remembered bounds and restores defaults cleanly
    wm3.resetLayout(['alpha', 'beta']);
    assert.equal(wm3.getSnapshot().windows.length, 2);
    assert.deepEqual(wm3.getRect('alpha'), { x: 20, y: 20, w: 320, h: 220 });

    wm3.destroy();
    env3.cleanup();
    env2.cleanup();
  } finally {
    env1.cleanup();
  }
});

test('V2 Module A: Window Atoms support defaultAtoms, Object.is deduplication, persistence, and snapshots', () => {
  const storage = createMemoryStorage();
  const { wm, env } = createMountedDesktop({
    desktopOpts: {
      storage,
      storageKey: 'v2_atoms_test',
      saveDebounceMs: 0,
    },
  });

  try {
    let mountedAtoms = null;
    wm.registerApp({
      id: 'atom-app',
      title: 'Atom App',
      defaultAtoms: {
        role: 'worker',
        _XWM_PERSIST_cluster: 'eu-1',
      },
      onMount(_body, ctx) {
        mountedAtoms = ctx.getAtoms();
      },
    });

    const events = [];
    wm.on('window:atom', (ev) => events.push(ev.detail));

    const handle = wm.open('atom-app', {
      atoms: {
        role: 'override-worker',
        ephemeralNum: Number.NaN,
        pinnedKey: { region: 'west' },
      },
      persistedAtomKeys: ['pinnedKey'],
    });

    assert.equal(mountedAtoms.role, 'override-worker');
    assert.equal(mountedAtoms._XWM_PERSIST_cluster, 'eu-1');
    assert.equal(handle.hasAtom('pinnedKey'), true);
    assert.equal(events.length, 0);

    // Object.is deduplication (including NaN === NaN under Object.is)
    assert.equal(handle.setAtom('ephemeralNum', Number.NaN), false);
    assert.equal(events.length, 0);

    // Update atom and trigger window:atom event
    assert.equal(wm.setAtom(handle.winId, 'ephemeralTag', 'v1'), true);
    assert.equal(events.length, 1);
    assert.deepEqual(events[0], {
      winId: handle.winId,
      appId: 'atom-app',
      key: 'ephemeralTag',
      value: 'v1',
      prevValue: undefined,
      deleted: false,
    });

    // Deduplicate identical update
    assert.equal(wm.setAtom(handle.winId, 'ephemeralTag', 'v1'), false);
    assert.equal(events.length, 1);

    // Changing persist flag triggers event and persistence
    assert.equal(
      wm.setAtom(handle.winId, 'customSaved', { ok: true }, { persist: true }),
      true
    );
    assert.equal(wm.getAtom(handle.winId, 'customSaved').ok, true);

    // Export omits transient atoms, keeps _XWM_PERSIST_* and { persist: true }
    const exported = wm.exportLayout();
    assert.equal(exported.windows[0].atoms._XWM_PERSIST_cluster, 'eu-1');
    assert.deepEqual(exported.windows[0].atoms.pinnedKey, { region: 'west' });
    assert.deepEqual(exported.windows[0].atoms.customSaved, { ok: true });
    assert.equal('ephemeralTag' in exported.windows[0].atoms, false);
    assert.equal('ephemeralNum' in exported.windows[0].atoms, false);

    // Snapshot includes all live atoms
    const snapWin = wm
      .getSnapshot()
      .windows.find((w) => w.id === handle.winId);
    assert.equal(snapWin.atoms.ephemeralTag, 'v1');
    assert.equal(snapWin.atoms._XWM_PERSIST_cluster, 'eu-1');

    // Delete atom emits deleted: true
    assert.equal(handle.deleteAtom('ephemeralTag'), true);
    assert.equal(handle.hasAtom('ephemeralTag'), false);
    assert.equal(handle.deleteAtom('ephemeralTag'), false);
    assert.equal(events[events.length - 1].deleted, true);
    assert.equal(events[events.length - 1].prevValue, 'v1');

    // Reload into fresh manager restores persisted atoms and re-exports them
    wm.saveLayout({ immediate: true });
    wm.destroy();

    const env2 = installDomGlobals();
    try {
      const wm2 = createDesktop(env2.document.body, {
        storage,
        storageKey: 'v2_atoms_test',
        saveDebounceMs: 0,
      });
      wm2.registerApp({ id: 'atom-app', title: 'Atom App' });
      assert.equal(wm2.restoreLayout(), true);
      const restored = wm2.getWindow('atom-app');
      assert.equal(restored.getAtom('_XWM_PERSIST_cluster'), 'eu-1');
      assert.deepEqual(restored.getAtom('pinnedKey'), { region: 'west' });
      assert.deepEqual(restored.getAtom('customSaved'), { ok: true });
      assert.equal(restored.hasAtom('ephemeralTag'), false);
      assert.deepEqual(wm2.exportLayout().windows[0].atoms.customSaved, {
        ok: true,
      });
      wm2.destroy();
    } finally {
      env2.cleanup();
    }
  } finally {
    env.cleanup();
  }
});

test('V2 Module B & C: Titlebar slots, drag suppression, replacement cleanup, and collapsible chrome drawer', () => {
  const { wm, env } = createMountedDesktop();

  try {
    let resizeCalls = 0;
    let bodyHeightEvents = 0;
    wm.registerApp({
      id: 'plugin-host',
      title: 'Plugin Host',
      defaultRect: { x: 40, y: 40, w: 460, h: 320 },
      onResize() {
        resizeCalls += 1;
      },
      onMount(_body, ctx) {
        ctx.onResize(() => {
          bodyHeightEvents += 1;
        });
      },
    });

    const handle = wm.open('plugin-host');
    const slotsContainer = handle.header.querySelector(
      `[data-xwm-titlebar-slots="${handle.winId}"]`
    );
    assert.ok(slotsContainer);
    assert.equal(handle.el.children[1]?.dataset?.xwmDrawer, handle.winId);
    assert.equal(handle.el.children[2]?.dataset?.xwmBody, handle.winId);
    assert.equal(handle.drawerEl.hidden, true);
    assert.equal(handle.isWindowDrawerOpen(), false);

    // Slot mounting, duplicate replacement cleanup, and drag suppression inside slot
    let cleanups = 0;
    const unmountA = handle.mountTitlebarSlot('status', (slotEl) => {
      const badge = env.document.createElement('span');
      badge.textContent = 'LIVE';
      slotEl.appendChild(badge);
      return () => {
        cleanups += 1;
      };
    });
    assert.equal(slotsContainer.children.length, 1);

    let slotClickSpan = null;
    handle.mountTitlebarSlot('status', (slotEl) => {
      slotClickSpan = env.document.createElement('span');
      slotClickSpan.textContent = 'V2';
      slotEl.appendChild(slotClickSpan);
      return () => {
        cleanups += 1;
      };
    });
    assert.equal(cleanups, 1);
    assert.equal(slotsContainer.children.length, 1);
    // Calling stale unmount from replaced slot is a safe no-op
    unmountA();
    assert.equal(cleanups, 1);

    // Pointerdown + move inside [data-xwm-slot] MUST NOT initiate drag
    slotClickSpan.dispatchEvent(
      new env.MockEvent('pointerdown', {
        button: 0,
        pointerId: 4,
        clientX: 100,
        clientY: 50,
      })
    );
    handle.header.dispatchEvent(
      new env.MockEvent('pointermove', {
        pointerId: 4,
        clientX: 250,
        clientY: 140,
      })
    );
    env.flushRAF();
    assert.deepEqual(handle.getRect(), { x: 40, y: 40, w: 460, h: 320 });

    // Double-click inside [data-xwm-slot] MUST NOT maximize
    slotClickSpan.dispatchEvent(new env.MockEvent('dblclick', { bubbles: true }));
    assert.equal(handle.state.mode, 'normal');

    // Module C: Empty drawer refuses to open
    const drawerEvents = [];
    wm.on('window:drawer', (ev) => drawerEvents.push(ev.detail));
    assert.equal(handle.toggleWindowDrawer(true), false);
    assert.equal(drawerEvents.length, 0);

    const drawerContent = env.document.createElement('div');
    drawerContent.textContent = 'Deploy Console';
    assert.equal(handle.setWindowDrawer(drawerContent, { open: true }), true);
    assert.equal(handle.isWindowDrawerOpen(), true);
    assert.equal(handle.drawerEl.hidden, false);
    assert.equal(resizeCalls, 1);
    assert.equal(bodyHeightEvents, 1);
    assert.equal(drawerEvents[0].open, true);
    assert.equal(wm.getSnapshot().windows[0].drawerOpen, true);

    assert.equal(handle.toggleWindowDrawer(), false);
    assert.equal(handle.isWindowDrawerOpen(), false);
    assert.equal(resizeCalls, 2);
    assert.equal(drawerEvents[1].open, false);

    assert.equal(handle.toggleWindowDrawer(true), true);
    assert.equal(handle.setWindowDrawer(null), false);
    assert.equal(handle.drawerEl.childNodes.length, 0);
    assert.equal(handle.drawerEl.hidden, true);
    assert.equal(resizeCalls, 4);

    // Closing window automatically runs slot cleanup
    wm.close(handle.winId);
    assert.equal(cleanups, 2);
    wm.destroy();
  } finally {
    env.cleanup();
  }
});

test('V2 Module D: Document PiP popOut, live telemetry & theme sync, pagehide auto-redock, close teardown, and getDisplays fallback', async () => {
  const { wm, env } = createMountedDesktop({
    desktopOpts: {
      theme: 'dark',
      design: 'industrial',
      showPopOutButton: true,
    },
  });

  try {
    // Graceful errors before PiP capability exists
    assert.equal(wm.canPopOut(), false);
    wm.registerApp({
      id: 'pip-app',
      title: 'Telemetry PiP',
      onMount(body, ctx) {
        const badge = env.document.createElement('strong');
        badge.id = 'live-rtt-badge';
        body.appendChild(badge);
        ctx.bindTelemetry('rtt', badge);
      },
    });
    wm.registerApp({
      id: 'pinned-host',
      title: 'No PiP',
      popOutable: false,
    });

    const handle = wm.open('pip-app');
    const locked = wm.open('pinned-host');
    assert.ok(handle.header.querySelector('[data-act="popout"]'));
    assert.equal(locked.header.querySelector('[data-act="popout"]'), null);

    await assert.rejects(() => handle.popOut(), /unavailable/i);

    // getDisplays() fallback path + permission rejection resilience
    globalThis.screen = {
      width: 1920,
      height: 1080,
      availWidth: 1920,
      availHeight: 1040,
      availLeft: 0,
      availTop: 0,
    };
    const fallbackDisplays = await wm.getDisplays();
    assert.equal(fallbackDisplays.length, 1);
    assert.equal(fallbackDisplays[0].width, 1920);
    assert.equal(fallbackDisplays[0].isPrimary, true);

    globalThis.getScreenDetails = async () => {
      throw new Error('Permission denied');
    };
    const deniedDisplays = await wm.getDisplays();
    assert.equal(deniedDisplays.length, 1);

    globalThis.getScreenDetails = async () => ({
      screens: [
        {
          label: 'Built-in',
          left: 0,
          top: 0,
          width: 1440,
          height: 900,
          isPrimary: true,
          isInternal: true,
          devicePixelRatio: 2,
        },
        {
          label: 'External 4K',
          left: 1440,
          top: 0,
          width: 3840,
          height: 2160,
          isPrimary: false,
          isInternal: false,
          devicePixelRatio: 1.5,
        },
      ],
    });
    const multiDisplays = await wm.getDisplays();
    assert.equal(multiDisplays.length, 2);
    assert.equal(multiDisplays[1].left, 1440);
    assert.equal(multiDisplays[1].devicePixelRatio, 1.5);

    // Enable PiP + add a stylesheet to host head to test mirroring without innerHTML
    const styleEl = env.document.createElement('style');
    styleEl.textContent = '.xwm-pip-test { color: red; }';
    env.document.head.appendChild(styleEl);

    const pipWindows = env.enableDocumentPiP();
    assert.equal(wm.canPopOut(), true);
    await assert.rejects(() => locked.popOut(), /does not allow pop-out/i);

    const lifecycle = [];
    wm.on('window:popout', (ev) => lifecycle.push(`popout:${ev.detail.winId}`));
    wm.on('window:redock', (ev) => lifecycle.push(`redock:${ev.detail.winId}`));

    const pipWin = await handle.popOut({ width: 420, height: 280 });
    assert.equal(pipWindows.length, 1);
    assert.equal(handle.isPoppedOut(), true);
    assert.equal(handle.el.dataset.poppedOut, 'true');
    assert.ok(
      handle.el.querySelector(`[data-xwm-popout-placeholder="${handle.winId}"]`)
    );
    assert.equal(
      handle.el.querySelector(`[data-xwm-body="${handle.winId}"]`),
      null
    );
    assert.ok(
      pipWin.document.querySelector(`[data-xwm-body="${handle.winId}"]`)
    );
    assert.equal(pipWin.document.head.querySelectorAll('style').length, 1);
    assert.equal(wm.getSnapshot().windows[0].poppedOut, true);

    // Calling popOut when already detached focuses existing PiP window
    await handle.popOut();
    assert.equal(pipWindows.length, 1);
    assert.equal(pipWin.focusedCount, 1);

    // Telemetry continues updating inside detached DOM
    wm.pushTelemetry('rtt', '3.7ms');
    const detachedBadge = pipWin.document.getElementById('live-rtt-badge');
    assert.equal(detachedBadge.textContent, '3.7ms');

    // Theme, design, and setTitle stay live-mirrored in PiP
    const pipRoot = pipWin.document.querySelector('.xwm-pip-root');
    wm.setTheme('light');
    wm.setDesign('macos');
    assert.equal(pipRoot.dataset.xwmTheme, 'light');
    assert.equal(pipRoot.dataset.xwmDesign, 'macos');

    handle.setTitle('Detached Monitor');
    assert.equal(pipWin.document.title, 'Detached Monitor');
    assert.equal(
      pipWin.document.querySelector('.xwm-pip-title').textContent,
      'Detached Monitor'
    );

    // Pagehide auto-redocks win.body directly back into win.el before resize handles
    pipWin.close();
    assert.equal(handle.isPoppedOut(), false);
    assert.equal(handle.el.dataset.poppedOut, undefined);
    assert.equal(
      handle.el.querySelector(`[data-xwm-popout-placeholder="${handle.winId}"]`),
      null
    );
    assert.ok(handle.el.querySelector(`[data-xwm-body="${handle.winId}"]`));
    assert.equal(handle.el.children[2]?.dataset?.xwmBody, handle.winId);

    // Re-pop out and verify close() tears down cleanly without listener leaks
    const pipWin2 = await handle.popOut();
    const pipRoot2 = pipWin2.document.querySelector('.xwm-pip-root');
    wm.close(handle.winId);
    assert.equal(pipWin2.closed, true);
    assert.deepEqual(lifecycle, [
      `popout:${handle.winId}`,
      `redock:${handle.winId}`,
      `popout:${handle.winId}`,
      `redock:${handle.winId}`,
    ]);

    // Changing theme after close must NOT mutate closed PiP root
    wm.setTheme('high-contrast');
    assert.equal(pipRoot2.dataset.xwmTheme, 'light');

    // Reopen and pop out, then verify destroy() cleanly redocks/closes
    const second = wm.open('pip-app');
    const pipWin3 = await second.popOut();
    wm.destroy();
    assert.equal(pipWin3.closed, true);
  } finally {
    env.cleanup();
  }
});

test('V2 Module D: registerWebApp preserves navigated activeUrl across popOut and redock', async () => {
  const { wm, env } = createMountedDesktop({
    desktopOpts: {
      proxyUrl: '/__xwm_proxy',
    },
  });

  try {
    const pipWindows = env.enableDocumentPiP();
    const entry = wm.registerWebApp({
      url: 'https://example.com/start',
      title: 'Example',
      useProxy: true,
    });
    const handle = wm.open(entry.id);
    const iframe = handle.body.querySelector('iframe');
    assert.ok(iframe);
    const fakeFrameWin = {};
    iframe.contentWindow = fakeFrameWin;

    // Simulate internal proxied navigation reporting new URL via postMessage
    const msgEvent = Object.assign(new Event('message'), {
      source: fakeFrameWin,
      data: { type: 'xwm:frame-nav', url: 'https://example.com/page-2' },
    });
    globalThis.dispatchEvent(msgEvent);

    await handle.popOut();
    assert.equal(pipWindows.length, 1);
    assert.equal(
      iframe.getAttribute('src'),
      '/__xwm_proxy/frame?url=https%3A%2F%2Fexample.com%2Fpage-2'
    );

    // Simulate external src reset before redock, then redock restores activeUrl
    iframe.setAttribute('src', '/__xwm_proxy/frame?url=stale');
    assert.equal(wm.redock(handle.winId), true);
    assert.equal(
      iframe.getAttribute('src'),
      '/__xwm_proxy/frame?url=https%3A%2F%2Fexample.com%2Fpage-2'
    );
    wm.destroy();
  } finally {
    env.cleanup();
  }
});

test('V3 Module A: Virtual workspaces, pager occupancy, sticky windows, taskbar filter, and layout reload', () => {
  const storage = createMemoryStorage();
  const { wm, env } = createMountedDesktop({
    desktopOpts: {
      storage,
      storageKey: 'v3_workspaces_test',
      saveDebounceMs: 0,
      workspaces: { count: 4, labels: ['DEV', 'OPS', 'LOG', 'NET'], showPager: true, filterTaskbar: true },
    },
  });

  try {
    const els = wm.getElements();
    assert.ok(els.pager);
    assert.equal(els.panel.hasAttribute('data-xwm-has-pager'), true);
    assert.equal(wm.getWorkspaceCount(), 4);
    assert.equal(wm.getActiveWorkspace(), 0);
    assert.equal(els.pager.querySelectorAll('[data-xwm-ws-btn]').length, 4);

    wm.registerApp({ id: 'a', title: 'App A', singleton: false });
    wm.registerApp({ id: 's', title: 'Sticky HUD', sticky: true });

    const w0 = wm.open('a');
    const w1 = wm.open('a', { workspace: 1 });
    const stickyWin = wm.open('s');

    // Workspace 0 active: w0 & sticky visible; w1 non-destructively hidden via attribute + taskbar filtered
    assert.equal('xwmWsHidden' in w0.el.dataset, false);
    assert.equal('xwmWsHidden' in w1.el.dataset, true);
    assert.equal('xwmWsHidden' in stickyWin.el.dataset, false);
    assert.equal(
      els.taskbar.querySelector(`[data-xwm-task="${w1.winId}"]`).hidden,
      true
    );
    assert.equal(
      els.pager.querySelector('[data-xwm-ws-btn="1"]').dataset.hasWindows,
      'true'
    );
    assert.equal(
      els.pager.querySelector('[data-xwm-ws-btn="2"]').dataset.hasWindows,
      undefined
    );

    const wsEvents = [];
    wm.on('workspace:change', (ev) => wsEvents.push(ev.detail));
    assert.equal(wm.switchWorkspace(1), true);
    assert.equal(wm.getActiveWorkspace(), 1);
    assert.deepEqual(wsEvents[0], { active: 1, previous: 0, count: 4 });
    assert.equal('xwmWsHidden' in w0.el.dataset, true);
    assert.equal('xwmWsHidden' in w1.el.dataset, false);
    assert.equal('xwmWsHidden' in stickyWin.el.dataset, false);
    assert.equal(
      els.taskbar.querySelector(`[data-xwm-task="${w1.winId}"]`).hidden,
      false
    );
    assert.equal(
      els.pager.querySelector('[data-xwm-ws-btn="1"]').getAttribute('aria-selected'),
      'true'
    );

    // Move w1 to workspace 2 and verify snapshot + persistence
    assert.equal(w1.moveToWorkspace(2), true);
    assert.equal('xwmWsHidden' in w1.el.dataset, true);
    assert.equal(wm.switchWorkspace(2), true);
    assert.equal('xwmWsHidden' in w1.el.dataset, false);

    // Shrinking workspaceCount moves windows from removed workspace cleanly to last valid workspace
    wm.setWorkspaceCount(2);
    assert.equal(wm.getWorkspaceCount(), 2);
    assert.equal(wm.getActiveWorkspace(), 1);
    assert.equal(w1.state.workspace, 1);
    assert.equal(stickyWin.setSticky(false), true);
    assert.equal(stickyWin.state.sticky, false);

    wm.saveLayout({ immediate: true });
    wm.destroy();

    const env2 = installDomGlobals();
    try {
      const wm2 = createDesktop(env2.document.body, {
        storage,
        storageKey: 'v3_workspaces_test',
        saveDebounceMs: 0,
      });
      wm2.registerApp({ id: 'a', title: 'App A', singleton: false });
      wm2.registerApp({ id: 's', title: 'Sticky HUD', sticky: false });
      assert.equal(wm2.restoreLayout(), true);
      assert.equal(wm2.getWorkspaceCount(), 2);
      assert.equal(wm2.getActiveWorkspace(), 1);
      const snap = wm2.getSnapshot();
      assert.equal(snap.windows.find((w) => w.id === w1.winId).workspace, 1);
      wm2.destroy();
    } finally {
      env2.cleanup();
    }
  } finally {
    env.cleanup();
  }
});

test('V3 Module B: EWMH shading, alwaysOnTop z-band isolation, transientFor hierarchy cascade, and frameless CSD custom drag', () => {
  const { wm, env } = createMountedDesktop({
    desktopOpts: {
      workspaces: { count: 3, showPager: true },
    },
  });

  try {
    wm.registerApp({ id: 'editor', title: 'Editor' });
    wm.registerApp({ id: 'overlay', title: 'Overlay', alwaysOnTop: true });
    wm.registerApp({ id: 'dialog', title: 'Modal Dialog' });
    wm.registerApp({
      id: 'csd',
      title: 'CSD Utility',
      frameless: true,
      defaultRect: { x: 50, y: 50, w: 300, h: 200 },
      onMount(body) {
        const dragStrip = env.document.createElement('div');
        dragStrip.dataset.xwmCustomDrag = '';
        dragStrip.textContent = 'DRAG';
        body.appendChild(dragStrip);
      },
    });

    // 1. Shading (API + middle-click + unshade-on-maximize)
    const ed = wm.open('editor');
    assert.equal(ed.toggleShade(), true);
    assert.equal(ed.el.dataset.shaded, 'true');
    ed.header.dispatchEvent(
      new env.MockEvent('auxclick', { button: 1, bubbles: true })
    );
    assert.equal(ed.state.shaded, false);
    assert.equal(ed.el.dataset.shaded, undefined);
    ed.setShaded(true);
    ed.maximize();
    assert.equal(ed.state.shaded, false);
    ed.restore();

    // 2. Always-On-Top z-band (1000..1899) always stays above normal (10..999)
    const ov = wm.open('overlay');
    assert.equal(ov.el.dataset.alwaysOnTop, 'true');
    assert.ok(ov.state.zIndex >= 1000);
    wm.focus(ed.winId);
    assert.ok(ed.state.zIndex >= 10 && ed.state.zIndex < 1000);
    assert.ok(ov.state.zIndex > ed.state.zIndex);

    // 3. transientFor hierarchy: stacking, minimize/restore, workspace move, and cascading cancelable close
    const dlg = wm.open('dialog', { transientFor: ed.winId });
    assert.deepEqual(wm.getTransientChildren(ed.winId), [dlg.winId]);
    assert.ok(dlg.state.zIndex > ed.state.zIndex);

    wm.focus(ed.winId);
    assert.ok(dlg.state.zIndex > ed.state.zIndex);

    ed.minimize();
    assert.equal(dlg.state.mode, 'minimized');
    ed.restore();
    assert.equal(dlg.state.mode, 'normal');

    assert.equal(ed.moveToWorkspace(2), true);
    assert.equal(dlg.state.workspace, 2);

    // Cancelable child beforeClose vetoes parent non-forced close
    let blockChild = true;
    const dlgWinObj = wm.getWindow(dlg.winId);
    assert.ok(dlgWinObj);
    const prevCheck = wm.on('window:beforeclose', (ev) => {
      if (blockChild && ev.detail.winId === dlg.winId) {
        ev.preventDefault();
      }
    });
    assert.equal(wm.close(ed.winId), false);
    assert.ok(wm.getWindow(ed.winId));
    assert.ok(wm.getWindow(dlg.winId));

    blockChild = false;
    prevCheck();
    assert.equal(wm.close(ed.winId), true);
    assert.equal(wm.getWindow(dlg.winId), null);
    assert.equal(wm.getWindow(ed.winId), null);

    // 4. Frameless CSD + [data-xwm-custom-drag] pointer-capture RAF drag + _MOTIF_WM_HINTS toggle
    const csd = wm.open('csd', { x: 50, y: 50 });
    assert.equal(csd.el.dataset.frameless, 'true');
    const strip = csd.body.querySelector('[data-xwm-custom-drag]');
    strip.dispatchEvent(
      new env.MockEvent('pointerdown', {
        button: 0,
        pointerId: 9,
        clientX: 60,
        clientY: 60,
        bubbles: true,
      })
    );
    strip.dispatchEvent(
      new env.MockEvent('pointermove', {
        pointerId: 9,
        buttons: 1,
        clientX: 160,
        clientY: 110,
      })
    );
    env.flushRAF();
    strip.dispatchEvent(
      new env.MockEvent('pointerup', {
        pointerId: 9,
        clientX: 160,
        clientY: 110,
      })
    );
    assert.deepEqual(csd.getRect(), { x: 150, y: 100, w: 300, h: 200 });

    const ed2 = wm.open('editor');
    assert.equal(ed2.state.frameless, false);
    ed2.setAtom('_MOTIF_WM_HINTS', { decorations: false });
    assert.equal(ed2.el.dataset.frameless, 'true');
    ed2.deleteAtom('_MOTIF_WM_HINTS');
    assert.equal(ed2.el.dataset.frameless, undefined);

    wm.destroy();
  } finally {
    env.cleanup();
  }
});

test('V3 Module C & D: Global shortcuts, input guards, Alt+Tab MRU HUD, and MessageChannel iframe IPC', async () => {
  const { wm, env } = createMountedDesktop({
    desktopOpts: {
      workspaces: { count: 3 },
      proxyUrl: '/__xwm_proxy',
    },
  });

  const extraPorts = [];
  try {
    wm.registerApp({ id: 'first', title: 'First Win' });
    wm.registerApp({ id: 'second', title: 'Second Win' });
    wm.registerApp({ id: 'iframe-restricted', title: 'Restricted Frame', singleton: false });
    wm.registerApp({
      id: 'iframe-trusted',
      title: 'Trusted Frame',
      allowIframeAtoms: true,
    });

    const w1 = wm.open('first');
    const w2 = wm.open('second');
    // MRU is [second, first]

    // Custom shortcut normalization & input element guard
    const calls = [];
    const offK = wm.registerShortcut('ctrl + k', (_ev, ctx) => {
      calls.push({ combo: ctx.combo, fromIframe: ctx.fromIframe });
    });
    const offInputK = wm.registerShortcut(
      'Ctrl+Shift+P',
      (_ev, ctx) => calls.push({ combo: ctx.combo, inPalette: true }),
      { allowInInputs: true }
    );

    const inputEl = env.document.createElement('input');
    env.document.body.appendChild(inputEl);

    // Ctrl+K inside <input> is skipped
    inputEl.dispatchEvent(
      new env.MockEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true })
    );
    assert.equal(calls.length, 0);

    // Ctrl+Shift+P with allowInInputs: true runs even inside <input>
    inputEl.dispatchEvent(
      new env.MockEvent('keydown', { key: 'p', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true })
    );
    assert.equal(calls.length, 1);
    assert.equal(calls[0].combo, 'Ctrl+Shift+P');

    // Alt+Tab while holding Alt opens .xwm-switcher HUD and commits MRU focus on Alt keyup
    env.document.dispatchEvent(
      new env.MockEvent('keydown', { key: 'Tab', altKey: true, bubbles: true, cancelable: true })
    );
    const hud = wm.getElements().root.querySelector('[data-xwm-switcher]');
    assert.ok(hud);
    assert.equal(
      hud.querySelector('.is-selected').dataset.xwmSwitcherWin,
      w1.winId
    );

    env.document.dispatchEvent(
      new env.MockEvent('keyup', { key: 'Alt', altKey: false, bubbles: true, cancelable: true })
    );
    assert.equal(wm.getElements().root.querySelector('[data-xwm-switcher]'), null);
    assert.equal(wm.getSnapshot().focusedId, w1.winId);

    // Shifted Digit code resolves Alt+Shift+2 cleanly regardless of key='@'
    env.document.dispatchEvent(
      new env.MockEvent('keydown', {
        key: '@',
        code: 'Digit2',
        altKey: true,
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      })
    );
    assert.equal(w1.state.workspace, 1);
    wm.switchWorkspace(0);

    // MessageChannel IPC Bridge on iframe
    const restrictedWin = wm.open('iframe-restricted');
    const trustedWin = wm.open('iframe-trusted');
    const ipcEvents = [];
    wm.on('window:ipc', (ev) => ipcEvents.push(ev.detail));

    let capturedInit = null;
    let port2 = null;
    const iframe = env.document.createElement('iframe');
    iframe.contentWindow = {
      postMessage(msg, _origin, transfer) {
        capturedInit = msg;
        if (transfer && transfer[0]) {
          port2 = transfer[0];
          extraPorts.push(port2);
        }
      },
    };
    restrictedWin.body.appendChild(iframe);
    const detach = restrictedWin.attachIframeBridge(iframe);

    iframe.dispatchEvent(new env.MockEvent('load'));
    assert.ok(port2);
    assert.equal(capturedInit.type, 'xwm:ipc-init');
    assert.equal(capturedInit.winId, restrictedWin.winId);
    assert.equal(capturedInit.shortcuts.includes('Ctrl+K'), true);

    // Dynamic shortcut registration broadcasts xwm:shortcuts-sync over port1 -> port2
    const portMessages = [];
    port2.onmessage = (ev) => portMessages.push(ev.data);
    port2.start?.();
    const offL = wm.registerShortcut('Ctrl+L', () => {});
    restrictedWin.sendWindowMessage('host:ping', { ok: true });

    await new Promise((r) => setTimeout(r, 40));
    assert.equal(
      portMessages.some((m) => m.type === 'xwm:shortcuts-sync'),
      true
    );
    assert.equal(
      portMessages.some((m) => m.type === 'host:ping' && m.payload.ok === true),
      true
    );

    // Frame sends xwm:title, xwm:focus, xwm:key (Ctrl+K), rejected xwm:atom, and xwm:frame-error
    wm.focus(w2.winId);
    port2.postMessage({ type: 'xwm:focus' });
    port2.postMessage({ type: 'xwm:title', title: 'Frame Renamed' });
    port2.postMessage({ type: 'xwm:key', combo: 'Ctrl+K', inInput: false });
    port2.postMessage({ type: 'xwm:atom', key: 'hack', value: 'blocked' });
    port2.postMessage({ type: 'xwm:frame-error', message: 'Boom', lineno: 7 });

    await new Promise((r) => setTimeout(r, 40));
    assert.equal(wm.getSnapshot().focusedId, restrictedWin.winId);
    assert.equal(restrictedWin.state.title, 'Frame Renamed');
    assert.equal(calls[calls.length - 1].combo, 'Ctrl+K');
    assert.equal(calls[calls.length - 1].fromIframe, true);
    assert.equal(restrictedWin.hasAtom('hack'), false);
    assert.equal(
      ipcEvents.some((e) => e.type === 'xwm:frame-error' && e.winId === restrictedWin.winId),
      true
    );

    // Trusted app with allowIframeAtoms: true permits xwm:atom
    let trustedPort = null;
    const trustedFrame = env.document.createElement('iframe');
    trustedFrame.contentWindow = {
      postMessage(_msg, _origin, transfer) {
        if (transfer && transfer[0]) {
          trustedPort = transfer[0];
          extraPorts.push(trustedPort);
        }
      },
    };
    trustedWin.body.appendChild(trustedFrame);
    trustedWin.attachIframeBridge(trustedFrame);
    trustedFrame.dispatchEvent(new env.MockEvent('load'));
    trustedPort.postMessage({ type: 'xwm:atom', key: '_XWM_PERSIST_ok', value: 'yes' });
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(trustedWin.getAtom('_XWM_PERSIST_ok'), 'yes');

    offL();
    offK();
    offInputK();
    detach();
    wm.destroy();
  } finally {
    for (const p of extraPorts) {
      try {
        p.close?.();
      } catch {
        // Ignore close errors
      }
    }
    env.cleanup();
  }
});

test('V3 Module E & Backward Compatibility: Master-Stack/BSP math, gap gutters, auto-tile, floating exemption, and v1.0.0/v1.1.0 restore', () => {
  const { wm, env } = createMountedDesktop({
    workspaceWidth: 1000,
    workspaceHeight: 700,
    desktopOpts: {
      saveDebounceMs: 0,
    },
  });

  try {
    wm.registerApp({
      id: 'pane',
      title: 'Pane',
      singleton: false,
      minWidth: 120,
      minHeight: 80,
    });
    wm.registerApp({
      id: 'util',
      title: 'Utility',
      floating: true,
      defaultRect: { x: 20, y: 20, w: 280, h: 180 },
    });

    const p1 = wm.open('pane');
    const p2 = wm.open('pane');
    const p3 = wm.open('pane');

    // Focus p1 so Master-Stack puts p1 on left at 0.6 ratio
    wm.focus(p1.winId);
    wm.tileWindows('master-stack', { masterRatio: 0.6, gap: 10 });

    const r1 = p1.getRect();
    const r2 = p2.getRect();
    const r3 = p3.getRect();

    // Verify exact gap geometry & non-overlapping coverage:
    // usableW = 1000 - 20 = 980; innerW = 980 - 10 = 970; masterW = floor(970 * 0.6) = 582; stackW = 388
    assert.deepEqual(r1, { x: 10, y: 10, w: 582, h: 680 });
    assert.equal(r2.x, 602);
    assert.equal(r2.w, 388);
    assert.equal(r3.x, 602);
    assert.equal(r3.w, 388);
    assert.equal(r2.y, 10);
    assert.equal(r3.y, r2.y + r2.h + 10);
    assert.equal(r3.y + r3.h, 690);

    // BSP tiling across 3 windows covers full 1000x700 workspace with zero overlap
    wm.tileWindows('bsp', { gap: 0 });
    const bRects = [p1.getRect(), p2.getRect(), p3.getRect()];
    assert.deepEqual(bRects[0], { x: 0, y: 0, w: 500, h: 700 });
    assert.deepEqual(bRects[1], { x: 500, y: 0, w: 500, h: 350 });
    assert.deepEqual(bRects[2], { x: 500, y: 350, w: 500, h: 350 });

    // Dynamic auto-tile retiles on open/close while keeping floating windows untouched
    const util = wm.open('util');
    const utilBefore = util.getRect();
    wm.setTilingMode('master-stack');
    wm.setMasterRatio(0.5);
    assert.deepEqual(util.getRect(), utilBefore);
    assert.equal(p1.getRect().w + p2.getRect().w, 1000);

    // v1.0.0 / v1.1.0 payload backward compatibility in importLayout()
    wm.setTilingMode('floating');
    const legacyV1Payload = {
      version: 1,
      windows: [
        {
          id: 'pane_legacy',
          appId: 'pane',
          title: 'Legacy V1 Window',
          x: 40,
          y: 50,
          w: 400,
          h: 250,
          zIndex: 12,
          mode: 'normal',
          prevMode: 'normal',
          restoreRect: { x: 40, y: 50, w: 400, h: 250 },
        },
      ],
    };
    assert.equal(wm.importLayout(legacyV1Payload), true);
    const restored = wm.getWindow('pane_legacy');
    assert.ok(restored);
    assert.equal(restored.state.workspace, 0);
    assert.equal(restored.state.sticky, false);
    assert.equal(restored.state.shaded, false);
    assert.equal(restored.state.alwaysOnTop, false);

    wm.destroy();
  } finally {
    env.cleanup();
  }
});
