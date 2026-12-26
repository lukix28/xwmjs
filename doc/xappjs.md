# `xappjs` — WebAssembly App Engine & Lifecycle Guide

[`xapp.js`](../xapp.js) is a zero-dependency ES Module WebAssembly application host built on top of [`xwm.js`](../xwm.js). It lets developers compile C/C++ (or any standalone WASM target) into interactive desktop apps and mini-games with first-class **start, interact, pause/resume, minimize auto-pause, fullscreen, control drawers, memory reclamation on close, and persistent binary + JSON state restore**.

> [!TIP]
> Launch the live showcase desktop by running `npm run serve` and opening `/examples/wasm-desktop.html` in your browser to interact with all four bundled C→WASM apps and monitor real-time memory reclamation.

---

## Architecture & Lifecycle

`XAppHost` binds each registered WASM app to an `xwmjs` window using V2 Titlebar Extension Slots (`xapp-controls`: Pause/Resume, Fullscreen, Control Drawer) and the V2 Collapsible Chrome Drawer (`xapp-drawer`).

```mermaid
flowchart LR
  subgraph Host["XAppHost (xapp.js)"]
    Cache["WebAssembly.Module Cache"]
    Storage["localStorage / Adapter"]
    Metrics["getMetrics() & Events"]
  end

  subgraph Win["xwmjs Window"]
    Slots["Titlebar Slots (Pause, FS, Drawer)"]
    Drawer["Control Drawer (Stats & Custom UI)"]
    Viewport["Viewport + RGBA Canvas"]
  end

  subgraph Wasm["Per-Instance WASM Sandbox"]
    Mem["Linear Memory (1 MB)"]
    FB["RGBA Framebuffer"]
    State["Binary State Struct"]
    Audio["Lazy AudioContext"]
  end

  Cache -->|"instantiate()"| Wasm
  FB -->|"putImageData()"| Viewport
  State -->|"Base64 save/restore"| Storage
  Slots --> Host
  Drawer --> Host
  Host --> Metrics
```

### Instance State Machine

```mermaid
stateDiagram-v2
  [*] --> Loading: wm.open(appId)
  Loading --> Running: xapp_init + restore state
  Running --> Paused: Manual pause / Minimize / Workspace hide / Tab hide
  Paused --> Running: Resume (only when manualPaused is false)
  Running --> Fullscreen: enterFullscreen() (native or maximize fallback)
  Fullscreen --> Running: exitFullscreen() / Esc
  Running --> Closed: wm.close()
  Paused --> Closed: wm.close()
  Closed --> [*]: Save state, cancel RAF, close AudioContext, zero canvas, free WASM instance
```

> [!IMPORTANT]
> Closing a window **always** saves state **before** tearing down the instance, cancels `requestAnimationFrame`, disconnects `ResizeObserver`, closes `AudioContext`, zeroes `canvas.width` / `canvas.height`, and drops every reference to `WebAssembly.Instance` and `WebAssembly.Memory` — keeping only the optional cached `WebAssembly.Module` so reopening is instant while memory usage returns strictly to `0 KB`.

---

## Bundled C→WASM Apps & Mini-Games

All four apps live under [`apps/`](../apps/) as standalone C sources compiled with Emscripten `3.1.6` (`-O3 --no-entry -sSTANDALONE_WASM`):

| App | Path | `.wasm` Size | Resolution | Saved State | Highlights |
| :--- | :--- | ---: | :---: | ---: | :--- |
| **Voxel Breakout** | [`apps/voxel-breakout/`](../apps/voxel-breakout/app.js) | `43,347 B` | `320×240` | `984 B` | 6×10 beveled voxel bricks, up to 4 balls with trails, powerups, particles, bitmap HUD, WebAudio SFX |
| **Life Lab** | [`apps/life-lab/`](../apps/life-lab/app.js) | `33,091 B` | `160×120` | `38,464 B` | Conway's Life (dual glider guns), Brian's Brain, Falling Sand/Water/Stone/Fire/Steam, Bresenham brush |
| **Mandelbrot Explorer** | [`apps/mandelbrot-explorer/`](../apps/mandelbrot-explorer/app.js) | `8,495 B` | `320×240` | `64 B` | Double-precision Mandelbrot & Julia explorer, 4 smooth palettes, dirty-flag idle render, drag-pan & wheel zoom |
| **Synth Sequencer** | [`apps/synth-sequencer/`](../apps/synth-sequencer/app.js) | `48,952 B` | `320×200` | `104 B` | 4-track × 16-step groovebox (Kick/Snare/Hat/Acid Bass), OLED oscilloscope, BPM & preset drawer |

---

## `xapp_abi_v1` Contract

### Host Imports (`env`)

| Import | Signature | Purpose |
| :--- | :--- | :--- |
| `xapp_rand` | `() => number` | Returns random float in `[0, 1)` |
| `xapp_now` | `() => number` | High-resolution timestamp in ms |
| `xapp_sin` / `xapp_cos` | `(x: number) => number` | Trigonometric helpers |
| `xapp_sqrt` / `xapp_floor` / `xapp_log` | `(x: number) => number` | Core math helpers |
| `xapp_atan2` / `xapp_pow` | `(a: number, b: number) => number` | Two-argument math helpers |
| `xapp_beep` | `(freq, durationMs, waveType, volume) => void` | Lazy WebAudio oscillator (`0=sine`, `1=square`, `2=sawtooth`, `3=triangle`) |

Minimal `wasi_snapshot_preview1` stubs (`fd_write`, `fd_close`, `fd_seek`, `fd_read`, `fd_fdstat_get`, `proc_exit`, `environ_sizes_get`, `environ_get`, `clock_time_get`, `random_get`) are also provided automatically.

### App Exports

| Export | Required | Description |
| :--- | :---: | :--- |
| `memory` | Yes | Exported `WebAssembly.Memory` linear memory |
| `xapp_init(w, h)` | Recommended | Initialize simulation state |
| `xapp_reset()` | Optional | Reset simulation to fresh initial state |
| `xapp_step(dtMs)` | Recommended | Advance simulation by `dtMs` (clamped `0..100`) |
| `xapp_render()` | Recommended | Render current frame into RGBA8888 buffer |
| `xapp_on_key(keyCode, down)` | Optional | Receive keyboard press (`1`) / release (`0`) |
| `xapp_on_pointer(x, y, buttons, eventType)` | Optional | Pointer events (`0=move`, `1=down`, `2=up`, `3=wheel`) |
| `xapp_get_framebuffer_ptr()` | Recommended | Byte offset of contiguous RGBA8888 pixel buffer |
| `xapp_get_framebuffer_width()` / `_height()` | Optional | Active framebuffer dimensions |
| `xapp_get_state_ptr()` / `_size()` | Optional | Byte offset & size of serializable state struct |
| `xapp_load_state(ptr, len)` | Optional | Restore previously persisted binary state (validate magic & version!) |
| `xapp_pause()` / `xapp_resume()` | Optional | Pause/resume lifecycle hooks |
| `xapp_resize(w, h)` | Optional | Dynamic framebuffer resize via `ResizeObserver` |

---

## Compiling Standalone C to WASM

<details>
<summary>Emscripten 3.1.6 Build Command</summary>

```bash
emcc my_app.c \
  -O3 \
  --no-entry \
  -sSTANDALONE_WASM \
  -sERROR_ON_UNDEFINED_SYMBOLS=0 \
  -sINITIAL_MEMORY=1048576 \
  -sTOTAL_STACK=65536 \
  -o my_app.wasm
```

> [!NOTE]
> Emscripten `3.1.6` uses `-sTOTAL_STACK=65536`. On newer Emscripten releases (`3.1.26+`), `-sSTACK_SIZE=65536` is supported as an alias.

</details>

---

## Quick Integration Example

```js
import { createDesktop } from './xwm.js';
import { createAppHost } from './xapp.js';

const wm = createDesktop(document.body, {
  workspaces: { count: 2, showPager: true },
});

const host = createAppHost(wm, {
  storageKey: 'my_xapp_v1',
  autoPauseOnMinimize: true,
  autoPauseOnWorkspaceHide: true,
  autoPauseOnTabHide: true,
  cacheModules: true,
});

host.registerWasmApp({
  id: 'wasm:demo',
  title: 'My WASM App',
  wasmUrl: new URL('./my_app.wasm', import.meta.url).href,
  width: 320,
  height: 240,
  pixelated: true,
});

wm.open('wasm:demo');
```

### Key `XAppHost` API

- **Registration & Inspection:** `registerWasmApp(def)`, `getInstance(id)`, `getRunningApps()`, `getMetrics()`
- **Execution Control:** `pause(id)`, `resume(id)`, `togglePause(id)`, `enterFullscreen(id)`, `exitFullscreen(id)`, `toggleFullscreen(id)`
- **Persistence:** `saveState(id)`, `loadSavedState(appId)`, `hasSavedState(appId)`, `clearSavedState(appId)`, `resetApp(id)`
- **Events (`host.on(name, fn)`):** `app:start`, `app:pause`, `app:resume`, `app:fullscreen`, `app:state-save`, `app:state-restore`, `app:close`, `metrics:change`
- **Helpers:** `encodeBytesBase64(bytes)`, `decodeBytesBase64(base64)`, `createAppHost(wm, options)`

---

## Security & Resource Isolation

- Zero `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, or `eval` across `xapp.js` and all bundled `apps/*/app.js`.
- `xapp.css` is fully scoped under `@layer xapp`, respects `high-contrast` and `@media (forced-colors: active)`, and avoids `100vw`.
- Each WASM module executes inside its own isolated `WebAssembly.Memory` linear memory instance; binary state saves enforce `maxSavedStateBytes` (default `2 MB`), and apps validate magic headers, version numbers, and lengths before restoring state.
