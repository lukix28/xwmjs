/**
 * Zero-dependency DOM / PointerCapture / ResizeObserver / RAF / localStorage
 * test harness for running xwmjs tests in plain Node (v18+ & v23+).
 */

function toKebabCase(prop) {
  return prop.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
}

class MockEvent {
  constructor(type, init = {}) {
    this.type = type;
    this.bubbles = Boolean(init.bubbles);
    this.cancelable = Boolean(init.cancelable);
    this.detail = init.detail ?? 0;
    this.defaultPrevented = false;
    this.cancelBubble = false;
    this.target = null;
    this.currentTarget = null;
    this.eventPhase = 0;

    for (const [k, v] of Object.entries(init)) {
      if (!(k in this)) {
        this[k] = v;
      }
    }
  }

  preventDefault() {
    if (this.cancelable) {
      this.defaultPrevented = true;
    }
  }

  stopPropagation() {
    this.cancelBubble = true;
  }
}

const NativeEvent = globalThis.Event;

class PolyfillCustomEvent extends NativeEvent {
  constructor(type, init = {}) {
    super(type, init);
    this.detail = init.detail !== undefined ? init.detail : null;
  }
}

function splitTopLevelCommas(selector) {
  const parts = [];
  let depth = 0;
  let quote = '';
  let start = 0;
  for (let i = 0; i < selector.length; i++) {
    const ch = selector[i];
    if (quote) {
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '[' || ch === '(') {
      depth++;
    } else if (ch === ']' || ch === ')') {
      depth = Math.max(0, depth - 1);
    } else if (ch === ',' && depth === 0) {
      parts.push(selector.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(selector.slice(start).trim());
  return parts.filter(Boolean);
}

function matchesSimpleSelector(el, simple) {
  if (!el || el.nodeType !== 1) return false;
  let rest = simple.trim();
  if (!rest) return false;

  const tagMatch = rest.match(/^[a-zA-Z][a-zA-Z0-9-]*/);
  if (tagMatch) {
    if (el.tagName !== tagMatch[0].toUpperCase()) return false;
    rest = rest.slice(tagMatch[0].length);
  }

  while (rest.length > 0) {
    if (rest[0] === '#') {
      const m = rest.slice(1).match(/^[a-zA-Z0-9_-]+/);
      if (!m || el.id !== m[0]) return false;
      rest = rest.slice(1 + m[0].length);
    } else if (rest[0] === '.') {
      const m = rest.slice(1).match(/^[a-zA-Z0-9_-]+/);
      if (!m || !el.classList.contains(m[0])) return false;
      rest = rest.slice(1 + m[0].length);
    } else if (rest[0] === '[') {
      const closeIdx = rest.indexOf(']');
      if (closeIdx === -1) return false;
      const expr = rest.slice(1, closeIdx);
      const eqIdx = expr.indexOf('=');
      if (eqIdx === -1) {
        if (!el.hasAttribute(expr.trim())) return false;
      } else {
        const attrName = expr.slice(0, eqIdx).trim();
        let expected = expr.slice(eqIdx + 1).trim();
        if (
          (expected.startsWith('"') && expected.endsWith('"')) ||
          (expected.startsWith("'") && expected.endsWith("'"))
        ) {
          expected = expected.slice(1, -1);
        }
        if (el.getAttribute(attrName) !== expected) return false;
      }
      rest = rest.slice(closeIdx + 1);
    } else {
      return false;
    }
  }

  return true;
}

function matchesSelector(el, selectorList) {
  const parts = splitTopLevelCommas(selectorList);
  for (const part of parts) {
    const tokens = part.trim().split(/\s+/);
    if (tokens.length === 1) {
      if (matchesSimpleSelector(el, tokens[0])) return true;
    } else {
      if (!matchesSimpleSelector(el, tokens[tokens.length - 1])) continue;
      let cursor = el.parentElement;
      let ti = tokens.length - 2;
      while (cursor && ti >= 0) {
        if (matchesSimpleSelector(cursor, tokens[ti])) {
          ti--;
        }
        cursor = cursor.parentElement;
      }
      if (ti < 0) return true;
    }
  }
  return false;
}

class MockNode {
  constructor(nodeType, ownerDocument) {
    this.nodeType = nodeType;
    this.ownerDocument = ownerDocument;
    this.parentNode = null;
    this.childNodes = [];
    this._listeners = new Map();
  }

  get parentElement() {
    return this.parentNode && this.parentNode.nodeType === 1
      ? this.parentNode
      : null;
  }

  get children() {
    return this.childNodes.filter((n) => n.nodeType === 1);
  }

  get childElementCount() {
    return this.children.length;
  }

  get firstElementChild() {
    return this.children[0] ?? null;
  }

  get lastElementChild() {
    const ch = this.children;
    return ch[ch.length - 1] ?? null;
  }

  get textContent() {
    if (this.nodeType === 3) return this._text ?? '';
    return this.childNodes.map((c) => c.textContent).join('');
  }

  set textContent(val) {
    const text = val === null || val === undefined ? '' : String(val);
    for (const child of [...this.childNodes]) {
      child.parentNode = null;
    }
    this.childNodes = [];
    if (text !== '') {
      const textNode = new MockText(text, this.ownerDocument);
      textNode.parentNode = this;
      this.childNodes.push(textNode);
    }
  }

  _adoptOwnerDocument(node, ownerDocument) {
    if (!ownerDocument || !node) return;
    node.ownerDocument = ownerDocument;
    if (Array.isArray(node.childNodes)) {
      for (const child of node.childNodes) {
        this._adoptOwnerDocument(child, ownerDocument);
      }
    }
  }

  appendChild(node) {
    if (node.nodeType === 11) {
      for (const child of [...node.childNodes]) {
        this.appendChild(child);
      }
      node.childNodes = [];
      return node;
    }
    if (node.parentNode) {
      node.remove();
    }
    node.parentNode = this;
    if (this.ownerDocument && node.ownerDocument !== this.ownerDocument) {
      this._adoptOwnerDocument(node, this.ownerDocument);
    }
    this.childNodes.push(node);
    return node;
  }

  insertBefore(node, refNode) {
    if (!refNode) {
      return this.appendChild(node);
    }
    if (node.parentNode) {
      node.remove();
    }
    const idx = this.childNodes.indexOf(refNode);
    if (idx === -1) {
      return this.appendChild(node);
    }
    node.parentNode = this;
    if (this.ownerDocument && node.ownerDocument !== this.ownerDocument) {
      this._adoptOwnerDocument(node, this.ownerDocument);
    }
    this.childNodes.splice(idx, 0, node);
    return node;
  }

  append(...items) {
    for (const item of items) {
      if (typeof item === 'string') {
        this.appendChild(new MockText(item, this.ownerDocument));
      } else if (item) {
        this.appendChild(item);
      }
    }
  }

  prepend(...items) {
    const toInsert = [];
    for (const item of items) {
      if (typeof item === 'string') {
        toInsert.push(new MockText(item, this.ownerDocument));
      } else if (item) {
        if (item.parentNode) item.remove();
        item.parentNode = this;
        toInsert.push(item);
      }
    }
    this.childNodes.unshift(...toInsert);
  }

  replaceChildren(...items) {
    for (const child of [...this.childNodes]) {
      child.parentNode = null;
    }
    this.childNodes = [];
    this.append(...items);
  }

  remove() {
    if (!this.parentNode) return;
    const idx = this.parentNode.childNodes.indexOf(this);
    if (idx !== -1) {
      this.parentNode.childNodes.splice(idx, 1);
    }
    this.parentNode = null;
  }

  contains(other) {
    let cur = other;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentNode;
    }
    return false;
  }

  addEventListener(type, fn, options = {}) {
    if (typeof fn !== 'function') return;
    const opts =
      typeof options === 'boolean' ? { capture: options } : options || {};
    const capture = Boolean(opts.capture);
    const once = Boolean(opts.once);
    const signal = opts.signal;

    if (signal?.aborted) return;

    let list = this._listeners.get(type);
    if (!list) {
      list = [];
      this._listeners.set(type, list);
    }

    const exists = list.some((e) => e.fn === fn && e.capture === capture);
    if (exists) return;

    const entry = { fn, capture, once };
    list.push(entry);

    if (signal) {
      signal.addEventListener(
        'abort',
        () => this.removeEventListener(type, fn, { capture }),
        { once: true }
      );
    }
  }

  removeEventListener(type, fn, options = {}) {
    const capture =
      typeof options === 'boolean' ? options : Boolean(options?.capture);
    const list = this._listeners.get(type);
    if (!list) return;
    const idx = list.findIndex((e) => e.fn === fn && e.capture === capture);
    if (idx !== -1) {
      list.splice(idx, 1);
    }
  }

  _invokeListeners(event, capturePhase) {
    const list = this._listeners.get(event.type);
    if (!list || list.length === 0) return;
    for (const entry of [...list]) {
      if (event.cancelBubble) break;
      if (capturePhase !== undefined && entry.capture !== capturePhase) continue;
      if (entry.once) {
        this.removeEventListener(event.type, entry.fn, {
          capture: entry.capture,
        });
      }
      entry.fn.call(this, event);
    }
  }

  dispatchEvent(event) {
    const path = [];
    let cur = this;
    while (cur) {
      path.push(cur);
      cur = cur.parentNode;
    }
    event.target = this;

    // Capture phase (root -> target.parent)
    for (let i = path.length - 1; i >= 1; i--) {
      if (event.cancelBubble) break;
      event.eventPhase = 1;
      event.currentTarget = path[i];
      path[i]._invokeListeners(event, true);
    }

    // Target phase
    if (!event.cancelBubble) {
      event.eventPhase = 2;
      event.currentTarget = this;
      this._invokeListeners(event, undefined);
    }

    // Bubble phase
    if (event.bubbles) {
      for (let i = 1; i < path.length; i++) {
        if (event.cancelBubble) break;
        event.eventPhase = 3;
        event.currentTarget = path[i];
        path[i]._invokeListeners(event, false);
      }
    }

    event.currentTarget = null;
    return !event.defaultPrevented;
  }
}

class MockText extends MockNode {
  constructor(text, ownerDocument) {
    super(3, ownerDocument);
    this._text = text;
  }
}

class MockDocumentFragment extends MockNode {
  constructor(ownerDocument) {
    super(11, ownerDocument);
  }
}

class MockClassList {
  constructor(el) {
    this._el = el;
  }

  _getSet() {
    const raw = this._el._attrs.get('class') || '';
    return new Set(raw.split(/\s+/).filter(Boolean));
  }

  _saveSet(set) {
    if (set.size === 0) {
      this._el._attrs.delete('class');
    } else {
      this._el._attrs.set('class', [...set].join(' '));
    }
  }

  add(...tokens) {
    const set = this._getSet();
    for (const t of tokens) {
      if (t) set.add(t);
    }
    this._saveSet(set);
  }

  remove(...tokens) {
    const set = this._getSet();
    for (const t of tokens) {
      set.delete(t);
    }
    this._saveSet(set);
  }

  toggle(token, force) {
    const set = this._getSet();
    const shouldAdd = force !== undefined ? Boolean(force) : !set.has(token);
    if (shouldAdd) set.add(token);
    else set.delete(token);
    this._saveSet(set);
    return shouldAdd;
  }

  contains(token) {
    return this._getSet().has(token);
  }
}

class MockStyle {
  constructor() {
    this._props = new Map();
  }

  setProperty(name, value) {
    this._props.set(name, String(value));
  }

  getPropertyValue(name) {
    return this._props.get(name) ?? '';
  }

  removeProperty(name) {
    this._props.delete(name);
  }

  get zIndex() {
    return this._props.get('z-index') ?? '';
  }

  set zIndex(val) {
    this._props.set('z-index', String(val));
  }
}

class MockElement extends MockNode {
  constructor(tagName, ownerDocument) {
    super(1, ownerDocument);
    this.tagName = tagName.toUpperCase();
    this._attrs = new Map();
    this.classList = new MockClassList(this);
    this.style = new MockStyle();
    this._bounds = { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 };

    this.dataset = new Proxy(
      {},
      {
        get: (_target, prop) => {
          if (typeof prop !== 'string') return undefined;
          return this._attrs.get(`data-${toKebabCase(prop)}`);
        },
        set: (_target, prop, value) => {
          if (typeof prop !== 'string') return true;
          this._attrs.set(`data-${toKebabCase(prop)}`, String(value));
          return true;
        },
        deleteProperty: (_target, prop) => {
          if (typeof prop !== 'string') return true;
          this._attrs.delete(`data-${toKebabCase(prop)}`);
          return true;
        },
        has: (_target, prop) => {
          if (typeof prop !== 'string') return false;
          return this._attrs.has(`data-${toKebabCase(prop)}`);
        },
      }
    );
  }

  get id() {
    return this._attrs.get('id') ?? '';
  }

  set id(val) {
    this._attrs.set('id', String(val));
  }

  get className() {
    return this._attrs.get('class') ?? '';
  }

  set className(val) {
    this._attrs.set('class', String(val));
  }

  get hidden() {
    return this.hasAttribute('hidden');
  }

  set hidden(val) {
    if (val) this.setAttribute('hidden', '');
    else this.removeAttribute('hidden');
  }

  get title() {
    return this._attrs.get('title') ?? '';
  }

  set title(val) {
    this.setAttribute('title', String(val));
  }

  get type() {
    return this._attrs.get('type') ?? '';
  }

  set type(val) {
    this.setAttribute('type', String(val));
  }

  get isContentEditable() {
    const attr = this._attrs.get('contenteditable');
    return attr === 'true' || attr === '';
  }

  set isContentEditable(val) {
    if (val) this.setAttribute('contenteditable', 'true');
    else this.removeAttribute('contenteditable');
  }

  setAttribute(name, value) {
    this._attrs.set(name, String(value));
  }

  getAttribute(name) {
    return this._attrs.has(name) ? this._attrs.get(name) : null;
  }

  hasAttribute(name) {
    return this._attrs.has(name);
  }

  removeAttribute(name) {
    this._attrs.delete(name);
  }

  closest(selector) {
    let cur = this;
    while (cur && cur.nodeType === 1) {
      if (matchesSelector(cur, selector)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] ?? null;
  }

  querySelectorAll(selector) {
    const results = [];
    const visit = (node) => {
      for (const child of node.children) {
        if (matchesSelector(child, selector)) {
          results.push(child);
        }
        visit(child);
      }
    };
    visit(this);
    return results;
  }

  focus() {
    if (this.ownerDocument) {
      this.ownerDocument.activeElement = this;
    }
  }

  click() {
    this.dispatchEvent(
      new MockEvent('click', { bubbles: true, cancelable: true, detail: 0 })
    );
  }

  setPointerCapture(pointerId) {
    this.ownerDocument?._captures.set(pointerId, this);
  }

  releasePointerCapture(pointerId) {
    if (this.ownerDocument?._captures.get(pointerId) === this) {
      this.ownerDocument._captures.delete(pointerId);
      this.dispatchEvent(
        new MockEvent('lostpointercapture', { bubbles: false, pointerId })
      );
    }
  }

  hasPointerCapture(pointerId) {
    return this.ownerDocument?._captures.get(pointerId) === this;
  }

  getBoundingClientRect() {
    return { ...this._bounds };
  }

  _setMockRect(width, height, left = 0, top = 0) {
    this.clientWidth = width;
    this.clientHeight = height;
    this._bounds = {
      left,
      top,
      width,
      height,
      right: left + width,
      bottom: top + height,
    };
  }
}

class MockDocument extends MockNode {
  constructor() {
    super(9, null);
    this.ownerDocument = this;
    this._captures = new Map();
    this.documentElement = new MockElement('html', this);
    this.head = new MockElement('head', this);
    this.body = new MockElement('body', this);
    this.documentElement.append(this.head, this.body);
    this.appendChild(this.documentElement);
    this.activeElement = this.body;
    this.title = '';
  }

  createElement(tag) {
    return new MockElement(tag, this);
  }

  createTextNode(text) {
    return new MockText(text, this);
  }

  createDocumentFragment() {
    return new MockDocumentFragment(this);
  }

  getElementById(id) {
    return this.querySelector(`#${id}`);
  }

  querySelector(selector) {
    return this.documentElement.querySelector(selector);
  }

  querySelectorAll(selector) {
    return this.documentElement.querySelectorAll(selector);
  }
}

class MockPiPWindow extends EventTarget {
  constructor(opts = {}) {
    super();
    this.document = new MockDocument();
    this.innerWidth = opts.width || 400;
    this.innerHeight = opts.height || 300;
    this.closed = false;
    this.focusedCount = 0;
  }

  focus() {
    this.focusedCount += 1;
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.dispatchEvent(new NativeEvent('pagehide'));
  }
}

export function createMemoryStorage() {
  const map = new Map();
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(String(key), String(value));
    },
    removeItem(key) {
      map.delete(String(key));
    },
    clear() {
      map.clear();
    },
    get size() {
      return map.size;
    },
  };
}

export function installDomGlobals({ width = 1280, height = 800 } = {}) {
  const saved = {
    document: globalThis.document,
    CustomEvent: globalThis.CustomEvent,
    Event: globalThis.Event,
    PointerEvent: globalThis.PointerEvent,
    KeyboardEvent: globalThis.KeyboardEvent,
    ResizeObserver: globalThis.ResizeObserver,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
    localStorage: globalThis.localStorage,
    innerWidth: globalThis.innerWidth,
    innerHeight: globalThis.innerHeight,
    addEventListener: globalThis.addEventListener,
    removeEventListener: globalThis.removeEventListener,
    dispatchEvent: globalThis.dispatchEvent,
    documentPictureInPicture: globalThis.documentPictureInPicture,
    getScreenDetails: globalThis.getScreenDetails,
    screen: globalThis.screen,
  };

  const doc = new MockDocument();
  doc.body._setMockRect(width, height);
  const storage = createMemoryStorage();
  const windowTarget = new EventTarget();

  let rafSeq = 0;
  const rafQueue = new Map();
  const observers = new Set();

  class MockResizeObserver {
    constructor(cb) {
      this._cb = cb;
      this._targets = new Set();
      observers.add(this);
    }

    observe(target) {
      this._targets.add(target);
    }

    unobserve(target) {
      this._targets.delete(target);
    }

    disconnect() {
      this._targets.clear();
      observers.delete(this);
    }

    _notify(target) {
      if (!this._targets.has(target)) return;
      this._cb([{ target, contentRect: target.getBoundingClientRect() }]);
    }
  }

  globalThis.document = doc;
  if (typeof globalThis.CustomEvent !== 'function') {
    globalThis.CustomEvent = PolyfillCustomEvent;
  }
  globalThis.PointerEvent = MockEvent;
  globalThis.KeyboardEvent = MockEvent;
  globalThis.ResizeObserver = MockResizeObserver;
  globalThis.localStorage = storage;
  globalThis.innerWidth = width;
  globalThis.innerHeight = height;

  globalThis.requestAnimationFrame = (cb) => {
    const id = ++rafSeq;
    rafQueue.set(id, cb);
    return id;
  };
  globalThis.cancelAnimationFrame = (id) => {
    rafQueue.delete(id);
  };

  globalThis.addEventListener = windowTarget.addEventListener.bind(windowTarget);
  globalThis.removeEventListener =
    windowTarget.removeEventListener.bind(windowTarget);
  globalThis.dispatchEvent = windowTarget.dispatchEvent.bind(windowTarget);

  function flushRAF() {
    const entries = [...rafQueue.entries()];
    rafQueue.clear();
    for (const [, cb] of entries) {
      cb(performance.now());
    }
  }

  function resizeWorkspace(workspaceEl, nextW, nextH) {
    workspaceEl._setMockRect(nextW, nextH);
    for (const ro of observers) {
      ro._notify(workspaceEl);
    }
  }

  function losePointerCapture(el, pointerId) {
    doc._captures.delete(pointerId);
    el.dispatchEvent(
      new MockEvent('lostpointercapture', { bubbles: false, pointerId })
    );
  }

  function enableDocumentPiP() {
    const pipWindows = [];
    globalThis.documentPictureInPicture = {
      async requestWindow(opts = {}) {
        const pipWin = new MockPiPWindow(opts);
        pipWindows.push(pipWin);
        return pipWin;
      },
    };
    return pipWindows;
  }

  function cleanup() {
    rafQueue.clear();
    observers.clear();
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) {
        delete globalThis[k];
      } else {
        globalThis[k] = v;
      }
    }
  }

  return {
    document: doc,
    storage,
    windowTarget,
    MockEvent,
    flushRAF,
    resizeWorkspace,
    losePointerCapture,
    enableDocumentPiP,
    getObserverCount: () => observers.size,
    cleanup,
  };
}
