/**
 * Life Lab — Cellular Automata & Falling-Sand Sandbox for xappjs
 * Modes: Conway's Game of Life, Brian's Brain, Falling Sand Sandbox
 */

const ICON_SVG = [
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">',
  '<rect width="32" height="32" rx="6" fill="#070b14"/>',
  '<rect x="1" y="1" width="30" height="30" rx="5" fill="none" stroke="#1e3a4f" stroke-width="1"/>',
  '<rect x="5" y="5" width="6" height="6" rx="1" fill="#00e5ff"/>',
  '<rect x="13" y="5" width="6" height="6" rx="1" fill="#1eff8c"/>',
  '<rect x="21" y="13" width="6" height="6" rx="1" fill="#ffd426"/>',
  '<rect x="5" y="21" width="6" height="6" rx="1" fill="#2952e3"/>',
  '<rect x="13" y="13" width="6" height="6" rx="1" fill="#00f5b8"/>',
  '<rect x="13" y="21" width="6" height="6" rx="1" fill="#ffd426"/>',
  '<rect x="21" y="21" width="6" height="6" rx="1" fill="#ff922b"/>',
  '</svg>',
].join('');

const LIFE_LAB_ICON = 'data:image/svg+xml,' + encodeURIComponent(ICON_SVG);

const MODE_OPTIONS = [
  { value: '0', label: 'Conway Life', specialLabel: 'Glider Gun' },
  { value: '1', label: "Brian's Brain", specialLabel: 'Sparks' },
  { value: '2', label: 'Falling Sand', specialLabel: 'Funnel' },
];

const ELEMENT_OPTIONS = [
  { value: '1', label: 'Sand' },
  { value: '2', label: 'Water' },
  { value: '3', label: 'Stone' },
  { value: '4', label: 'Fire' },
  { value: '0', label: 'Erase' },
];

function makeOption(value, label) {
  const opt = document.createElement('option');
  opt.value = value;
  opt.textContent = label;
  return opt;
}

function makeButton(label, title, onClick) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'xwm-btn';
  btn.textContent = label;
  btn.title = title;
  btn.addEventListener('click', onClick);
  return btn;
}

/**
 * Registers the Life Lab WebAssembly app on an XAppHost instance.
 * @param {import('../../xapp.js').XAppHost} host
 */
export function registerLifeLab(host) {
  const uiSyncMap = new Map();
  const stepCounts = new Map();

  host.registerWasmApp({
    id: 'wasm:life-lab',
    title: 'Life Lab',
    category: 'SCIENCE',
    icon: LIFE_LAB_ICON,
    defaultRect: { x: 540, y: 36, w: 480, h: 420 },
    minWidth: 280,
    minHeight: 240,
    width: 160,
    height: 120,
    pixelated: true,
    allowAudio: true,
    wasmUrl: new URL('./life.wasm', import.meta.url).href,

    onStep(rt) {
      const sync = uiSyncMap.get(rt.winId);
      if (!sync) return;
      const count = (stepCounts.get(rt.winId) || 0) + 1;
      if (count < 8) {
        stepCounts.set(rt.winId, count);
        return;
      }
      stepCounts.set(rt.winId, 0);
      if (!sync()) {
        uiSyncMap.delete(rt.winId);
        stepCounts.delete(rt.winId);
      }
    },

    onControlPanel(panelEl, rt) {
      const modeLabel = document.createElement('label');
      modeLabel.textContent = 'Mode ';
      const modeSel = document.createElement('select');
      for (const m of MODE_OPTIONS) {
        modeSel.append(makeOption(m.value, m.label));
      }
      modeLabel.append(modeSel);

      const elLabel = document.createElement('label');
      elLabel.textContent = 'Elem ';
      const elSel = document.createElement('select');
      for (const e of ELEMENT_OPTIONS) {
        elSel.append(makeOption(e.value, e.label));
      }
      elLabel.append(elSel);

      const brushLabel = document.createElement('label');
      brushLabel.textContent = 'Brush ';
      const brushRange = document.createElement('input');
      brushRange.type = 'range';
      brushRange.min = '1';
      brushRange.max = '8';
      brushRange.step = '1';
      brushRange.value = '3';
      const brushVal = document.createElement('span');
      brushVal.textContent = '3';
      brushLabel.append(brushRange, brushVal);

      const seedBtn = makeButton('Seed', 'Random soup / layered sandbox (R)', () => {
        rt.exports?.load_preset?.(1);
        rt.renderNow();
        syncUi();
      });

      const specialBtn = makeButton(
        'Glider/Funnel',
        'Load signature preset: Glider Gun, Sparks, or Sand Funnel (G)',
        () => {
          rt.exports?.load_preset?.(2);
          rt.renderNow();
          syncUi();
        }
      );

      const clearBtn = makeButton('Clear', 'Clear grid (C)', () => {
        rt.exports?.load_preset?.(0);
        rt.renderNow();
        syncUi();
      });

      const readout = document.createElement('span');
      readout.className = 'xapp-stat';
      readout.textContent = 'Gen 0 | Live 0';

      function syncUi() {
        if (!panelEl.isConnected) return false;
        const ex = rt.exports;
        if (!ex) return true;
        const mode = typeof ex.get_mode === 'function' ? ex.get_mode() : 0;
        const elem = typeof ex.get_element === 'function' ? ex.get_element() : 1;
        const brush = typeof ex.get_brush === 'function' ? ex.get_brush() : 3;
        const gen = typeof ex.get_generation === 'function' ? ex.get_generation() : 0;
        const live = typeof ex.get_live_count === 'function' ? ex.get_live_count() : 0;

        modeSel.value = String(mode);
        elSel.value = String(elem);
        elSel.disabled = mode !== 2;
        elLabel.style.opacity = mode === 2 ? '1' : '0.45';
        brushRange.value = String(brush);
        brushVal.textContent = String(brush);
        specialBtn.textContent = MODE_OPTIONS[mode]?.specialLabel || 'Preset';
        readout.textContent = `Gen ${gen} | Live ${live}`;
        return true;
      }

      modeSel.addEventListener('change', () => {
        const nextMode = Number.parseInt(modeSel.value, 10) || 0;
        rt.exports?.set_mode?.(nextMode);
        rt.renderNow();
        syncUi();
      });

      elSel.addEventListener('change', () => {
        const nextEl = Number.parseInt(elSel.value, 10);
        if (!Number.isNaN(nextEl)) {
          rt.exports?.set_element?.(nextEl);
          syncUi();
        }
      });

      brushRange.addEventListener('input', () => {
        const b = Number.parseInt(brushRange.value, 10) || 1;
        rt.exports?.set_brush?.(b);
        brushVal.textContent = String(b);
      });

      panelEl.append(modeLabel, elLabel, brushLabel, seedBtn, specialBtn, clearBtn, readout);
      uiSyncMap.set(rt.winId, syncUi);
      syncUi();
    },
  });

  return host;
}

export default registerLifeLab;
