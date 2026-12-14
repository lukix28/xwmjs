# API Reference & Compatibility Guide (`v2.0.0`)

Complete contract for **xwmjs `2.0.0`** ([`xwm.js`](../xwm.js), [`xwm.css`](../xwm.css), [`xwm.d.ts`](../xwm.d.ts)).

---

## 1. Top-Level Exports

| Export | Type / Value | Description |
| :--- | :--- | :--- |
| `XWM_VERSION` | `'2.0.0'` | Current library semantic version string |
| `STORAGE_VERSION` | `1` | Persisted layout payload version (`exportLayout` / `importLayout`) |
| `XWM_THEMES` | `['dark', 'light', 'high-contrast']` | Supported polarity/contrast theme presets |
| `XWM_DESIGNS` | `['industrial', 'classic', 'minimal', 'terminal', 'fluent', 'macos', 'retro-cde', 'nyancat']` | Supported visual Chrome Design presets |
| `SYSTEM_APP_IDS` | `{ SETTINGS: 'xwm:settings', APP_MANAGER: 'xwm:app-manager' }` | Identifiers of built-in system apps |
| `XWindowManager` | `class extends EventTarget` | Core window manager runtime |
| `createDesktop` | `(target?, options?) => XWindowManager` | Alias for `XWindowManager.mount(target, options)` |

---

## 2. Configuration, App Definitions & Overrides

<details>
  <summary><b>Expand MountDesktopOptions, XWindowManagerOptions, AppDefinition, and OpenWindowOverrides</b></summary>

### `MountDesktopOptions` / `XWindowManagerOptions`
- `workspace`: `HTMLElement` (**required** only in BYOD `new XWindowManager(...)` mode)
- `root`, `panel`, `taskbar`, `startBtn`, `startMenu`, `tray`, `trayMenuBtn`, `trayMenu`, `clockEl`, `desktopIconsEl`, `announcer`: optional BYOD element hooks
- `theme`: `'dark' | 'light' | 'high-contrast'` (default `'dark'`)
- `design`: `'industrial' | 'classic' | 'minimal' | 'terminal' | 'fluent' | 'macos' | 'retro-cde' | 'nyancat'` (default `'industrial'`)
- `panelPosition`: `'bottom' | 'top'` (default `'bottom'`)
- `fullscreen`: `boolean` (`100dvh` viewport lock when true)
- `storageKey` (`'xwm_desktop_layout_v1'`), `storage` (`StorageAdapter | null`), `saveDebounceMs` (`120`)
- `minWidth` (`260`), `minHeight` (`160`), `cascadeOffset` (`24`), `keyboardStep` (`16`)
- `proxyUrl` (`string | null`), `systemApps` (`boolean | { settings?, appManager? }`)
- `desktopIcons` (`boolean | { show?, includeSystem?, arrange?, cellWidth?, cellHeight? }`), `desktopBackground` (`{ color?, image?, fit? }`)
- `showStartButton`, `startLabel`, `showTaskbar`, `showTray`, `showTrayMenu`, `showClock`, `clockFormat`, `trayBadges`, `trayActions`
- `defaultApps`, `onResetLayout`, `contextMenu` (`boolean | ContextMenuBuilder`)
- **V2:** `showPopOutButton?: boolean` (default `false`)
- **V3:** `workspaces?: number | { count?: number, labels?: string[], showPager?: boolean, filterTaskbar?: boolean }` (default `1`)
- **V3:** `shortcuts?: boolean | { enabled?: boolean, closeShortcut?: boolean }` (default `true`)
- **V3:** `tilingMode?: 'floating' | 'grid' | 'master-stack' | 'bsp'` (default `'floating'`), `masterRatio?: number` (default `0.55`), `tilingGap?: number` (default `0`)

### `AppDefinition` (`registerApp`)
`{ id, title, category?, icon?, system?, desktopIcon?, url?, defaultRect?, minWidth?, minHeight?, maxWidth?, maxHeight?, singleton?, resizable?, draggable?, closable?, minimizable?, maximizable?, popOutable?, sticky?, alwaysOnTop?, frameless?, floating?, allowIframeAtoms?, defaultAtoms?, serializeState?, onMount?, onResize?, onFocus?, onBlur?, onBeforeClose?, onDestroy? }`

### `OpenWindowOverrides` (`open`)
`{ id?, title?, x?, y?, w?, h?, mode?, prevMode?, restoreRect?, props?, savedState?, atoms?, persistedAtomKeys?, workspace?, sticky?, shaded?, alwaysOnTop?, transientFor?, frameless?, floating? }`

</details>

---

## 3. Methods (`XWindowManager`, `MountContext`, `WindowHandle`)

<details>
  <summary><b>Expand complete V1 + V2 + V3 method reference table</b></summary>

| Category | Methods on `XWindowManager` | Bound on `ctx` / `WindowHandle` |
| :--- | :--- | :--- |
| **Lifecycle & Apps** | `mount`, `registerApp`, `unregisterApp`, `getApps`, `open`, `close`, `focus`, `destroy` | `close`, `focus` |
| **Geometry & Modes** | `setMode`, `toggleMinimize`, `toggleMaximize`, `setTitle`, `setRect`, `getRect`, `getWindow`, `snapWindow`, `cascadeWindows`, `minimizeAll`, `closeAll` | `minimize`, `maximize`, `restore`, `setMode` (`handle`), `setTitle`, `setRect`, `getRect`, `snap` (`handle`) |
| **Workspaces (V3)** | `setWorkspaceCount`, `getWorkspaceCount`, `getActiveWorkspace`, `switchWorkspace`, `moveWindowToWorkspace`, `setWindowSticky` | `moveToWorkspace`, `setSticky` |
| **EWMH States (V3)** | `setShaded`, `toggleShade`, `setAlwaysOnTop`, `getTransientChildren` | `setShaded`, `toggleShade`, `setAlwaysOnTop` |
| **Tiling (V3)** | `tileWindows(strategy?, opts?)`, `setTilingMode`, `getTilingMode`, `setMasterRatio`, `setWindowFloating` | `setFloating` |
| **Shortcuts & IPC (V3)** | `registerShortcut`, `unregisterShortcut`, `getShortcuts`, `attachIframeBridge`, `sendWindowMessage` | `attachIframeBridge`, `sendWindowMessage`, `sendMessage` |
| **Atoms, Slots & Drawer (V2)** | `setAtom`, `getAtom`, `hasAtom`, `deleteAtom`, `getAtoms`, `mountTitlebarSlot`, `unmountTitlebarSlot`, `setWindowDrawer`, `toggleWindowDrawer`, `isWindowDrawerOpen` | All 10 methods (scoped to `winId`) |
| **Pop-Out & Displays (V2)** | `canPopOut`, `popOut`, `redock`, `isPoppedOut`, `getDisplays` | `popOut`, `redock`, `isPoppedOut` |
| **Telemetry & Persistence** | `bindTelemetry`, `pushTelemetry`, `pushTelemetryBatch`, `getTelemetry`, `exportLayout`, `saveLayout`, `importLayout`, `restoreLayout`, `resetLayout` | `bindTelemetry`, `pushTelemetry` (`ctx`) |
| **Appearance, Icons, Web Apps** | `setTheme`, `getTheme`, `setDesign`, `getDesign`, `getAvailableDesigns`, `getAvailableThemes`, `setPanelPosition`, `getPanelPosition`, `setProxyUrl`, `getProxyUrl`, `addWebApp`, `registerWebApp`, `removeWebApp`, `getWebApps`, `arrangeDesktopIcons`, `setDesktopIconsVisible`, `getDesktopIconsVisible`, `setDesktopIconPinned`, `isDesktopIconPinned`, `setDesktopIconPosition`, `getDesktopIcons`, `setDesktopBackground`, `resetDesktopBackground`, `getDesktopBackground` | — |
| **Menus & Introspection** | `openContextMenu`, `closeContextMenu`, `getSnapshot`, `getElements`, `on`, `announce` | — |

</details>

---

## 4. Events (`XwmEventMap`) & DOM Hooks (`data-xwm-*`)

<details>
  <summary><b>Expand all CustomEvent payloads and deterministic DOM attributes</b></summary>

### Dispatched Events (`wm.on(event, ev => ev.detail)`)
- **Apps & Windows:** `app:register`, `app:unregister`, `window:open`, `window:beforeclose` (cancelable), `window:close`, `window:focus`, `window:blur`, `window:move`, `window:resize`, `window:mode`, `window:atom`, `window:drawer`, `window:popout`, `window:redock`, `workspace:change`, `window:workspace`, `window:shade`, `window:layer`, `window:ipc`
- **Layouts & Shell:** `layout:tile`, `layout:mode`, `layout:save`, `layout:restore`, `telemetry:update`, `theme:change`, `design:change`, `panel:change`, `proxy:change`, `webapp:add`, `webapp:remove`, `icons:change`, `background:change`, `contextmenu:open`, `destroy`

### DOM Hooks (`data-xwm-*`)
- Shell: `[data-xwm-root]` (`data-xwm-theme`, `data-xwm-design`, `data-xwm-fullscreen`, `data-xwm-panel-pos`, `data-xwm-has-bg-color`, `data-xwm-has-bg-image`, `data-xwm-pip`), `[data-xwm-workspace]`, `[data-xwm-panel]` (`data-xwm-has-pager`), `[data-xwm-pager]`, `[data-xwm-ws-btn="<index>"]`, `[data-xwm-start-btn]`, `[data-xwm-start-menu]`, `[data-xwm-taskbar]`, `[data-xwm-tray]`, `[data-xwm-tray-menu-btn]`, `[data-xwm-tray-menu]`, `[data-xwm-tray-clock]`, `[data-xwm-context-menu]`, `[data-xwm-switcher]`, `[data-xwm-announcer]`
- Windows: `[data-xwm-window="<winId>"]` (`data-xwm-app`, `data-mode`, `data-popped-out`, `data-shaded`, `data-always-on-top`, `data-frameless`, `data-xwm-ws-hidden`), `[data-xwm-titlebar-slots="<winId>"]`, `[data-xwm-slot="<slotId>"]`, `[data-xwm-drawer="<winId>"]`, `[data-xwm-popout-placeholder="<winId>"]`, `[data-xwm-body="<winId>"]`, `[data-xwm-custom-drag]`, `[data-xwm-act]`, `[data-xwm-resize]`, `[data-xwm-task="<winId>"]`, `[data-xwm-dock-menu="<winId>"]`

</details>

---

## 5. Upgrading from `1.x` to `2.0.0`

> [!TIP]
> **Zero-Breakage Upgrade Path:** Existing `v1.0.0` and `v1.1.0` apps, CSS custom tokens, and persisted localStorage payloads continue working out of the box without modifying initialization options.

1. Replace script/stylesheet references with `xwmjs@2.0.0` ([`xwm.js`](../xwm.js) and [`xwm.css`](../xwm.css)).
2. Single-workspace behavior stays unchanged by default; opt into multi-desktop mode anytime via `workspaces: { count: 4 }` in `createDesktop()`.
3. Custom frameless windows only require `frameless: true` and `data-xwm-custom-drag` on their interactive drag bar inside `.xwm-body`.
4. To enable hotkey and focus passthrough inside cross-origin frames, serve them via [`server.js`](../server.js) (`/__xwm_proxy/frame`) or attach `wm.attachIframeBridge(winId, iframeEl)` to cooperative frames.
