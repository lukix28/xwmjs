const MANDELBROT_ICON =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">' +
      '<rect width="32" height="32" rx="6" fill="#060c24"/>' +
      '<circle cx="17" cy="16" r="11" fill="#0c48a8" opacity="0.75"/>' +
      '<circle cx="17" cy="16" r="8.5" fill="#14b8ec" opacity="0.8"/>' +
      '<circle cx="17" cy="16" r="6" fill="#ffd24a" opacity="0.9"/>' +
      '<circle cx="17" cy="16" r="4.6" fill="#060c24"/>' +
      '<circle cx="10" cy="16" r="3" fill="#14b8ec" opacity="0.9"/>' +
      '<circle cx="10" cy="16" r="2.1" fill="#060c24"/>' +
      '<circle cx="6.6" cy="16" r="1.1" fill="#f5fbff"/>' +
      '<circle cx="17" cy="9.2" r="1.3" fill="#f5fbff"/>' +
      '<circle cx="17" cy="22.8" r="1.3" fill="#f5fbff"/>' +
    '</svg>'
  );

const PALETTES = [
  { id: 0, label: 'Cosmic Electric' },
  { id: 1, label: 'Magma Ember' },
  { id: 2, label: 'Neon Synthwave' },
  { id: 3, label: 'Emerald Aurora' },
];

const PRESETS = [
  { id: 0, label: 'Home' },
  { id: 1, label: 'Seahorse' },
  { id: 2, label: 'Elephant' },
  { id: 3, label: 'Julia' },
];

function formatZoom(z) {
  if (!Number.isFinite(z) || z <= 0) return '1.0x';
  if (z >= 1e6) return `${z.toExponential(2)}x`;
  if (z >= 1000) return `${Math.round(z).toLocaleString('en-US')}x`;
  if (z >= 10) return `${z.toFixed(1)}x`;
  return `${z.toFixed(2)}x`;
}

function makeButton(label, title) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'xwm-btn';
  btn.textContent = label;
  if (title) btn.title = title;
  btn.style.padding = '2px 7px';
  btn.style.fontSize = '10px';
  btn.style.cursor = 'pointer';
  return btn;
}

export function registerMandelbrotExplorer(host) {
  return host.registerWasmApp({
    id: 'wasm:mandelbrot-explorer',
    title: 'Mandelbrot Explorer',
    category: 'GRAPHICS',
    icon: MANDELBROT_ICON,
    defaultRect: { x: 40, y: 310, w: 480, h: 410 },
    minWidth: 320,
    minHeight: 260,
    wasmUrl: new URL('./mandelbrot.wasm', import.meta.url).href,
    width: 320,
    height: 240,
    pixelated: false,
    allowAudio: false,

    onInit(rt) {
      rt.canvas.addEventListener('contextmenu', (ev) => {
        ev.preventDefault();
      });
    },

    onControlPanel(panelEl, rt) {
      const wrap = document.createElement('div');
      wrap.style.display = 'flex';
      wrap.style.flexWrap = 'wrap';
      wrap.style.alignItems = 'center';
      wrap.style.gap = '8px';
      wrap.style.width = '100%';

      /* Mode Toggle */
      const modeBtn = makeButton('Mode: Mandelbrot', 'Toggle Mandelbrot / Julia set (J)');
      const animLabel = document.createElement('label');
      const animCheck = document.createElement('input');
      animCheck.type = 'checkbox';
      animCheck.title = 'Animate Julia c parameter along cardioid orbit';
      const animText = document.createElement('span');
      animText.textContent = 'Orbit';
      animLabel.append(animCheck, animText);

      /* Palette Selector */
      const palLabel = document.createElement('label');
      const palText = document.createElement('span');
      palText.textContent = 'Palette';
      const palSelect = document.createElement('select');
      for (const p of PALETTES) {
        const opt = document.createElement('option');
        opt.value = String(p.id);
        opt.textContent = p.label;
        palSelect.append(opt);
      }
      palLabel.append(palText, palSelect);

      /* Iterations Slider */
      const iterLabel = document.createElement('label');
      const iterText = document.createElement('span');
      iterText.textContent = 'Iter';
      const iterInput = document.createElement('input');
      iterInput.type = 'range';
      iterInput.min = '32';
      iterInput.max = '512';
      iterInput.step = '16';
      iterInput.value = '256';
      iterInput.style.width = '84px';
      const iterVal = document.createElement('span');
      iterVal.textContent = '256';
      iterVal.style.minWidth = '26px';
      iterLabel.append(iterText, iterInput, iterVal);

      /* Zoom Readout */
      const zoomSpan = document.createElement('span');
      zoomSpan.textContent = 'Zoom: 1.00x';
      zoomSpan.style.marginLeft = 'auto';
      zoomSpan.style.opacity = '0.9';

      /* Preset Bookmarks Row */
      const presetRow = document.createElement('div');
      presetRow.style.display = 'flex';
      presetRow.style.flexWrap = 'wrap';
      presetRow.style.alignItems = 'center';
      presetRow.style.gap = '4px';
      presetRow.style.width = '100%';

      const presetTitle = document.createElement('span');
      presetTitle.textContent = 'Bookmarks:';
      presetTitle.style.opacity = '0.8';
      presetTitle.style.marginRight = '2px';
      presetRow.append(presetTitle);

      const syncUi = () => {
        const ex = rt.exports;
        if (!ex) return;
        const mode = typeof ex.get_mode === 'function' ? ex.get_mode() : 0;
        const pal = typeof ex.get_palette === 'function' ? ex.get_palette() : 0;
        const maxIter = typeof ex.get_max_iter === 'function' ? ex.get_max_iter() : 256;
        const zoom = typeof ex.get_zoom === 'function' ? ex.get_zoom() : 1;

        modeBtn.textContent = mode ? 'Mode: Julia' : 'Mode: Mandelbrot';
        animLabel.style.opacity = mode ? '1' : '0.45';
        animCheck.disabled = !mode;
        palSelect.value = String(pal);
        iterInput.value = String(Math.max(32, Math.min(512, maxIter)));
        iterVal.textContent = String(maxIter);
        zoomSpan.textContent = `Zoom: ${formatZoom(zoom)}`;
      };

      const renderAndSync = () => {
        rt.renderNow();
        syncUi();
      };

      modeBtn.addEventListener('click', () => {
        const ex = rt.exports;
        if (!ex?.set_mode) return;
        const cur = typeof ex.get_mode === 'function' ? ex.get_mode() : 0;
        ex.set_mode(cur ? 0 : 1);
        if (cur) {
          ex.set_animate?.(0);
          animCheck.checked = false;
        }
        renderAndSync();
      });

      animCheck.addEventListener('change', () => {
        const ex = rt.exports;
        if (!ex?.set_animate) return;
        ex.set_animate(animCheck.checked ? 1 : 0);
      });

      palSelect.addEventListener('change', () => {
        const ex = rt.exports;
        if (!ex?.set_palette) return;
        ex.set_palette(Number(palSelect.value) | 0);
        renderAndSync();
      });

      iterInput.addEventListener('input', () => {
        const val = Number(iterInput.value) | 0;
        iterVal.textContent = String(val);
        const ex = rt.exports;
        if (!ex?.set_max_iter) return;
        ex.set_max_iter(val);
        rt.renderNow();
      });

      for (const preset of PRESETS) {
        const b = makeButton(preset.label, `Jump to ${preset.label} preset`);
        b.addEventListener('click', () => {
          const ex = rt.exports;
          if (!ex?.zoom_preset) return;
          ex.zoom_preset(preset.id);
          if (preset.id !== 3) {
            ex.set_animate?.(0);
            animCheck.checked = false;
          }
          renderAndSync();
        });
        presetRow.append(b);
      }

      wrap.append(modeBtn, animLabel, palLabel, iterLabel, zoomSpan);
      panelEl.append(wrap, presetRow);

      /* Keep controls in sync with direct canvas interactions */
      const scheduleSync = () => queueMicrotask(syncUi);
      rt.canvas.addEventListener('pointerup', scheduleSync);
      rt.canvas.addEventListener('wheel', scheduleSync, { passive: true });
      rt.canvas.addEventListener('keydown', scheduleSync);

      rt.ready.then(syncUi);
    },
  });
}

export default registerMandelbrotExplorer;
