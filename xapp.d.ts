import type { XWindowManager } from './xwm.js';

export declare const XAPP_VERSION: '1.0.0';
export declare const XAPP_STORAGE_VERSION: 1;

export interface WasmRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface WasmAppExports {
  [name: string]: WebAssembly.ExportValue | undefined;
  memory?: WebAssembly.Memory;
  _initialize?(): void;
  xapp_init?(width: number, height: number): void;
  xapp_reset?(): void;
  xapp_step?(dtMs: number): void;
  xapp_render?(): void;
  xapp_pause?(): void;
  xapp_resume?(): void;
  xapp_resize?(width: number, height: number): void;
  xapp_on_key?(keyCode: number, down: number): void;
  xapp_on_pointer?(x: number, y: number, buttons: number, eventType: number): void;
  xapp_get_framebuffer_ptr?(): number;
  xapp_get_framebuffer_width?(): number;
  xapp_get_framebuffer_height?(): number;
  xapp_get_state_ptr?(): number;
  xapp_get_state_size?(): number;
  xapp_load_state?(ptr: number, len: number): void;
}

export interface WasmAppRuntime {
  readonly winId: string;
  readonly appId: string;
  readonly canvas: HTMLCanvasElement;
  readonly viewport: HTMLDivElement;
  readonly exports: WasmAppExports | null;
  readonly memory: WebAssembly.Memory | null;
  readonly width: number;
  readonly height: number;
  readonly paused: boolean;
  readonly fullscreen: boolean;
  readonly muted: boolean;
  readonly memoryBytes: number;
  readonly ready: Promise<boolean>;
  pause(): boolean;
  resume(): boolean;
  togglePause(): boolean;
  enterFullscreen(): Promise<boolean>;
  exitFullscreen(): Promise<boolean>;
  toggleFullscreen(): Promise<boolean>;
  saveState(): boolean;
  reset(): boolean;
  renderNow(): void;
  setMuted(muted: boolean): void;
  readMemoryBytes(ptr: number, size: number): Uint8Array;
  writeMemoryBytes(ptr: number, bytes: Uint8Array | ArrayLike<number>): boolean;
}

export interface WasmAppDefinition {
  id: string;
  title: string;
  category?: string;
  icon?: string | null;
  singleton?: boolean;
  system?: boolean;
  defaultRect?: Partial<WasmRect>;
  minWidth?: number;
  minHeight?: number;
  defaultAtoms?: Record<string, unknown>;
  wasmUrl?: string;
  wasmBytes?: Uint8Array | ArrayBuffer;
  loadWasm?: () => Promise<WebAssembly.Module | Uint8Array | ArrayBuffer>;
  width?: number;
  height?: number;
  pixelated?: boolean;
  allowAudio?: boolean;
  allowPShortcut?: boolean;
  imports?: WebAssembly.Imports;
  onInit?(rt: WasmAppRuntime): void;
  onStep?(rt: WasmAppRuntime, dtMs: number): void;
  onRender?(rt: WasmAppRuntime): void;
  onPause?(rt: WasmAppRuntime): void;
  onResume?(rt: WasmAppRuntime): void;
  onControlPanel?(panelEl: HTMLElement, rt: WasmAppRuntime): void;
  serializeState?(rt: WasmAppRuntime): unknown;
  deserializeState?(rt: WasmAppRuntime, data: unknown): void;
}

export interface XAppStorageAdapter {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface XAppHostOptions {
  storage?: XAppStorageAdapter | null;
  storageKey?: string;
  autoPauseOnMinimize?: boolean;
  autoPauseOnWorkspaceHide?: boolean;
  autoPauseOnTabHide?: boolean;
  cacheModules?: boolean;
  maxSavedStateBytes?: number;
}

export interface SavedWasmState {
  v: number;
  appId: string;
  savedAt: string;
  binary?: string;
  binarySize?: number;
  json?: unknown;
  byteSize: number;
}

export interface XAppInstanceSnapshot {
  winId: string;
  appId: string;
  title: string;
  status: 'loading' | 'running' | 'paused' | 'minimized' | 'error';
  paused: boolean;
  manualPaused: boolean;
  autoPauseReasons: string[];
  fullscreen: boolean;
  fullscreenMode: 'native' | 'maximize-fallback' | null;
  width: number;
  height: number;
  fps: number;
  memoryBytes: number;
  muted: boolean;
  savedBytes: number;
  savedAt: string | null;
}

export interface XAppSavedStateSummary {
  appId: string;
  title: string;
  bytes: number;
  savedAt: string | null;
  running: boolean;
}

export interface XAppMetrics {
  version: string;
  registeredApps: number;
  activeInstances: number;
  totalWasmMemoryBytes: number;
  freedInstancesCount: number;
  cachedModulesCount: number;
  savedStateApps: XAppSavedStateSummary[];
  instances: XAppInstanceSnapshot[];
}

export interface XAppEventMap {
  'app:start': { winId: string; appId: string; restored: boolean; memoryBytes: number };
  'app:pause': { winId: string; appId: string; reason: string; manual: boolean };
  'app:resume': { winId: string; appId: string; reason: string };
  'app:fullscreen': {
    winId: string;
    appId: string;
    fullscreen: boolean;
    mode: 'native' | 'maximize-fallback';
  };
  'app:state-save': { winId: string; appId: string; bytes: number; savedAt: string };
  'app:state-restore': { winId: string; appId: string; bytes: number; savedAt: string };
  'app:close': {
    winId: string;
    appId: string;
    freedBytes: number;
    savedBytes: number;
    freedInstancesCount: number;
  };
  'metrics:change': XAppMetrics;
}

export declare function encodeBytesBase64(bytes: Uint8Array | ArrayLike<number>): string;
export declare function decodeBytesBase64(base64: string): Uint8Array;

export declare class XAppHost {
  constructor(wm: XWindowManager, options?: XAppHostOptions);
  on<K extends keyof XAppEventMap>(
    event: K,
    listener: (ev: CustomEvent<XAppEventMap[K]>) => void
  ): () => void;
  off<K extends keyof XAppEventMap>(
    event: K,
    listener: (ev: CustomEvent<XAppEventMap[K]>) => void
  ): void;
  registerWasmApp(def: WasmAppDefinition): this;
  getInstance(id: string): WasmAppRuntime | null;
  getRunningApps(): XAppInstanceSnapshot[];
  getMetrics(): XAppMetrics;
  pause(id: string): boolean;
  resume(id: string): boolean;
  togglePause(id: string): boolean;
  enterFullscreen(id: string): Promise<boolean>;
  exitFullscreen(id: string): Promise<boolean>;
  toggleFullscreen(id: string): Promise<boolean>;
  saveState(id: string): boolean;
  loadSavedState(appId: string): SavedWasmState | null;
  hasSavedState(appId: string): boolean;
  clearSavedState(appId: string): boolean;
  resetApp(id: string): boolean;
  destroy(): void;
}

export declare function createAppHost(
  wm: XWindowManager,
  options?: XAppHostOptions
): XAppHost;

export default XAppHost;
