const ICON_SVG = [
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24">',
  '<rect x="1" y="1" width="22" height="22" rx="3" fill="#0e1118" stroke="#3c4654" stroke-width="1.5"/>',
  '<rect x="3.5" y="3.5" width="17" height="5.5" rx="1" fill="#07131a" stroke="#1e3c4a" stroke-width="0.8"/>',
  '<polyline points="4.5,6.5 6.8,6.5 8.2,4.4 9.8,8.2 11.4,4.8 13.0,7.6 14.8,5.4 16.5,6.5 19.5,6.5" fill="none" stroke="#1ee8c0" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>',
  '<rect x="4" y="11" width="3.2" height="2.4" rx="0.4" fill="#ff5630"/>',
  '<rect x="8.2" y="11" width="3.2" height="2.4" rx="0.4" fill="#232938"/>',
  '<rect x="12.4" y="11" width="3.2" height="2.4" rx="0.4" fill="#ffaa22"/>',
  '<rect x="16.6" y="11" width="3.2" height="2.4" rx="0.4" fill="#232938"/>',
  '<rect x="4" y="14.3" width="3.2" height="2.4" rx="0.4" fill="#232938"/>',
  '<rect x="8.2" y="14.3" width="3.2" height="2.4" rx="0.4" fill="#00d4ff"/>',
  '<rect x="12.4" y="14.3" width="3.2" height="2.4" rx="0.4" fill="#14e084"/>',
  '<rect x="16.6" y="14.3" width="3.2" height="2.4" rx="0.4" fill="#00d4ff"/>',
  '<rect x="4" y="17.6" width="3.2" height="2.4" rx="0.4" fill="#d048ff"/>',
  '<rect x="8.2" y="17.6" width="3.2" height="2.4" rx="0.4" fill="#232938"/>',
  '<rect x="12.4" y="17.6" width="3.2" height="2.4" rx="0.4" fill="#d048ff"/>',
  '<rect x="16.6" y="17.6" width="3.2" height="2.4" rx="0.4" fill="#ff7ae8"/>',
  '</svg>',
].join('');

const ICON_DATA_URI = `data:image/svg+xml,${encodeURIComponent(ICON_SVG)}`;

const PRESETS = [
  { id: 0, label: 'Acid' },
  { id: 1, label: 'Break' },
  { id: 2, label: 'Arp' },
  { id: 3, label: 'Clear' },
];

const uiRefs = new WeakMap();

function pad2(n) {
  const v = Math.max(0, Math.min(99, n | 0));
  return v < 10 ? `0${v}` : `${v}`;
}

function syncPanelUi(rt) {
  const ui = uiRefs.get(rt);
  const ex = rt?.exports;
  if (!ui || !ex) return;

  const bpm = typeof ex.get_bpm === 'function' ? ex.get_bpm() | 0 : 124;
  if (ui.lastBpm !== bpm) {
    ui.lastBpm = bpm;
    ui.bpmSlider.value = String(bpm);
    ui.bpmVal.textContent = `${bpm} BPM`;
  }

  const playing = typeof ex.get_playing === 'function' ? Boolean(ex.get_playing()) : true;
  if (ui.lastPlaying !== playing) {
    ui.lastPlaying = playing;
    ui.playBtn.textContent = playing ? 'STOP' : 'PLAY';
    ui.playBtn.setAttribute('aria-pressed', playing ? 'true' : 'false');
    ui.playBtn.style.borderColor = playing ? '#14e084' : '#ffaa22';
    ui.playBtn.style.color = playing ? '#8cffc8' : '#ffd27a';
  }

  const step = typeof ex.get_current_step === 'function' ? ex.get_current_step() | 0 : 0;
  if (ui.lastStep !== step) {
    ui.lastStep = step;
    ui.stepVal.textContent = `STEP ${pad2(step + 1)}/16`;
  }

  const preset = typeof ex.get_preset === 'function' ? ex.get_preset() | 0 : 0;
  if (ui.lastPreset !== preset) {
    ui.lastPreset = preset;
    for (const [pid, btn] of ui.presetButtons) {
      const active = pid === preset;
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      btn.style.borderColor = active ? '#d048ff' : '';
      btn.style.color = active ? '#ff9cf0' : '';
    }
  }
}

export function registerSynthSequencer(host) {
  return host.registerWasmApp({
    id: 'wasm:synth-sequencer',
    title: 'Synth Sequencer',
    category: 'AUDIO',
    icon: ICON_DATA_URI,
    defaultRect: { x: 540, y: 310, w: 500, h: 360 },
    minWidth: 340,
    minHeight: 240,
    width: 320,
    height: 200,
    pixelated: true,
    allowAudio: true,
    wasmUrl: new URL('./synth.wasm', import.meta.url).href,

    onControlPanel(panelEl, rt) {
      const doc = panelEl.ownerDocument || globalThis.document;
      if (!doc) return;

      const playBtn = doc.createElement('button');
      playBtn.type = 'button';
      playBtn.className = 'xwm-btn';
      playBtn.textContent = 'STOP';
      playBtn.title = 'Toggle sequencer transport (Space)';
      playBtn.addEventListener('click', () => {
        const ex = rt.exports;
        if (!ex) return;
        const currentlyPlaying = typeof ex.get_playing === 'function' ? Boolean(ex.get_playing()) : true;
        ex.set_playing?.(currentlyPlaying ? 0 : 1);
        syncPanelUi(rt);
        rt.renderNow();
      });

      const bpmLabel = doc.createElement('label');
      bpmLabel.textContent = 'Tempo ';

      const bpmSlider = doc.createElement('input');
      bpmSlider.type = 'range';
      bpmSlider.min = '60';
      bpmSlider.max = '200';
      bpmSlider.step = '1';
      bpmSlider.value = '124';
      bpmSlider.setAttribute('aria-label', 'Sequencer tempo in BPM');

      const bpmVal = doc.createElement('span');
      bpmVal.textContent = '124 BPM';
      bpmVal.style.minWidth = '54px';
      bpmVal.style.color = '#ffce5c';

      bpmSlider.addEventListener('input', () => {
        const val = parseInt(bpmSlider.value, 10);
        if (Number.isFinite(val)) {
          rt.exports?.set_bpm?.(val);
          syncPanelUi(rt);
          rt.renderNow();
        }
      });

      bpmLabel.append(bpmSlider, bpmVal);

      const presetWrap = doc.createElement('div');
      presetWrap.style.display = 'inline-flex';
      presetWrap.style.alignItems = 'center';
      presetWrap.style.gap = '4px';

      const presetTag = doc.createElement('span');
      presetTag.textContent = 'Preset:';
      presetTag.style.opacity = '0.8';
      presetWrap.appendChild(presetTag);

      const presetButtons = new Map();
      for (const preset of PRESETS) {
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = 'xwm-btn';
        btn.textContent = preset.label;
        btn.addEventListener('click', () => {
          rt.exports?.load_preset?.(preset.id);
          syncPanelUi(rt);
          rt.renderNow();
        });
        presetButtons.set(preset.id, btn);
        presetWrap.appendChild(btn);
      }

      const stepVal = doc.createElement('span');
      stepVal.textContent = 'STEP 01/16';
      stepVal.style.marginLeft = 'auto';
      stepVal.style.color = '#40e8ff';
      stepVal.style.fontWeight = '600';

      panelEl.append(playBtn, bpmLabel, presetWrap, stepVal);

      uiRefs.set(rt, {
        playBtn,
        bpmSlider,
        bpmVal,
        stepVal,
        presetButtons,
        lastBpm: -1,
        lastPlaying: null,
        lastStep: -1,
        lastPreset: -1,
      });

      syncPanelUi(rt);
    },

    onRender(rt) {
      syncPanelUi(rt);
    },
  });
}

export default registerSynthSequencer;
