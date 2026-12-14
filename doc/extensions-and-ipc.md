# Host Extensions, Global Shortcuts & Frame IPC (`v2.0.0`)

`xwmjs` decouples desktop chrome from backend domains using host extension primitives (v1.1.0), system-wide hotkey orchestration (`XGrabKey` semantics), OS-level window detachment (`documentPictureInPicture`), and dedicated `MessageChannel` iframe bridges.

---

## 1. Host Plugin Primitives (V2 Foundation)

### X11-Style Window Atoms (`Map<{ value, persist }>`)
- Attach arbitrary metadata to individual windows via `wm.setAtom(winId, key, value, { persist })` or on creation (`appDef.defaultAtoms`, `open(appId, { atoms, persistedAtomKeys })`).
- Atoms emit `'window:atom'` only when `!Object.is(prevValue, value)` or the `persist` flag changes.
- Any key prefixed with `_XWM_PERSIST_` or marked `{ persist: true }` serializes cleanly as JSON under `saved.atoms` and restores across `exportLayout()` / `importLayout()`.
- Special X11 hint atom `_MOTIF_WM_HINTS` with `{ decorations: false }` toggles live frameless CSD mode dynamically.

### Titlebar Slots & Collapsible Chrome Drawer

```mermaid
flowchart TB
    subgraph WinChrome[".xwm-window (grid-template-rows: var(--xwm-titlebar-h) fit-content(45%) 1fr)"]
        Header["Row 1: .xwm-titlebar"]
        Header --> Slots[".xwm-titlebar-slots (host controls, non-draggable, macos order: 1)"]
        Header --> Controls[".xwm-controls (popout / min / max / close)"]
        Drawer["Row 2: .xwm-drawer (max 45% height, isolated from .xwm-body)"]
        Body["Row 3: .xwm-body (isolated app / iframe root)"]
    end
```

- **Slot Lifecycle:** `mountTitlebarSlot(winId, slotId, renderFn)` replaces any prior slot with the same `slotId` (invoking its cleanup first), guards `[data-xwm-slot]` against accidental caption drag or maximize double-click, and binds auto-cleanup to `win.teardowns` on `close()`.
- **Crash-Proof Drawer:** `setWindowDrawer(winId, nodeOrNull, { open })` mounts host controls in row `2` directly above `.xwm-body`, notifies resize hooks on open/close, and refuses empty toggles. Because it sits outside `.xwm-body`, drawer controls stay responsive even if an embedded `<iframe>` hangs or navigates.

---

## 2. Document PiP Pop-Out & Multi-Display Introspection

```mermaid
sequenceDiagram
    participant Host as "Host Desktop DOM"
    participant WM as "XWindowManager"
    participant PiP as "Document PiP Window"

    Host->>WM: await wm.popOut(winId, { width, height })
    WM->>PiP: documentPictureInPicture.requestWindow(...)
    WM->>PiP: Mirror link and style nodes via DOM APIs (zero innerHTML)
    WM->>PiP: Move live win.body into .xwm-pip-root > .xwm-pip-body
    WM->>Host: Insert .xwm-popout-placeholder (FOCUS / REDOCK) in .xwm-window
    Note over Host,PiP: theme:change, design:change, setTitle, & bindTelemetry stay live
    PiP->>WM: pagehide / REDOCK button / close(winId)
    WM->>Host: Move win.body back immediately after .xwm-drawer + focus + window:redock
```

- `wm.canPopOut()` checks runtime `documentPictureInPicture.requestWindow` support cleanly.
- Opt-in header button `showPopOutButton: true` renders `[data-act="popout"]` (`[^]` / `[v]`); Window and Dock context menus also expose `Pop Out Window` / `Redock Window` when eligible (`popOutable !== false`).
- `await wm.getDisplays()` queries `globalThis.getScreenDetails()` and gracefully falls back to `globalThis.screen` when multi-screen permissions are denied or unsupported.

---

## 3. Global Shortcut Router (`XGrabKey`) & `Alt+Tab` MRU HUD

### Combo Normalization & Editable Guards
`registerShortcut(combo, handler, { allowInInputs, description, priority })` normalizes modifier order canonically into `Ctrl+Alt+Shift+Meta+<Key>`:
- Shifted number keys (e.g. `Alt+Shift+1` producing `'!'`) map cleanly back to `Digit1..9` via `KeyboardEvent.code`.
- When active focus sits inside `<input>`, `<textarea>`, `<select>`, or `[contenteditable]`, shortcuts are skipped unless `allowInInputs: true` or the key is `Escape`.

### Built-In Default Keybindings

| Combo | Action | Notes |
| :--- | :--- | :--- |
| `Alt+Tab` / `Alt+Shift+Tab` | Open / cycle `.xwm-switcher` MRU HUD (`z-index: 3200`) | Commits selection on `Alt` `keyup`, or immediately if routed from an iframe |
| `Alt+ArrowLeft` / `Alt+ArrowRight` | Dock focused window left / right | Calls `snapWindow(focusedWinId, ...)` |
| `Alt+ArrowUp` / `Alt+ArrowDown` | Maximize or restore / dock bottom | Toggles `'maximized'` back to `'normal'` cleanly |
| `Alt+1` .. `Alt+9` | Switch to workspace `0..8` | Active when `workspaceCount > 1` |
| `Alt+Shift+1` .. `Alt+Shift+9` | Move focused window to workspace `0..8` | Cascades automatically to `transientFor` children |
| `Alt+W` | Opt-in window close (`shortcuts: { closeShortcut: true }`) | Disabled by default so browser close shortcuts are undisturbed |

> [!WARNING]
> **Browser-Reserved Combinations:** Browsers intercept system-reserved chords like `Ctrl+W`, `Ctrl+T`, `Ctrl+N`, and sometimes OS-level `Alt+Tab` outside fullscreen/PWA windows. Register custom application commands (such as `Ctrl+K` or `Alt+Shift+P`) or inspect shortcuts forwarded from managed iframes via `MessageChannel`.

---

## 4. Dedicated `MessageChannel` Iframe IPC (`server.js` + `xwm.js`)

Normally, clicks and shortcuts inside focused `<iframe>` documents never reach the parent window manager. `attachIframeBridge(winId, iframeEl, options)` and the ES5 shim injected by [`server.js`](../server.js) establish an isolated, capability-scoped channel:

```mermaid
sequenceDiagram
    participant Frame as "Proxied Frame (server.js shim)"
    participant IframeEl as "iframe.xwm-web-frame"
    participant WM as "XWindowManager (xwm.js)"

    IframeEl->>WM: load event fires
    WM->>WM: new MessageChannel() (keep port1, close any prior port1)
    WM->>Frame: contentWindow.postMessage({ type: 'xwm:ipc-init', winId, shortcuts }, '*', [port2])
    Frame->>WM: pointerdown -> port1: { type: 'xwm:focus' } -> wm.focus(winId)
    Frame->>WM: keydown matching shortcuts -> port1: { type: 'xwm:key', combo, inInput } -> #dispatchShortcut()
    WM->>Frame: dynamic registerShortcut -> port1: { channel: 'xwm:ipc', type: 'xwm:shortcuts-sync' }
    Frame->>WM: uncaught error (<=10/s) -> port1: { type: 'xwm:frame-error', ... } -> emit('window:ipc')
```

### Wire Protocol Reference

<details>
  <summary><b>Expand all MessageChannel IPC message types and security gates</b></summary>

| Direction | Message `type` | Payload Fields | Host Behavior |
| :--- | :--- | :--- | :--- |
| **Host → Frame** | `xwm:ipc-init` | `winId`, `shortcuts`, `shortcutPolicies`, transferred `port2` | Stores `port2`, syncs forwarded hotkey table |
| **Host → Frame** | `xwm:shortcuts-sync` | `payload: { shortcuts, shortcutPolicies }` | Live-updates intercepted iframe key combos |
| **Host → Frame** | *custom (`sendWindowMessage`)* | `{ channel: 'xwm:ipc', type, payload }` | Delivered to guest via `port1.postMessage` (or `postMessage` fallback) |
| **Frame → Host** | `xwm:focus` | — | Brings parent window (`winId`) to foreground |
| **Frame → Host** | `xwm:key` | `combo`, `key`, `code`, modifiers, `inInput` | Dispatches through host `#dispatchShortcut()` with `fromIframe: true` |
| **Frame → Host** | `xwm:frame-nav` | `url`, `title?` | Updates toolbar URL readout (and window title if `syncTitle: true`) |
| **Frame → Host** | `xwm:title` | `title` | Updates window title & taskbar pill via `wm.setTitle()` |
| **Frame → Host** | `xwm:atom` | `key`, `value`, `persist?` | Ignored unless app/bridge explicitly enables `allowIframeAtoms: true` |
| **Frame → Host** | `xwm:frame-error` / `xwm:telemetry-error` / `xwm:ipc-custom` | error/custom fields (frame errors capped at 10/sec) | Emits `'window:ipc'` event (`{ winId, appId, type, payload }`) |

</details>

> [!CAUTION]
> **Security Gate on Untrusted Iframes:** `allowIframeAtoms` defaults strictly to `false` so untrusted embedded sites cannot overwrite window atoms (`_XWM_PERSIST_*` or `_MOTIF_WM_HINTS`) unless your application explicitly trusts that frame origin and opts into `allowIframeAtoms: true`.
