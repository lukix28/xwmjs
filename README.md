# xwmjs

**Zero-dependency, compositor-accelerated X-Window desktop manager for native ES Modules.**

`xwmjs` gives engineering dashboards, telemetry consoles, and developer tools a crisp multi-window desktop in two drop-in files ([`xwm.js`](./xwm.js) and [`xwm.css`](./xwm.css)) — with no virtual DOM, no framework lock-in, and zero build step.

| Capability | Design Guarantee |
| :--- | :--- |
| **Bundle & Runtime** | Pure Vanilla ES Module + CSS3 (`0` dependencies, `0` build step) |
| **Geometry Performance** | `translate3d(...)` CSS vars, `ResizeObserver`-cached bounds, latest-coord RAF coalescing |
| **Isolation** | `@layer xwm` cascade scoping, `contain: layout style paint` on window bodies, `@container xwm-window` |
| **Telemetry Speed** | O(1) direct `textContent` updates with string deduplication, late-join hydration, and auto-cleanup |
| **Design & Theme System** | 8 Designs (`industrial`, `classic`, `minimal`, `terminal`, `fluent`, `macos`, `retro-cde`, `nyancat`) × 3 Themes (`dark`, `light`, `high-contrast`) |
| **Built-In System Apps** | Windows-style Start Menu with default **Settings** & **Application Manager** (add any URL with auto `<title>` + favicon) |
| **Wildcard CORS & Frame Proxy** | Zero-dependency [`server.js`](./server.js) (`npm run serve`) enabling cross-domain sites inside XWM windows/iframes |
| **V2 Host Extension Primitives** | Per-window X11-style Atoms (`_XWM_PERSIST_*`), Titlebar Slots, and Collapsible Chrome Drawers above `.xwm-body` |
| **OS Pop-Out & Multi-Display** | Live-DOM `documentPictureInPicture` window detachment/redock with style sync + `getDisplays()` introspection |
| **V3 Workspaces & EWMH Chrome** | Virtual workspaces (1–9), sticky windows, shading, `alwaysOnTop` z-bands, `transientFor` hierarchies, frameless CSD |
| **Shortcuts, IPC & Tiling** | Global `XGrabKey` router (`Alt+Tab` MRU HUD), `MessageChannel` iframe bridge, Master-Stack & BSP auto-tiling |
| **WebAssembly App Engine (`xappjs`)** | Drop-in [`xapp.js`](./xapp.js) + [`xapp.css`](./xapp.css) hosting C→WASM apps with pause/fullscreen, memory freeing on close & saved state restore ([`wasm-desktop.html`](./examples/wasm-desktop.html), [`doc/xappjs.md`](./doc/xappjs.md)) |
| **Security** | Zero `innerHTML` / `outerHTML` / `eval` sinks anywhere — 100% Trusted Types & strict-CSP safe |
| **Human & Agent Ergonomics** | Dual initialization (`createDesktop` + Bring-Your-Own-DOM), [`xwm.d.ts`](./xwm.d.ts), [`llms.txt`](./llms.txt), [`./doc/`](./doc/README.md), `getSnapshot()` |

---

## How to Include & Setup

Choose any of the three standard zero-config inclusion methods below.

### Option A — Copy 2 Files (Zero Tooling)

Copy [`xwm.js`](./xwm.js) and [`xwm.css`](./xwm.css) (plus [`xwm.d.ts`](./xwm.d.ts) if your editor or project uses TypeScript checking) directly into your project's static assets directory:

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="color-scheme" content="dark light" />
  <title>Desktop Console</title>
  <link rel="stylesheet" href="./xwm.css" />
</head>
<body>
  <script type="module">
    import { createDesktop } from './xwm.js';
    // ...initialize desktop
  </script>
</body>
</html>
```

### Option B — CDN + Import Map (No Local Files)

Load directly in any browser using an Import Map over HTTPS with SRI or pinned versions:

```html
<meta name="color-scheme" content="dark light" />
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/xwmjs@2.0.0/xwm.css" />
<script type="importmap">
  {
    "imports": {
      "xwmjs": "https://cdn.jsdelivr.net/npm/xwmjs@2.0.0/xwm.js"
    }
  }
</script>
<script type="module">
  import { createDesktop, XWindowManager } from 'xwmjs';
</script>
```

### Option C — Package Install (`npm` / Bundlers)

```bash
npm install xwmjs
```

```javascript
import 'xwmjs/css';
import { createDesktop, XWindowManager } from 'xwmjs';
```

---

## Quick Start

### 1. Zero-Boilerplate Fullscreen Desktop (`createDesktop`)

`createDesktop(target, options)` scaffolds the semantic shell, live ARIA announcer, launcher menu, taskbar, and tray automatically:

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="color-scheme" content="dark light" />
  <title>xwmjs Quickstart</title>
  <link rel="stylesheet" href="./xwm.css" />
</head>
<body>
  <script type="module">
    import { createDesktop } from './xwm.js';

    const wm = createDesktop(document.body, {
      storageKey: 'my_console_layout_v1',
      defaultApps: ['runtime'],
      trayBadges: [
        { label: 'FPS', telemetryKey: 'js_fps', initialValue: '--' },
        { label: 'SRV', telemetryKey: 'srv_rtt', initialValue: '--ms' },
      ],
    });

    wm.registerApp({
      id: 'runtime',
      title: 'Runtime Telemetry',
      category: 'SYS',
      defaultRect: { x: 24, y: 24, w: 540, h: 320 },
      onMount(body, ctx) {
        const val = document.createElement('strong');
        body.append('Server RTT: ', val);
        ctx.bindTelemetry('srv_rtt', val);
      },
    });

    wm.restoreLayout(['runtime']);
    wm.pushTelemetry('srv_rtt', '1.4ms');
  </script>
</body>
</html>
```

### 2. Embedded Inside an Existing Page

Pass any sized container element (or selector) instead of `document.body`. `xwmjs` automatically avoids creating duplicate `<main>` landmarks or locking `document.body` scroll:

```javascript
import { createDesktop } from './xwm.js';

const wm = createDesktop('#panel-slot', {
  fullscreen: false,
  theme: 'light',
  panelPosition: 'top',
});
```

### 3. Bring-Your-Own-DOM Mode (Custom Shell Markup)

<details>
  <summary><b>Expand full Bring-Your-Own-DOM markup &amp; constructor setup</b></summary>

If you manage your own HTML structure, pass element references to `new XWindowManager(...)`. `xwmjs` enhances them non-destructively with `.xwm-*` classes and `data-xwm-*` hooks:

```html
<div id="xwm-root">
  <main id="xwm-workspace"></main>
  <div id="xwm-start-menu" hidden></div>
  <footer id="xwm-panel">
    <button type="button" id="xwm-start-btn">APPS</button>
    <div id="xwm-taskbar"></div>
    <div id="xwm-tray">
      <span class="xwm-tray-badge">RTT <strong id="tel-rtt">--ms</strong></span>
      <button type="button" class="xwm-panel-action" id="btn-tile">TILE</button>
    </div>
  </footer>
</div>

<script type="module">
  import { XWindowManager } from './xwm.js';

  const wm = new XWindowManager({
    root: document.getElementById('xwm-root'),
    workspace: document.getElementById('xwm-workspace'),
    taskbar: document.getElementById('xwm-taskbar'),
    startBtn: document.getElementById('xwm-start-btn'),
    startMenu: document.getElementById('xwm-start-menu'),
  });

  wm.bindTelemetry('srv_rtt', document.getElementById('tel-rtt'));
  document.getElementById('btn-tile').addEventListener('click', () => wm.tileWindows());
</script>
```

</details>

---

## For AI Coding & Browser Agents

> [!IMPORTANT]
> Read [`doc/README.md`](./doc/README.md) for full architecture, EWMH semantics, `MessageChannel` IPC, and Master-Stack/BSP tiling guides, [`llms.txt`](./llms.txt) for a compact AI agent contract, and [`xwm.d.ts`](./xwm.d.ts) for strict TypeScript types.

### Engineering Invariants for Generated Code

| Rule | Why It Matters | Pattern to Follow |
| :--- | :--- | :--- |
| **No `innerHTML` sinks** | `xwmjs` is strict-CSP / Trusted-Types compatible | Use `document.createElement`, `textContent`, `replaceChildren()` |
| **No emojis in UI chrome** | Preserves high-density engineering aesthetic | Use crisp ASCII (`APPS`, `::`, `_`, `[]`, `=`, `x`, `TILE`) |
| **Never use `100vw`** | Prevents horizontal scrollbar blowout | Keep `width: 100%` and scroll inside `.xwm-body` only |
| **Leak-free window teardown** | Closing windows must release timers & telemetry refs | Use `ctx.bindTelemetry(key, el)` and `ctx.signal` |
| **Never mutate geometry CSS directly** | Bypasses clamping, events, and persistence | Always call `wm.setRect(winId, rect)` or `ctx.setRect(rect)` |

### Canonical App Module Pattern

```javascript
wm.registerApp({
  id: 'worker-logs',
  title: 'Worker Stream',
  category: 'LOG',
  singleton: false,
  defaultRect: { x: 40, y: 40, w: 480, h: 300 },
  serializeState(body) {
    return { filter: body.querySelector('input')?.value ?? '' };
  },
  onMount(body, ctx) {
    const input = document.createElement('input');
    input.value = ctx.savedState?.filter ?? '';
    const metric = document.createElement('strong');
    body.append(input, metric);

    // Auto-unbinds when this window closes
    ctx.bindTelemetry('worker_rps', metric, { format: (n) => `${n} req/s` });

    // Auto-aborts timers/listeners/fetches when this window closes
    const timer = setInterval(() => {
      ctx.pushTelemetry('worker_rps', Math.round(120 + Math.random() * 40));
    }, 1000);
    ctx.signal.addEventListener('abort', () => clearInterval(timer));
  },
});
```

### Deterministic DOM Hooks & Runtime Introspection

Browser automation and E2E agents can locate every shell part reliably without brittle CSS class coupling via `data-xwm-*` attributes and inspect state via `wm.getSnapshot()`:

| Selector | Target Element |
| :--- | :--- |
| `[data-xwm-root]` | Root shell (`data-xwm-theme`, `data-xwm-fullscreen`, `data-xwm-panel-pos`) |
| `[data-xwm-workspace]` | Clamped desktop canvas container |
| `[data-xwm-desktop-icons]` | Interactive desktop icon layer (`role="listbox"`) |
| `[data-xwm-desktop-icon="<appId>"]` | Draggable desktop shortcut button (`role="option"`, `aria-selected`) |
| `[data-xwm-start-btn]` / `[data-xwm-start-menu]` | Launcher button (`aria-expanded`) and menu container |
| `[data-xwm-start-app="<appId>"]` | Launcher button for a specific registered app |
| `[data-xwm-window="<winId>"]` | Window shell (`role="dialog"`, `data-xwm-app`, `data-mode`, `data-popped-out`) |
| `[data-xwm-titlebar-slots="<winId>"]` | Host extension slot bar between title and controls (`[data-xwm-slot="<slotId>"]`) |
| `[data-xwm-drawer="<winId>"]` | Collapsible chrome drawer below titlebar and above `.xwm-body` |
| `[data-xwm-popout-placeholder="<winId>"]` | Workspace placeholder shown while live `win.body` is detached in Document PiP |
| `[data-xwm-body="<winId>"]` | Isolated scrollable app mount container |
| `[data-xwm-act="popout\|move\|min\|max\|close"]` | Window header drag/dock handle, optional PiP toggle (`[^]`), and action buttons |
| `[data-xwm-resize="n\|s\|e\|w\|ne\|nw\|se\|sw"]` | 8-direction resize handles |
| `[data-xwm-task="<winId>"]` | Persistent taskbar toggle pill (`aria-pressed`) |
| `[data-xwm-tray-menu-btn]` / `[data-xwm-tray-menu]` | Right-tray layout/reset menu trigger and popup |
| `[data-xwm-tray-clock]` | Informational live clock (`[data-xwm-clock-time]`) and date (`[data-xwm-clock-date]`) |
| `[data-xwm-context-menu]` | Custom desktop/window/panel context menu (`data-xwm-context-kind`, `data-xwm-context-win`) |
| `[data-xwm-dock-menu="<winId>"]` | Single-pointer dock/reposition popup menu |

<details>
  <summary><b>Click to expand <code>wm.getSnapshot()</code> JSON schema example</b></summary>

```json
{
  "version": "2.0.0",
  "storageVersion": 1,
  "theme": "dark",
  "bounds": { "width": 1280, "height": 764 },
  "focusedId": "metrics",
  "apps": [
    {
      "id": "metrics",
      "title": "Runtime & Server Telemetry",
      "category": "SYS",
      "singleton": true,
      "defaultRect": { "x": 16, "y": 16, "w": 620, "h": 330 }
    }
  ],
  "windows": [
    {
      "id": "metrics",
      "appId": "metrics",
      "title": "Runtime & Server Telemetry",
      "x": 16,
      "y": 16,
      "w": 620,
      "h": 330,
      "zIndex": 14,
      "mode": "normal",
      "prevMode": "normal",
      "focused": true,
      "drawerOpen": false,
      "poppedOut": false,
      "atoms": {}
    }
  ],
  "telemetry": {
    "js_fps": "60",
    "srv_rtt": "1.2ms",
    "tray_heap": "18.4M"
  }
}
```

</details>

---

## Architecture & Performance

### Runtime Component Topology

```mermaid
flowchart LR
    Consumer["Host App or AI Agent"] --> Init{"Initialization Mode"}
    Init -->|"Zero-Boilerplate"| Mount["createDesktop / XWindowManager.mount"]
    Init -->|"Bring-Your-Own-DOM"| BYOD["new XWindowManager(config)"]
    Mount --> Core["XWindowManager (extends EventTarget)"]
    BYOD --> Core

    subgraph Runtime["xwm.js Single-File ES Module (v1.1.0)"]
        Core --> Registry["App Registry & Window Lifecycle"]
        Core --> Geometry["Pointer Capture + RAF Geometry"]
        Core --> Layouts["Layouts: Tile / Cascade / Snap"]
        Core --> Telemetry["O(1) Telemetry Bus + Dedupe"]
        Core --> Plugins["V2 Primitives: Atoms / Slots / Drawer"]
        Core --> PiP["Browser PiP Pop-Out & Displays"]
        Core --> Storage["Debounced Layout Persistence"]
    end

    Geometry --> DOM["Persistent Window DOM (--xwm-x/y/w/h, translate3d)"]
    Plugins --> DOM
    PiP --> OSWin[["OS Document PiP Window"]]
    DOM --> CSS["xwm.css (@layer xwm, contain, @container xwm-window)"]
    Storage --> Store[("localStorage or Custom StorageAdapter")]
    click Core "https://github.com/lukix28/xwmjs/blob/main/xwm.js" "View Runtime Source"
    click CSS "https://github.com/lukix28/xwmjs/blob/main/xwm.css" "View Stylesheet Source"
```

### Zero-Reflow Pointer-Capture Drag Loop

Dragging and 8-direction resizing avoid synchronous layout reads during motion by caching workspace bounds via `ResizeObserver`, coalescing pointer events to the latest pointer coordinates per animation frame, and disabling pointer events on embedded `<iframe>` elements only during active interactions.

```mermaid
sequenceDiagram
    participant User as Pointer Input
    participant Header as ".xwm-titlebar"
    participant WM as "XWindowManager"
    participant Win as ".xwm-window (CSS Vars)"

    User->>Header: pointerdown (button === 0)
    Header->>Header: setPointerCapture(pointerId)
    WM->>WM: syncBounds() once + record startX/Y
    loop Each pointermove while dragging
        User->>Header: pointermove (clientX, clientY)
        Header->>WM: store latestX, latestY (no layout read)
        Note over WM: Schedule single requestAnimationFrame
        WM->>Win: set --xwm-x / --xwm-y (translate3d)
    end
    User->>Header: pointerup / lostpointercapture
    WM->>WM: cancel pending RAF + flush final move + debounced saveLayout()
```

### Window Mode State Machine

```mermaid
stateDiagram-v2
    [*] --> normal : open(appId, overrides)
    normal --> minimized : setMode('minimized')
    normal --> maximized : setMode('maximized')
    maximized --> normal : setMode('normal') / toggleMaximize()
    maximized --> minimized : setMode('minimized')
    minimized --> normal : restore (prevMode = normal)
    minimized --> maximized : restore (prevMode = maximized)
    normal --> closing : close(winId)
    minimized --> closing : close(winId)
    maximized --> closing : close(winId)
    closing --> normal : canceled by onBeforeClose or window:beforeclose
    closing --> [*] : abort ctx.signal + cleanup + remove DOM
```

### V2 Host Extensions & Document PiP Pop-Out Flow

```mermaid
flowchart LR
    subgraph Win[".xwm-window (3-Row Grid)"]
        TB["Row 1: .xwm-titlebar + .xwm-titlebar-slots"]
        DR["Row 2: .xwm-drawer (fit-content 45%)"]
        BD["Row 3: .xwm-body (isolated app DOM)"]
    end

    Atoms[("Window Atoms Map")] --> Win
    BD -->|"wm.popOut(winId)"| PiPRoot["OS PiP Window (.xwm-pip-root)"]
    Win -.->|"Shows [DETACHED WINDOW]"| PH[".xwm-popout-placeholder (FOCUS / REDOCK)"]
    PiPRoot -->|"REDOCK / pagehide / close()"| BD
```

> [!NOTE]
> Moving the live `.xwm-body` node into `documentPictureInPicture` preserves active `ctx.bindTelemetry` targets, event listeners, and canvas contexts while keeping `.xwm-titlebar-slots` and `.xwm-drawer` safely in the host chrome.

### Container-Query Responsive Window Apps

Every `.xwm-body` defines `contain: layout style paint; container-type: inline-size; container-name: xwm-window;`. Apps adapt to their own window width using native CSS container queries instead of JS `ResizeObserver` callbacks or viewport media queries:

```css
.my-cards {
  display: grid;
  grid-template-columns: 1fr;
  gap: 8px;
}

@container xwm-window (min-width: 500px) {
  .my-cards {
    grid-template-columns: repeat(3, 1fr);
  }
}
```

---

## API Reference

> [!TIP]
> All public interfaces are strictly typed in [`xwm.d.ts`](./xwm.d.ts) and verified with `tsc --strict`. Expand the sections below for full tables.

<details>
  <summary><b>Constructor &amp; Mount Options</b></summary>

| Option | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `root` | `HTMLElement` | Parent of `workspace` | Shell container (BYOD mode only) |
| `workspace` | `HTMLElement` | **Required (BYOD)** | Window bounding container |
| `taskbar` / `startBtn` / `startMenu` / `tray` / `panel` / `announcer` | `HTMLElement \| null` | `null` | Optional custom shell element hooks |
| `theme` | `'dark' \| 'light' \| 'high-contrast'` | `'dark'` | Active polarity/contrast on `[data-xwm-theme]` |
| `design` | `'industrial' \| 'classic' \| 'minimal' \| 'terminal' \| 'fluent' \| 'macos' \| 'retro-cde' \| 'nyancat'` | `'industrial'` | Active visual Design on `[data-xwm-design]` |
| `panelPosition` | `'bottom' \| 'top'` | `'bottom'` | Positions the panel bar at bottom or top |
| `systemApps` | `boolean \| { settings?, appManager? }` | `true` | Registers default Start Menu `Settings` & `Application Manager` |
| `proxyUrl` | `string \| null` | `'/__xwm_proxy'` (HTTP/S) | Base URL for the CORS/frame proxy (`null` disables) |
| `desktopIcons` | `boolean \| DesktopIconsOption` | `true` | Enables desktop shortcuts (`show`, `includeSystem`, `arrange`, `cellWidth`, `cellHeight`) |
| `desktopBackground` | `{ color?, image?, fit? }` | `{ fit: 'cover' }` | Initial custom background color, wallpaper image URL/Data URI, and fit mode |
| `fullscreen` | `boolean` | Auto (`true` on `body`) | Locks host container to `100dvh` when `true` |
| `storageKey` | `string` | `'xwm_desktop_layout_v1'` | Key used when persisting layout JSON |
| `storage` | `StorageAdapter \| null` | `localStorage` | Custom storage adapter or `null` to disable |
| `minWidth` / `minHeight` | `number` | `260` / `160` | Global minimum window dimensions (px) |
| `cascadeOffset` | `number` | `24` | Auto-cascade offset when `x`/`y` are omitted |
| `keyboardStep` | `number` | `16` | Default Arrow-key move step in pixels |
| `saveDebounceMs` | `number` | `120` | Debounce delay for layout saves (`0` = sync) |
| `trayBadges` | `TrayBadgeConfig[]` | `[]` | (`mount` only) Declarative telemetry badges |
| `trayActions` | `TrayActionConfig[]` | `[]` | (`mount` only) Declarative tray action buttons |
| `showTrayMenu` / `showClock` | `boolean` | `true` | (`mount` only) Enables tray window-layout menu icon and live clock/date |
| `clockFormat` | `'24h' \| '12h'` | `'24h'` | Time format rendered in `[data-xwm-tray-clock]` |
| `defaultApps` / `onResetLayout` | `string[]` / `(wm) => void` | Auto from `restoreLayout` | Default apps or callback used by Reset Layout in menus |
| `contextMenu` | `boolean \| ContextMenuBuilder` | `true` | Enables/customizes desktop & window-frame right-click menus (`Ctrl + Right-Click` opens native browser menu) |
| `showPopOutButton` | `boolean` | `false` | Adds optional `[^]` Document Picture-in-Picture toggle in window controls |
| `workspaces` | `number \| WorkspaceConfig` | `1` | Configures 1–9 virtual workspaces, ASCII pager visibility, and taskbar filtering |
| `shortcuts` | `boolean \| ShortcutConfig` | `true` | Enables global shortcut router (`Alt+Tab` MRU HUD, snap keys, workspace switch) |
| `tilingMode` / `masterRatio` / `tilingGap` | `TilingMode` / `number` | `'floating'` / `0.55` / `0` | Configures Master-Stack, BSP, or Grid dynamic auto-tiling layout behavior |

</details>

<details>
  <summary><b>XWindowManager Methods</b></summary>

| Method | Returns | Description |
| :--- | :--- | :--- |
| `XWindowManager.mount(target?, options?)` | `XWindowManager` | Builds shell DOM and mounts desktop (`createDesktop` alias) |
| `registerApp(appDef)` | `this` | Registers app definition and updates launcher menu |
| `unregisterApp(appId, { closeOpen? })` | `boolean` | Removes app and optionally force-closes open windows |
| `getApps({ includeSystem? })` | `AppSummary[]` | Lists registered apps (pass `{ includeSystem: false }` for user apps only) |
| `open(appId, overrides?)` | `WindowHandle` | Opens window or restores/focuses existing singleton |
| `close(winId, { force? })` | `boolean` | Runs cancelable close hooks, aborts `ctx.signal`, cleans up |
| `focus(winId)` | `boolean` | Raises and focuses window in O(1) time |
| `setMode(winId, mode)` | `void` | Switches `'normal'`, `'minimized'`, or `'maximized'` |
| `toggleMinimize(winId)` / `toggleMaximize(winId)` | `void` | Toggles window state or brings unfocused window forward |
| `setTitle(winId, title)` | `void` | Updates header, taskbar pill, and ARIA labels in O(1) |
| `setRect(winId, rect)` / `getRect(winId)` | `void` / `WindowRect \| null` | Clamped programmatic move/resize or geometry read |
| `getWindow(winId)` | `WindowHandle \| null` | Returns live handle for an open window |
| `setAtom(winId, key, val, { persist? })` | `boolean` | Sets X11-style per-window atom (`_XWM_PERSIST_*` or `{ persist: true }` saves in layout) |
| `getAtom(winId, key)` / `hasAtom` / `deleteAtom` / `getAtoms` | `unknown` / `boolean` / `Record` | Inspects or deletes per-window property atoms |
| `mountTitlebarSlot(winId, slotId, renderFn)` | `() => void` | Mounts custom UI inside `[data-xwm-titlebar-slots]`; auto-teardown on close |
| `unmountTitlebarSlot(winId, slotId)` | `boolean` | Manually unmounts a titlebar slot |
| `setWindowDrawer(winId, nodeOrNull, { open? })` | `boolean` | Sets/clears collapsible drawer below titlebar without touching `.xwm-body` |
| `toggleWindowDrawer(winId, forceOpen?)` / `isWindowDrawerOpen(winId)` | `boolean` | Toggles or inspects drawer open state |
| `canPopOut()` / `isPoppedOut(winId)` | `boolean` | Checks Document Picture-in-Picture support or detached window state |
| `popOut(winId, opts?)` / `redock(winId)` | `Promise<Window>` / `boolean` | Moves live `win.body` into OS floating PiP window with style sync and auto-redock |
| `getDisplays()` | `Promise<DisplayInfo[]>` | Queries `getScreenDetails()` displays with `screen` fallback |
| `setWorkspaceCount(n)` / `switchWorkspace(i)` / `setWindowSticky` | `void` / `boolean` | Virtual workspace pager, non-destructive switching, and cross-workspace sticky windows |
| `setShaded` / `toggleShade` / `setAlwaysOnTop` / `getTransientChildren` | `boolean` / `string[]` | EWMH shading (`data-shaded`), `1000..1899` always-on-top layer, and `WM_TRANSIENT_FOR` trees |
| `registerShortcut` / `unregisterShortcut` / `getShortcuts` | `() => void` / `ShortcutSummary[]` | Canonical `XGrabKey`-style global shortcut router and `Alt+Tab` MRU switcher HUD |
| `attachIframeBridge` / `sendWindowMessage` | `() => void` / `boolean` | Dedicated `MessageChannel` IPC bridge (focus, hotkey passthrough, errors, atoms) |
| `tileWindows(strategy?, opts?)` / `setTilingMode` / `setMasterRatio` / `setWindowFloating` | `void` / `boolean` | `'grid'`, `'horizontal'`, `'vertical'`, `'master-stack'`, `'bsp'`, gaps, and auto-tiling |
| `snapWindow(winId, zone)` | `void` | Docks to `'left'`, `'right'`, `'top'`, `'bottom'`, quadrants, `'center'`, `'maximize'` |
| `tileWindows(strategy?)` | `void` | Non-overlapping `'grid'`, `'horizontal'`, or `'vertical'` layout |
| `cascadeWindows(step?)` | `void` | Cascades visible windows diagonally |
| `minimizeAll()` / `closeAll({ force? })` | `void` | Batch minimize or close all open windows |
| `bindTelemetry(key, el, { format? })` | `() => void` | Binds DOM node with cached replay; returns `unbind()` |
| `pushTelemetry(key, value)` | `void` | Deduplicating O(1) DOM update across bound nodes |
| `pushTelemetryBatch(record)` / `getTelemetry(key)` | `void` / `unknown` | Batch update or read cached telemetry value |
| `exportLayout()` / `importLayout(payload, fallbacks?)` | `LayoutPayload` / `boolean` | JSON layout export and import |
| `saveLayout({ immediate? })` / `restoreLayout(fallbacks?)` / `resetLayout(defaults?)` | `void` / `boolean` / `void` | Storage persistence lifecycle |
| `setTheme(theme)` / `getTheme()` | `void` / `ThemeName` | Runtime color polarity & high-contrast switching |
| `setDesign(design)` / `getDesign()` | `void` / `DesignName` | Runtime visual Design switching across 8 presets |
| `getAvailableDesigns()` / `getAvailableThemes()` | `string[]` | Lists all built-in Design and Theme names |
| `setPanelPosition(pos)` / `getPanelPosition()` | `void` / `PanelPosition` | Moves taskbar between `'bottom'` and `'top'` without reloading iframes |
| `setProxyUrl(url)` / `getProxyUrl()` | `void` / `string \| null` | Updates or disables the CORS/frame proxy endpoint |
| `addWebApp(config)` | `Promise<WebAppEntry>` | Resolves `<title>` + favicon via proxy, registers & persists a site as an app |
| `registerWebApp(def)` / `removeWebApp(appId)` / `getWebApps()` | `WebAppEntry` / `boolean` / `WebAppEntry[]` | Synchronous web-app registration, removal, and inspection |
| `arrangeDesktopIcons(strategy?)` | `void` | Auto-arranges visible desktop shortcuts into `'column'` or `'row'` grid |
| `setDesktopIconsVisible(v)` / `getDesktopIconsVisible()` | `void` / `boolean` | Shows or hides the desktop icons layer (`${storageKey}:prefs`) |
| `setDesktopIconPinned(appId, p)` / `isDesktopIconPinned(appId)` | `void` / `boolean` | Pins or hides any registered app shortcut on the desktop |
| `setDesktopIconPosition(appId, pos)` / `getDesktopIcons()` | `void` / `DesktopIconEntry[]` | Sets clamped shortcut coordinates or reads all visible desktop icons |
| `setDesktopBackground(opts)` / `resetDesktopBackground()` / `getDesktopBackground()` | `{ ok, error? }` / `DesktopBackgroundState` | Sets custom color, wallpaper image URL/Data URI, and fit (`'cover'\|'contain'\|'tile'\|'center'\|'stretch'`) |
| `openContextMenu(opts)` / `closeContextMenu()` | `HTMLElement \| null` / `void` | Programmatically open or dismiss custom context menus |
| `getSnapshot()` / `getElements()` | `DesktopSnapshot` / `ShellElements` | Introspection JSON and DOM node references |
| `on(eventName, handler, options?)` | `() => void` | Typed event subscription returning unsubscribe callback |
| `announce(message)` | `void` | Sends message to centralized `aria-live="polite"` region |
| `destroy({ removeDom? })` | `void` | Closes windows, disconnects observers, aborts global listeners |

</details>

<details>
  <summary><b>MountContext (<code>ctx</code> passed to <code>onMount</code>) &amp; Events</b></summary>

`MountContext`:
- `winId`, `appId`, `wm`, `el`, `body`, `props`, `savedState`, `signal` (`AbortSignal` aborted on close)
- `setTitle(title)`, `close({ force? })`, `focus()`, `minimize()`, `maximize()`, `restore()`, `setRect(rect)`, `getRect()`
- `setAtom(key, val, opts?)`, `getAtom(key)`, `hasAtom(key)`, `deleteAtom(key)`, `getAtoms()`
- `mountTitlebarSlot(slotId, renderFn)`, `unmountTitlebarSlot(slotId)`, `setWindowDrawer(el, opts?)`, `toggleWindowDrawer(force?)`, `isWindowDrawerOpen()`
- `popOut(opts?)`, `redock()`, `isPoppedOut()`
- `moveToWorkspace(index)`, `setSticky(bool)`, `setShaded(bool)`, `toggleShade()`, `setAlwaysOnTop(bool)`, `setFloating(bool)`, `attachIframeBridge(iframe, opts?)`, `sendMessage(type, payload?)`
- `bindTelemetry(key, el, opts?)` (automatically unbound when window closes!), `pushTelemetry(key, value)`
- `onResize(fn)`, `onFocus(fn)`, `onBlur(fn)`, `onBeforeClose(fn)`, `onDestroy(fn)`

Dispatched `CustomEvent` names on `wm` (`wm.on(event, e => e.detail)`):
`app:register`, `app:unregister`, `window:open`, `window:beforeclose` (cancelable via `e.preventDefault()`), `window:close`, `window:focus`, `window:blur`, `window:move`, `window:resize`, `window:mode`, `window:atom`, `window:drawer`, `window:popout`, `window:redock`, `workspace:change`, `window:workspace`, `window:shade`, `window:layer`, `window:ipc`, `layout:tile`, `layout:mode`, `layout:save`, `layout:restore`, `telemetry:update`, `theme:change`, `design:change`, `panel:change`, `proxy:change`, `webapp:add`, `webapp:remove`, `icons:change`, `background:change`, `contextmenu:open`, `destroy`.

</details>

### Host-Plugin Extension Recipe (V2)

Attach host metadata via Window Atoms, render a toggle in `.xwm-titlebar-slots`, and control an interactive parent-DOM drawer above `.xwm-body`:

```javascript
const handle = wm.open('worker-logs', {
  atoms: { _XWM_PERSIST_cluster: 'eu-central-1' },
});

const toggleBtn = document.createElement('button');
toggleBtn.type = 'button';
toggleBtn.className = 'xwm-btn';
toggleBtn.textContent = 'INFO';
toggleBtn.addEventListener('click', () => handle.toggleWindowDrawer());
handle.mountTitlebarSlot('cluster-badge', (slotEl) => {
  slotEl.appendChild(toggleBtn);
});

const drawer = document.createElement('div');
drawer.textContent = `Cluster: ${handle.getAtom('_XWM_PERSIST_cluster')}`;
handle.setWindowDrawer(drawer, { open: true });
```

---

## Designs, Themes & Built-In System Tools

`xwm.css` wraps every rule inside `@layer xwm` and separates **Design** (`data-xwm-design`) from **Color Mode / Contrast** (`data-xwm-theme`), giving 24 orthogonal combinations:

| Design (`setDesign`) | Visual Character | Supports `dark` / `light` / `high-contrast` |
| :--- | :--- | :---: |
| `industrial` (default) | Flat `1px` dot-grid engineering console, `0px` radius | Yes |
| `classic` | Win95/NT 3D chamfered bevel chrome & classic teal/slate canvas | Yes |
| `minimal` | Clean editorial flat chrome, subtle `4px` radius, calm neutrals | Yes |
| `terminal` | Pure monospace CRT/TUI console with subtle scanlines | Yes |
| `fluent` | Structured Win11-style chrome (`8px` radius, layered elevation) | Yes |
| `macos` | Left-side traffic-light controls, centered title, `10px` radius | Yes |
| `retro-cde` | Sculpted Motif/CDE workstation bevels & amber/sandstone tones | Yes |
| `nyancat` | Cosmic pixel starfield canvas & 6-band rainbow accent stripe | Yes |

Three polarity/contrast presets apply orthogonally via `wm.setTheme(...)` or `data-xwm-theme`:

- `dark` (default): dark desktop & window surfaces (`color-scheme: dark`)
- `light`: daylight surface palette (`color-scheme: light`)
- `high-contrast`: overrides colors across **every** Design to pure `#000000` / `#ffffff` / `#ffd400` with zero decorative patterns and `@media (forced-colors: active)` support

### Default Start Menu System Tools (`Settings` & `Application Manager`)

Like Windows, the Start Menu renders user/web apps in a scrollable top list and pins built-in system tools in the bottom footer (opt out via `systemApps: false`):

- **Settings (`xwm:settings`)**: Switch between all 8 Designs, toggle `Dark` / `Light` / `High Contrast`, set a **custom desktop background color** and upload a **custom wallpaper image** (`cover` / `contain` / `tile` / `center` / `stretch`, auto-optimized for `localStorage`), toggle or arrange **Desktop Icons**, move the panel (`Bottom` / `Top`), trigger layout actions (`Tile` / `Cascade`), and configure/test the CORS proxy endpoint. Preferences persist under `${storageKey}:prefs` and `${storageKey}:wallpaper`.
- **Desktop Icons (`[data-xwm-desktop-icons]`)**: User apps (`system: false`) and web apps added via **Application Manager** automatically render as interactive desktop shortcuts (single-click select, double-click / `Enter` open, free drag clamped to workspace, spatial arrow-key navigation, `Alt + Arrow` nudging, right-click `Open` / `Pin` / `Remove` / `Arrange Icons`). Right-click any entry in `APPS` to pin/unpin `Settings` or `Application Manager` to the desktop; icon coordinates & pins persist under `${storageKey}:icons`.
- **Application Manager (`xwm:app-manager`)**: Add any website URL as a persistent desktop application. Leave **App Name** blank to auto-detect the remote page's `<title>` and load its favicon as the app icon across the Start Menu, window titlebar, and taskbar pill.

```javascript
// Programmatic equivalent of adding a site in Application Manager
const app = await wm.addWebApp({
  url: 'https://example.com',
  // title omitted -> auto-detected from remote <title>
  // icon omitted -> auto-discovered favicon via proxy
  useProxy: true,
  open: true,
});
```

### Node.js Dev/Test Server & Wildcard CORS Proxy (`server.js`)

Run `npm run serve` (`node server.js`) to serve static files on `http://127.0.0.1:8080` alongside built-in wildcard CORS and frame-proxy endpoints (`/__xwm_proxy/*`):

| Endpoint | Purpose |
| :--- | :--- |
| `GET /__xwm_proxy/health` | Proxy health probe (`{ ok: true }`) used by `Settings -> TEST` |
| `GET /__xwm_proxy/metrics` | Live Node.js process, V8 heap, event-loop delay/utilization (`delayMeanMs`, `delayP95Ms`, `utilizationPct`), OS load/memory, and HTTP traffic counters |
| `GET /__xwm_proxy/meta?url=<url>` | Fetches HTML metadata and returns `{ title, faviconUrl, proxiedFaviconUrl }` |
| `ALL /__xwm_proxy/frame?url=<url>` | Strips `X-Frame-Options` / `CSP` / `CORP`, injects `<base>` & navigation/CORS shim so external sites render cleanly inside XWM iframes |
| `ALL /__xwm_proxy/raw?url=<url>` | Raw wildcard CORS passthrough (`Access-Control-Allow-Origin: *`) for favicons, assets, and APIs (shorthand: `/__xwm_proxy/https://...`) |

> [!WARNING]
> [`server.js`](./server.js) is a **local development and testing server** bound to `127.0.0.1` by default. Do **not** expose an unauthenticated wildcard CORS/frame proxy to the public internet without authentication and an explicit upstream allowlist.

Because all rules live inside `@layer xwm`, unlayered CSS or custom tokens on `.xwm-root` override defaults cleanly without `!important`:

```css
.xwm-root {
  --xwm-border-focus: #10b981;
  --xwm-accent: #10b981;
  --xwm-titlebar-h: 34px;
}
```

<details>
  <summary><b>Click to expand full <code>--xwm-*</code> CSS custom property table</b></summary>

| Token | Default (`dark`) | Purpose |
| :--- | :--- | :--- |
| `--xwm-bg-desktop` | `#0b0d12` | Workspace background color |
| `--xwm-bg-surface` | `#11151d` | Window surface & control background |
| `--xwm-bg-elevated` | `#171c26` | Titlebar, panel, and popup background |
| `--xwm-bg-focused-bar` | `#1f2736` | Focused window titlebar & hover item fill |
| `--xwm-border-subtle` | `#252c3a` | Unfocused window & panel `1px` borders |
| `--xwm-border-focus` | `#4f7cff` | Focused window border, ring & active pill |
| `--xwm-accent` | `#4f7cff` | Native form control `accent-color` |
| `--xwm-danger` | `#d94848` | Close button hover background |
| `--xwm-grid-dot` | `#1e2433` | Workspace background grid dot color |
| `--xwm-text-primary` | `#e4e8f0` | Primary UI & monospace text color |
| `--xwm-text-muted` | `#8b95a7` | Secondary/inactive labels and tray badges |
| `--xwm-scrollbar-track` | `#0f131b` | Scrollbar track color |
| `--xwm-scrollbar-thumb` | `#3b465c` | Scrollbar thumb color |
| `--xwm-font-sans` | `system-ui, ...` | Base shell UI font stack |
| `--xwm-font-mono` | `ui-monospace, ...` | Window titles, tray badges, and controls |
| `--xwm-radius` | `0px` | Corner radius for sharp flat surfaces |
| `--xwm-titlebar-h` | `32px` | Window header row height |
| `--xwm-panel-h` | `36px` | Top/bottom panel height |

</details>

---

## Accessibility & Keyboard Controls

| Interaction | Control / Shortcut | Behavior |
| :--- | :--- | :--- |
| **Move Window (Keyboard)** | Focus `::` handle -> `ArrowLeft/Right/Up/Down` | Nudges window `16px` (`Shift`: `48px`, `Alt`: `4px`) within bounds |
| **Reposition Menu (Single-Pointer / Keyboard)** | Click `::` or press `Enter` / `Space` on `::` | Opens menu with `Dock Left`, `Dock Right`, `Center`, `Maximize`, `Tile All` |
| **Desktop & Window Context Menu** | Right-click workspace, icon, window frame, or taskbar pill | Opens X11/Windows-style context menu (open/pin icon, arrange icons, tile, dock, minimize, maximize, close, theme, reset); right-click inside `.xwm-body` stays native |
| **Desktop Icons Navigation** | Focus desktop icon -> `Arrow` keys / `Enter` / `Alt + Arrow` | Spatial 2D focus navigation between shortcuts, `Enter`/`Space` or double-click to launch, `Alt + Arrow` to nudge position |
| **Native Browser Context Menu** | `Ctrl + Right-Click` anywhere | Bypasses custom menu and opens the browser's standard context menu (Inspect, Reload, etc.) |
| **Tray Window Menu & Clock** | Click `[data-xwm-tray-menu-btn]` icon beside clock | Opens window sorting (`Tile Grid`, `Side-by-Side`, `Stacked`, `Cascade`, `Minimize All`), theme/design switcher, and `Reset Layout` |
| **Launcher Menu Navigation** | `APPS` button -> `ArrowUp/Down`, `Home/End`, `Esc` | Navigates app entries and restores focus to `APPS` on `Escape` |
| **Live Announcements** | Centralized `[data-xwm-announcer]` (`aria-live="polite"`) | Announces window open/close/mode/dock/keyboard moves concisely |
| **Touch Targets** | Pointer-aware media query (`@media (pointer: coarse)`) | Expands buttons and resize edges to touch-friendly dimensions |

---

## Examples & Tests

Run the zero-dependency Node.js dev server (includes the wildcard CORS & iframe proxy) and visit any file under [`examples/`](./examples/full-desktop.html):

```bash
npm run serve
# Open:
# - http://127.0.0.1:8080/examples/full-desktop.html (also served at /)
# - http://127.0.0.1:8080/examples/quickstart.html
# - http://127.0.0.1:8080/examples/custom-dom.html
```

Run the zero-dependency automated unit, integration & proxy test suites:

```bash
npm test
# or directly:
node --test test/xwm.test.js test/server.test.js
```

> [!NOTE]
> Both `test/xwm.test.js` and `test/server.test.js` run directly on Node's built-in test runner with zero `node_modules` dependencies installed.

## License

[MIT](./LICENSE)
