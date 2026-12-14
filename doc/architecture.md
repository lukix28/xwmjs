# Architecture & EWMH Engine (`v2.0.0`)

This document details how **`xwmjs`** achieves zero-reflow motion, deterministic overlay stacking, non-destructive virtual workspaces, X11/EWMH window semantics, and algorithmic tiling.

---

## 1. Zero-Reflow Pointer-Capture Compositor Loop

Traditional JS window managers mutate `top` / `left` / `width` / `height` synchronously inside every `mousemove` callback, causing forced synchronous layouts. `xwmjs` decouples pointer sampling from DOM geometry commits:

```mermaid
sequenceDiagram
    participant Ptr as Pointer Input
    participant Cap as "Titlebar or [data-xwm-custom-drag]"
    participant WM as "XWindowManager"
    participant Win as ".xwm-window (translate3d)"

    Ptr->>Cap: pointerdown (button === 0)
    Cap->>Cap: setPointerCapture(pointerId)
    WM->>WM: syncBounds() once (cached Workspace rect)
    loop High-Frequency Pointer Stream
        Ptr->>Cap: pointermove (clientX, clientY)
        Note over WM: Records latestX, latestY only — zero DOM reads
        WM->>Win: requestAnimationFrame -> --xwm-x, --xwm-y (translate3d)
    end
    Ptr->>Cap: pointerup / pointercancel / lostpointercapture
    WM->>WM: cancelAnimationFrame + flush final move + debounced saveLayout()
```

> [!TIP]
> Custom frameless or client-side decorated apps can expose any inner element (such as a custom toolbar strip inside `.xwm-body`) by adding the `data-xwm-custom-drag` attribute — `xwmjs` automatically routes pointer events from `[data-xwm-custom-drag]` into `#beginPointerDrag()` while preserving inner button clicks.

---

## 2. Deterministic Z-Index Budget (`1` .. `3200`)

Window Z-stacking enforces strict non-overlapping numeric bands so rising normal windows can never occlude `alwaysOnTop` windows, desktop panels, menus, or the global `Alt+Tab` HUD.

```mermaid
flowchart LR
    Icons["Desktop Icons (z: 1)"] --> Normal["Normal Windows (z: 10..999)"]
    Normal --> Above["Always-On-Top Windows (z: 1000..1899)"]
    Above --> Panel["Panel & Taskbar (z: 2000)"]
    Panel --> Start["Start Menu (z: 2500)"]
    Start --> Tray["Tray Menu (z: 2600)"]
    Tray --> Ctx["Context Menu (z: 3000)"]
    Ctx --> Switcher["Alt+Tab Switcher HUD (z: 3200)"]
```

| Layer | `z-index` Range | Renormalization Behavior |
| :--- | :--- | :--- |
| **Desktop Icons (`[data-xwm-desktop-icons]`)** | `1` | Fixed workspace backdrop plane below all windows |
| **Normal Windows (`alwaysOnTop: false`)** | `10 .. 999` | `#renormalizeZStack()` compacts descending stack when `#topZ >= 999` |
| **Above Windows (`_NET_WM_STATE_ABOVE`)** | `1000 .. 1899` | Dedicated `#topAboveZ` counter compacted separately at `>= 1899` |
| **Desktop Panel & Taskbar (`.xwm-panel`)** | `2000` | Always floats above workspace windows regardless of maximize/above state |
| **Popup Menus (Start / Tray / Context)** | `2500` / `2600` / `3000` | Dismissed cleanly on outside pointerdown or workspace switch |
| **Global Switcher HUD (`.xwm-switcher`)** | `3200` | Centered overlay displayed while holding `Alt+Tab` |

---

## 3. Virtual Workspaces & Sticky Windows (`_NET_NUMBER_OF_DESKTOPS`)

`xwmjs` supports `1..9` virtual workspaces with `workspaces` configuration (`count`, `labels`, `showPager`, `filterTaskbar`).

```mermaid
flowchart LR
    ActiveWs{"Matches Active Workspace?"}
    Sticky{"state.sticky === true?"}
    Show["Visible (.xwm-window without data-xwm-ws-hidden)"]
    Hide["Hidden via CSS display: none (data-xwm-ws-hidden)"]

    ActiveWs -->|"Yes"| Show
    ActiveWs -->|"No"| Sticky
    Sticky -->|"Yes"| Show
    Sticky -->|"No"| Hide
```

- **Non-Destructive Hiding:** Switching workspaces sets `[data-xwm-ws-hidden]` (`display: none`) rather than detaching nodes. Timers, streams, canvas contexts, scroll positions, and `<iframe>` navigation continue running untouched.
- **Zero Single-Workspace Overhead:** Default workspace count is `1` with `[data-xwm-pager]` hidden (`showPager: false`), introducing zero layout shift to v1.x consumers.
- **Taskbar & Occupancy Pager:** `[data-xwm-ws-btn="<index>"]` buttons dynamically show `data-has-windows="true"` indicators and manage active selection via `aria-selected`, while `[data-xwm-task]` taskbar pills hide off-workspace windows when `filterTaskbar: true` (default).

---

## 4. EWMH Window States & Transient Hierarchies

```mermaid
stateDiagram-v2
    [*] --> normal : open(appId, overrides)
    normal --> shaded : setShaded(true) / middle-click titlebar
    shaded --> normal : setShaded(false) / toggleShade()
    shaded --> maximized : setMode('maximized') (auto-unshades)
    normal --> maximized : setMode('maximized')
    maximized --> normal : setMode('normal')
    normal --> minimized : setMode('minimized') (cascades to transient children)
    minimized --> normal : restore() (restores parent-minimized children)
    normal --> closing : close(winId, opts)
    closing --> [*] : closes transient children first -> teardowns -> remove
```

### EWMH Semantics Summary

<details>
  <summary><b>Expand EWMH state flags, CSS grid states, and hierarchy rules</b></summary>

| Feature | State / Atom | Behavior & CSS Effect |
| :--- | :--- | :--- |
| **Window Shading (`_NET_WM_STATE_SHADED`)** | `state.shaded`, `data-shaded="true"` | Middle-clicking `.xwm-titlebar` (`pointerdown`/`auxclick` `button === 1`) collapses `.xwm-window` height to `var(--xwm-titlebar-h)` and hides drawer, body, placeholder, and resize handles; maximizing auto-unshades. |
| **Always On Top (`_NET_WM_STATE_ABOVE`)** | `state.alwaysOnTop`, `data-always-on-top="true"` | Assigns window to `1000..1899` z-band; raising normal windows never overlaps above windows. |
| **Transience (`WM_TRANSIENT_FOR`)** | `state.transientFor = parentWinId` | Child automatically opens in parent's workspace, rises above parent whenever parent is focused, minimizes/restores alongside parent, moves with parent across workspaces, and closes recursively before parent teardown (honoring `force` and `beforeClose` cancellation). |
| **Frameless CSD Mode** | `frameless: true` or `_MOTIF_WM_HINTS: { decorations: false }` | Sets `data-frameless="true"`, hides `.xwm-titlebar`, shifts `.xwm-drawer` to row `1` and `.xwm-body` to row `2`, and activates `[data-xwm-custom-drag]` drag targets. |

</details>

---

## 5. Master-Stack, BSP & Auto-Tile Engine

`wm.tileWindows(strategy, options)` scopes strictly to visible, non-minimized, non-popped-out, non-transient windows on the active workspace.

```mermaid
flowchart LR
    subgraph MasterStack["Master-Stack (masterRatio: 0.55)"]
        M["Left Master Pane (Focused / Primary)"] --- S1["Stack Row 1"]
        M --- S2["Stack Row 2"]
    end

    subgraph BSP["Binary Space Partition (Longest-Axis Recursive Split)"]
        B1["Window 0 (First 50% horizontal)"] --> B2["Window 1 (Top 50% of right half)"]
        B1 --> B3["Window 2 (Left half of bottom-right)"]
        B1 --> B4["Window 3 (Right half of bottom-right)"]
    end
```

### Tiling & Auto-Tile Rules
- **Master-Stack (`'master-stack'`):** The focused visible window (or first visible window) claims the left column sized to `masterRatio` (clamped `0.25..0.80`, default `0.55`); remaining windows partition the right column vertically, respecting outer & inner `gap` gutters cleanly to pixel precision.
- **Binary Space Partition (`'bsp'`):** Starts from the full padded workspace box and recursively splits the remaining rectangle along its longer axis (`w >= h` splits left/right; `h > w` splits top/bottom) so `N` windows cover the entire usable area with zero overlap.
- **Dynamic Auto-Tile (`wm.setTilingMode(mode)`):** When set to `'grid'`, `'master-stack'`, or `'bsp'`, `xwmjs` automatically retiles the active workspace on `open()`, `close()`, `setMode()`, `switchWorkspace()`, `moveWindowToWorkspace()`, `popOut()`, `redock()`, and workspace resize. Mark dialogs or utility panels with `floating: true` (`wm.setWindowFloating(winId, true)`) to exempt them from auto-tiling.

> [!NOTE]
> Backward Compatibility: Importing v1.0.0 or v1.1.0 `exportLayout()` JSON payloads automatically populates `workspace: 0`, `sticky: false`, `shaded: false`, `alwaysOnTop: false`, `transientFor: null`, `frameless: false`, and `floating: false` under `STORAGE_VERSION = 1`.
