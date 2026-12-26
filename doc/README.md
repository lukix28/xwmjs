# xwmjs Documentation Hub (`v2.0.0`)

Welcome to the dedicated engineering documentation for **xwmjs** (`2.0.0`) — a zero-dependency, compositor-accelerated X11/EWMH desktop window manager built on native ES Modules (`xwm.js`, `xwm.css`, `xwm.d.ts`) and paired with a zero-dependency Node.js CORS/frame proxy server (`server.js`).

> [!IMPORTANT]
> **Hard Library Invariants:** `xwmjs` ships with zero external runtime or build dependencies, zero `innerHTML` / `outerHTML` / `eval` sinks, pure `@layer xwm` CSS encapsulation, zero `100vw` viewport locks, and strict z-index isolation across all overlay layers.

---

## Documentation Guides

| Guide | Audience | Coverage |
| :--- | :--- | :--- |
| **[Architecture & EWMH Engine](./architecture.md)** | Core integrators, UI architects | Compositor drag loop, Z-index budget (`1`..`3200`), virtual workspaces, shading, `alwaysOnTop`, `WM_TRANSIENT_FOR`, frameless CSD, Master-Stack & BSP tiling math |
| **[Extensions, Shortcuts & Frame IPC](./extensions-and-ipc.md)** | Plugin authors, dashboard developers | X11-style Window Atoms, Titlebar Extension Slots, Collapsible Chrome Drawers, `documentPictureInPicture` Pop-Out, `XGrabKey` global shortcuts, `Alt+Tab` HUD, `MessageChannel` iframe bridge |
| **[API Reference & v1→v2 Migration](./api-reference.md)** | Engineers & AI coding agents | Complete method signatures, `MountContext`, `WindowHandle`, `XwmEventMap`, `data-xwm-*` selectors, `--xwm-*` tokens, backward-compatible layout payloads |
| **[`xappjs` WebAssembly App Engine](./xappjs.md)** | WASM & game developers | `XAppHost` lifecycle, `xapp_abi_v1` imports/exports, Emscripten 3.1.6 build guide, memory reclamation, state persistence, and 4 bundled C→WASM apps (`examples/wasm-desktop.html`) |

---

## High-Level System Architecture

```mermaid
flowchart TB
    Host["Host Application / AI Agent"] --> Mode{"Initialization Mode"}
    Mode -->|"Zero-Boilerplate"| Mount["createDesktop / XWindowManager.mount"]
    Mode -->|"Bring-Your-Own-DOM"| BYOD["new XWindowManager(config)"]

    Mount --> Core["XWindowManager Core (xwm.js)"]
    BYOD --> Core

    subgraph Kernel["V3 Runtime Kernel (v2.0.0)"]
        Core --> WS["Workspaces & Sticky Layer"]
        Core --> EWMH["EWMH States (Shade / Above / Transient / CSD)"]
        Core --> Tiler["Tiling Engine (Grid / Master-Stack / BSP)"]
        Core --> Keys["XGrabKey Router & Alt+Tab HUD"]
        Core --> Plugins["Host Primitives (Atoms / Slots / Drawer / PiP)"]
        Core --> IPC["MessageChannel Iframe Bridge"]
        Core --> Telemetry["O(1) Telemetry Bus & Persistence"]
    end

    WS --> Chrome["Compositor DOM + @layer xwm (xwm.css)"]
    EWMH --> Chrome
    Tiler --> Chrome
    Plugins --> PipWin[["OS Document PiP Window"]]
    IPC <-->|"Port2 + CORS Shim"| Proxy[["Node.js Frame Proxy (server.js)"]]
    Telemetry --> Store[("localStorage / StorageAdapter")]

    click Core "https://github.com/lukix28/xwmjs/blob/main/xwm.js" "Open xwm.js"
    click Chrome "https://github.com/lukix28/xwmjs/blob/main/xwm.css" "Open xwm.css"
    click Proxy "https://github.com/lukix28/xwmjs/blob/main/server.js" "Open server.js"
```

---

## Feature Evolution & Release Checklist

- [x] **v1.0.0 — Core X11 Desktop Foundation:** Pointer-capture RAF drag & 8-direction resize, `@layer xwm` 8 Designs × 3 Themes, Start Menu (`Settings` & `Application Manager`), O(1) telemetry bus, desktop icons, custom wallpapers, context menus, and `server.js` proxy metrics.
- [x] **v1.1.0 — Host Extensions & OS Pop-Out (V2):** Per-window X11 Atoms (`_XWM_PERSIST_*`), Titlebar Extension Slots, Collapsible Chrome Drawer above `.xwm-body`, live-DOM `documentPictureInPicture` pop-out/redock, and `getDisplays()` multi-monitor introspection.
- [x] **v2.0.0 — EWMH Semantics, Workspaces, Shortcuts & IPC (V3):** Virtual workspaces (1–9) & sticky pinning, window shading, `alwaysOnTop` Z-bands (`1000..1899`), `WM_TRANSIENT_FOR` trees, frameless CSD dragging, `XGrabKey` global shortcuts + `Alt+Tab` MRU HUD, dedicated `MessageChannel` iframe IPC + proxy hotkeys, and Master-Stack / BSP auto-tiling.
- [x] **v2.1.0 — `xappjs` WebAssembly App Engine & Bundled C→WASM Suite:** Zero-dependency `xapp.js` / `xapp.css` / `xapp.d.ts` runtime with pause/resume, minimize/workspace/tab auto-pause, native fullscreen (+ maximize fallback), guaranteed resource reclamation on close, persistent binary/JSON state restore, live **WASM Resource Monitor** in [`examples/wasm-desktop.html`](../examples/wasm-desktop.html), and 4 standalone C→WASM apps (**Voxel Breakout**, **Life Lab**, **Mandelbrot Explorer**, **Synth Sequencer**).

---

## Quick Verification Checklist

<details>
  <summary><b>Expand local verification &amp; build-free development commands</b></summary>

```bash
# 1. Run full unit, integration, and proxy server test suite (zero dependencies)
npm test

# 2. Start the zero-dependency dev & wildcard CORS proxy server on 127.0.0.1:8080
npm run serve

# 3. Run strict TypeScript declaration verification
npx -y -p typescript tsc --noEmit --strict --target es2022 --module esnext --moduleResolution bundler test/types-check.ts
```

</details>
