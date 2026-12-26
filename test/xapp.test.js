import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { createDesktop } from '../xwm.js';
import {
  XAPP_VERSION,
  XAPP_STORAGE_VERSION,
  XAppHost,
  createAppHost,
  encodeBytesBase64,
  decodeBytesBase64,
} from '../xapp.js';
import { installDomGlobals, createMemoryStorage } from './dom-harness.js';

const ROOT_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..'
);

function compileTestWasm() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xapp-test-'));
  const cPath = path.join(dir, 'counter.c');
  const wasmPath = path.join(dir, 'counter.wasm');
  fs.writeFileSync(
    cPath,
    `#include <stdint.h>
#define W 16
#define H 16

typedef struct {
  int32_t counter;
  int32_t last_key;
  int32_t last_x;
  int32_t last_y;
  int32_t paused_count;
  int32_t resumed_count;
} AppState;

static AppState g_state;
static uint8_t g_fb[W * H * 4];

__attribute__((export_name("xapp_init")))
void xapp_init(int32_t w, int32_t h) {
  (void)w; (void)h;
  g_state.counter = 1;
  g_state.last_key = 0;
  g_state.last_x = 0;
  g_state.last_y = 0;
  g_state.paused_count = 0;
  g_state.resumed_count = 0;
}

__attribute__((export_name("xapp_reset")))
void xapp_reset(void) {
  xapp_init(W, H);
}

__attribute__((export_name("xapp_step")))
void xapp_step(double dt_ms) {
  (void)dt_ms;
  g_state.counter += 1;
}

__attribute__((export_name("xapp_render")))
void xapp_render(void) {
  uint8_t r = (uint8_t)(g_state.counter & 0xff);
  uint8_t g = (uint8_t)((g_state.last_x * 16) & 0xff);
  uint8_t b = (uint8_t)((g_state.last_key * 3) & 0xff);
  for (int i = 0; i < W * H * 4; i += 4) {
    g_fb[i] = r;
    g_fb[i + 1] = g;
    g_fb[i + 2] = b;
    g_fb[i + 3] = 255;
  }
}

__attribute__((export_name("xapp_pause")))
void xapp_pause(void) { g_state.paused_count += 1; }

__attribute__((export_name("xapp_resume")))
void xapp_resume(void) { g_state.resumed_count += 1; }

__attribute__((export_name("xapp_on_key")))
void xapp_on_key(int32_t key_code, int32_t down) {
  if (down) g_state.last_key = key_code;
}

__attribute__((export_name("xapp_on_pointer")))
void xapp_on_pointer(int32_t x, int32_t y, int32_t buttons, int32_t type) {
  (void)buttons;
  if (type == 1) {
    g_state.last_x = x;
    g_state.last_y = y;
  }
}

__attribute__((export_name("xapp_get_framebuffer_ptr")))
int32_t xapp_get_framebuffer_ptr(void) { return (int32_t)(uintptr_t)g_fb; }

__attribute__((export_name("xapp_get_framebuffer_width")))
int32_t xapp_get_framebuffer_width(void) { return W; }

__attribute__((export_name("xapp_get_framebuffer_height")))
int32_t xapp_get_framebuffer_height(void) { return H; }

__attribute__((export_name("xapp_get_state_ptr")))
int32_t xapp_get_state_ptr(void) { return (int32_t)(uintptr_t)&g_state; }

__attribute__((export_name("xapp_get_state_size")))
int32_t xapp_get_state_size(void) { return (int32_t)sizeof(AppState); }

__attribute__((export_name("xapp_load_state")))
void xapp_load_state(int32_t ptr, int32_t len) {
  (void)ptr;
  (void)len;
}
`
  );
  execFileSync(
    'emcc',
    [
      cPath,
      '-O3',
      '--no-entry',
      '-sSTANDALONE_WASM',
      '-sERROR_ON_UNDEFINED_SYMBOLS=0',
      '-sINITIAL_MEMORY=1048576',
      '-sTOTAL_STACK=65536',
      '-o',
      wasmPath,
    ],
    { stdio: 'pipe' }
  );
  const bytes = fs.readFileSync(wasmPath);
  fs.rmSync(dir, { recursive: true, force: true });
  return bytes;
}

function attachMockCanvas2D(canvas) {
  let lastPut = null;
  canvas.getContext = () => ({
    createImageData(w, h) {
      return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
    },
    putImageData(img) {
      lastPut = {
        width: img.width,
        height: img.height,
        data: img.data.slice(),
      };
    },
  });
  return () => lastPut;
}

test('encodeBytesBase64 / decodeBytesBase64 round-trips binary payloads', () => {
  const input = new Uint8Array(70000);
  for (let i = 0; i < input.length; i++) input[i] = (i * 37 + 11) & 0xff;
  const b64 = encodeBytesBase64(input);
  assert.equal(typeof b64, 'string');
  assert.ok(b64.length > 0);
  const output = decodeBytesBase64(b64);
  assert.equal(output.length, input.length);
  assert.deepEqual(output, input);
});

test('XAppHost lifecycle: start, blit, pause/resume, minimize, workspace hide, fullscreen, close frees memory, reopen restores state', async () => {
  const wasmBytes = compileTestWasm();
  const env = installDomGlobals();
  const storage = createMemoryStorage();
  const wm = createDesktop(env.document.body, {
    storage: null,
    workspaces: { count: 2, showPager: true },
  });
  wm.getElements().workspace._setMockRect(1024, 720);

  const host = createAppHost(wm, {
    storage,
    storageKey: 'xapp_unit_v1',
  });

  const events = [];
  for (const name of [
    'app:start',
    'app:pause',
    'app:resume',
    'app:fullscreen',
    'app:state-save',
    'app:state-restore',
    'app:close',
  ]) {
    host.on(name, (ev) => events.push({ name, detail: ev.detail }));
  }

  let jsonState = { note: 'initial' };

  try {
    assert.equal(XAPP_VERSION, '1.0.0');
    assert.equal(XAPP_STORAGE_VERSION, 1);

    host.registerWasmApp({
      id: 'counter-app',
      title: 'Counter Test',
      wasmBytes,
      width: 16,
      height: 16,
      serializeState: () => ({ ...jsonState }),
      deserializeState: (_rt, data) => {
        if (data && typeof data === 'object') jsonState = { ...data };
      },
    });

    const handle = wm.open('counter-app');
    const rt = host.getInstance('counter-app');
    assert.ok(rt);
    const getLastPut = attachMockCanvas2D(rt.canvas);
    await rt.ready;
    rt.renderNow();

    const frame1 = getLastPut();
    assert.ok(frame1);
    assert.equal(frame1.width, 16);
    assert.equal(frame1.height, 16);
    assert.equal(frame1.data[0], 1); // initial counter == 1
    assert.equal(frame1.data[3], 255);

    // Step and mutate inputs + JSON state
    rt.exports.xapp_step(16.6);
    rt.exports.xapp_step(16.6);
    rt.exports.xapp_on_key(65, 1);
    rt.exports.xapp_on_pointer(5, 7, 1, 1);
    jsonState.note = 'saved-level-3';
    rt.renderNow();

    const frame2 = getLastPut();
    assert.equal(frame2.data[0], 3);
    assert.equal(frame2.data[1], 80); // 5 * 16
    assert.equal(frame2.data[2], 195); // 65 * 3

    // Check active memory metrics
    const metricsOpen = host.getMetrics();
    assert.equal(metricsOpen.activeInstances, 1);
    assert.equal(metricsOpen.totalWasmMemoryBytes, 1048576);
    assert.equal(metricsOpen.freedInstancesCount, 0);

    // Minimize -> auto-pause & save state
    wm.setMode(handle.winId, 'minimized');
    assert.equal(host.getInstance('counter-app').paused, true);
    assert.equal(host.hasSavedState('counter-app'), true);

    // Restore -> auto-resume (since manualPaused is false)
    wm.setMode(handle.winId, 'normal');
    assert.equal(host.getInstance('counter-app').paused, false);

    // Manual pause stays paused even across workspace switch away & back
    host.pause('counter-app');
    assert.equal(host.getInstance('counter-app').paused, true);
    wm.switchWorkspace(1);
    assert.equal(host.getInstance('counter-app').paused, true);
    wm.switchWorkspace(0);
    assert.equal(host.getInstance('counter-app').paused, true);
    host.resume('counter-app');
    assert.equal(host.getInstance('counter-app').paused, false);

    // Fullscreen fallback (no requestFullscreen in mock DOM -> maximize fallback)
    const fsEntered = await host.enterFullscreen('counter-app');
    assert.equal(fsEntered, true);
    assert.equal(host.getInstance('counter-app').fullscreen, true);
    assert.equal(wm.getWindow(handle.winId).state.mode, 'maximized');
    await host.exitFullscreen('counter-app');
    assert.equal(host.getInstance('counter-app').fullscreen, false);
    assert.equal(wm.getWindow(handle.winId).state.mode, 'normal');

    // Close window -> MUST free WASM resources while keeping saved state
    const canvasRef = rt.canvas;
    wm.close(handle.winId);

    const metricsClosed = host.getMetrics();
    assert.equal(metricsClosed.activeInstances, 0);
    assert.equal(metricsClosed.totalWasmMemoryBytes, 0);
    assert.equal(metricsClosed.freedInstancesCount, 1);
    assert.equal(canvasRef.width, 0);
    assert.equal(canvasRef.height, 0);
    assert.equal(host.getInstance('counter-app'), null);
    assert.equal(host.hasSavedState('counter-app'), true);

    // Reset local JS var and reopen -> MUST restore BOTH binary WASM state & JSON state
    jsonState = { note: 'wiped' };
    const handle2 = wm.open('counter-app');
    const rt2 = host.getInstance(handle2.winId);
    const getLastPut2 = attachMockCanvas2D(rt2.canvas);
    await rt2.ready;
    rt2.renderNow();

    const restoredFrame = getLastPut2();
    assert.equal(restoredFrame.data[0], 3);
    assert.equal(restoredFrame.data[1], 80);
    assert.equal(restoredFrame.data[2], 195);
    assert.equal(jsonState.note, 'saved-level-3');

    // Reset clears saved state and resets WASM counter to 1
    host.resetApp('counter-app');
    assert.equal(host.hasSavedState('counter-app'), false);
    assert.equal(getLastPut2().data[0], 1);

    assert.ok(events.some((e) => e.name === 'app:state-save'));
    assert.ok(events.some((e) => e.name === 'app:state-restore'));
    assert.ok(events.some((e) => e.name === 'app:close' && e.detail.freedBytes === 1048576));
  } finally {
    host.destroy();
    wm.destroy();
    env.cleanup();
  }
});

test('security: zero unsafe HTML sinks in xapp.js and zero 100vw CSS rules in xapp.css', () => {
  const src = fs.readFileSync(path.join(ROOT_DIR, 'xapp.js'), 'utf8');
  for (const re of [
    /\.innerHTML\b/,
    /\.outerHTML\b/,
    /insertAdjacentHTML/,
    /document\.write/,
    /\beval\s*\(/,
  ]) {
    assert.equal(re.test(src), false, `Forbidden sink matched in xapp.js: ${re}`);
  }
  const css = fs.readFileSync(path.join(ROOT_DIR, 'xapp.css'), 'utf8');
  const cssNoComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.equal(/100vw/.test(cssNoComments), false, 'xapp.css must not use 100vw');
});

test('all 4 compiled WASM apps integrate with XAppHost, free memory on close, and restore exact state', async () => {
  const apps = [
    {
      id: 'wasm:voxel-breakout',
      title: 'Voxel Breakout',
      wasmFile: 'apps/voxel-breakout/breakout.wasm',
      appJsFile: 'apps/voxel-breakout/app.js',
      width: 320,
      height: 240,
      mutate: (rt) => {
        rt.exports.launch_ball?.();
        rt.exports.xapp_on_key(39, 1);
        for (let i = 0; i < 30; i++) rt.exports.xapp_step(16.6);
        rt.exports.xapp_on_key(39, 0);
      },
      fingerprint: (rt) => ({
        score: rt.exports.get_score(),
        bytes: rt.readMemoryBytes(
          rt.exports.xapp_get_state_ptr(),
          rt.exports.xapp_get_state_size()
        ),
      }),
    },
    {
      id: 'wasm:life-lab',
      title: 'Life Lab',
      wasmFile: 'apps/life-lab/life.wasm',
      appJsFile: 'apps/life-lab/app.js',
      width: 160,
      height: 120,
      mutate: (rt) => {
        rt.exports.set_mode(2);
        rt.exports.set_element(1);
        rt.exports.xapp_on_pointer(80, 40, 1, 1);
        rt.exports.xapp_step(16.6);
        rt.exports.xapp_step(16.6);
      },
      fingerprint: (rt) => ({
        mode: rt.exports.get_mode(),
        gen: rt.exports.get_generation(),
        bytes: rt.readMemoryBytes(
          rt.exports.xapp_get_state_ptr(),
          rt.exports.xapp_get_state_size()
        ),
      }),
    },
    {
      id: 'wasm:mandelbrot-explorer',
      title: 'Mandelbrot Explorer',
      wasmFile: 'apps/mandelbrot-explorer/mandelbrot.wasm',
      appJsFile: 'apps/mandelbrot-explorer/app.js',
      width: 320,
      height: 240,
      mutate: (rt) => {
        rt.exports.set_palette(2);
        rt.exports.zoom_preset(1);
      },
      fingerprint: (rt) => ({
        palette: rt.exports.get_palette(),
        zoom: rt.exports.get_zoom(),
        bytes: rt.readMemoryBytes(
          rt.exports.xapp_get_state_ptr(),
          rt.exports.xapp_get_state_size()
        ),
      }),
    },
    {
      id: 'wasm:synth-sequencer',
      title: 'Synth Sequencer',
      wasmFile: 'apps/synth-sequencer/synth.wasm',
      appJsFile: 'apps/synth-sequencer/app.js',
      width: 320,
      height: 200,
      mutate: (rt) => {
        rt.exports.set_bpm(138);
        rt.exports.set_step(0, 1, 1);
        rt.exports.xapp_step(150);
      },
      fingerprint: (rt) => ({
        bpm: rt.exports.get_bpm(),
        step1: rt.exports.get_step(0, 1),
        bytes: rt.readMemoryBytes(
          rt.exports.xapp_get_state_ptr(),
          rt.exports.xapp_get_state_size()
        ),
      }),
    },
  ];

  // Static hygiene audit on every app.js
  for (const app of apps) {
    const src = fs.readFileSync(path.join(ROOT_DIR, app.appJsFile), 'utf8');
    for (const re of [
      /\.innerHTML\b/,
      /\.outerHTML\b/,
      /insertAdjacentHTML/,
      /document\.write/,
      /\beval\s*\(/,
    ]) {
      assert.equal(re.test(src), false, `Forbidden sink in ${app.appJsFile}: ${re}`);
    }
  }

  const env = installDomGlobals();
  const storage = createMemoryStorage();
  const wm = createDesktop(env.document.body, { storage: null });
  wm.getElements().workspace._setMockRect(1280, 760);
  const host = createAppHost(wm, { storage, storageKey: 'xapp_all4_v1' });

  try {
    for (const app of apps) {
      const wasmBytes = fs.readFileSync(path.join(ROOT_DIR, app.wasmFile));
      host.registerWasmApp({
        id: app.id,
        title: app.title,
        wasmBytes,
        width: app.width,
        height: app.height,
      });
    }

    const savedPrints = new Map();
    const openHandles = [];
    for (const app of apps) {
      const h = wm.open(app.id);
      openHandles.push(h);
      const rt = host.getInstance(app.id);
      attachMockCanvas2D(rt.canvas);
      await rt.ready;
      app.mutate(rt);
      rt.renderNow();
      savedPrints.set(app.id, app.fingerprint(rt));
    }

    const mOpen = host.getMetrics();
    assert.equal(mOpen.activeInstances, 4);
    assert.equal(mOpen.totalWasmMemoryBytes, 4 * 1048576);
    assert.equal(mOpen.freedInstancesCount, 0);

    // Close all 4 -> verify 100% memory reclaimed and all 4 states saved
    for (const h of openHandles) {
      wm.close(h.winId);
    }

    const mClosed = host.getMetrics();
    assert.equal(mClosed.activeInstances, 0);
    assert.equal(mClosed.totalWasmMemoryBytes, 0);
    assert.equal(mClosed.freedInstancesCount, 4);
    assert.equal(mClosed.savedStateApps.length, 4);

    // Reopen all 4 -> verify exact byte-for-byte state restoration
    for (const app of apps) {
      const h2 = wm.open(app.id);
      const rt2 = host.getInstance(h2.winId);
      attachMockCanvas2D(rt2.canvas);
      await rt2.ready;
      const after = app.fingerprint(rt2);
      assert.deepEqual(after.bytes, savedPrints.get(app.id).bytes, `State mismatch for ${app.id}`);
    }
  } finally {
    host.destroy();
    wm.destroy();
    env.cleanup();
  }
});
