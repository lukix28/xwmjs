const ICON_SVG = [
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">',
  '<rect width="32" height="32" rx="6" fill="#090d1f"/>',
  '<rect x="2" y="2" width="28" height="28" rx="4.5" fill="none" stroke="#2ee2ff" stroke-width="1.5" stroke-opacity="0.75"/>',
  '<rect x="4" y="5" width="7" height="4" rx="0.8" fill="#ff3e8c"/>',
  '<rect x="12.5" y="5" width="7" height="4" rx="0.8" fill="#ff7a3a"/>',
  '<rect x="21" y="5" width="7" height="4" rx="0.8" fill="#f8d836"/>',
  '<rect x="4" y="10.5" width="7" height="4" rx="0.8" fill="#38f28e"/>',
  '<rect x="12.5" y="10.5" width="7" height="4" rx="0.8" fill="#2ee2ff"/>',
  '<rect x="21" y="10.5" width="7" height="4" rx="0.8" fill="#9868ff"/>',
  '<circle cx="19" cy="19.5" r="2.4" fill="#ffffff"/>',
  '<circle cx="19" cy="19.5" r="3.8" fill="none" stroke="#2ee2ff" stroke-opacity="0.55" stroke-width="1"/>',
  '<rect x="8" y="25" width="16" height="3.2" rx="1.2" fill="#2ee2ff"/>',
  '<rect x="8" y="25" width="3" height="3.2" rx="0.8" fill="#ff56b2"/>',
  '<rect x="21" y="25" width="3" height="3.2" rx="0.8" fill="#ff56b2"/>',
  '</svg>',
].join('');

const ICON_DATA_URI = `data:image/svg+xml,${encodeURIComponent(ICON_SVG)}`;
const WASM_URL = new URL('./breakout.wasm', import.meta.url).href;

const panelState = new WeakMap();

function formatScore(val) {
  const n = Number.isFinite(val) ? Math.max(0, Math.floor(val)) : 0;
  return String(n).padStart(6, '0');
}

function updatePanel(rt) {
  const refs = panelState.get(rt);
  if (!refs || !rt.exports) return;

  const score = typeof rt.exports.get_score === 'function' ? rt.exports.get_score() : 0;
  const level = typeof rt.exports.get_level === 'function' ? rt.exports.get_level() : 1;
  const lives = typeof rt.exports.get_lives === 'function' ? rt.exports.get_lives() : 0;

  if (score !== refs.lastScore) {
    refs.lastScore = score;
    refs.scoreVal.textContent = formatScore(score);
  }
  if (level !== refs.lastLevel) {
    refs.lastLevel = level;
    refs.levelVal.textContent = String(Math.max(1, level));
  }
  if (lives !== refs.lastLives) {
    refs.lastLives = lives;
    refs.livesVal.textContent = String(Math.max(0, lives));
    refs.actionBtn.textContent = lives <= 0 ? 'Restart' : 'Launch / Restart';
  }
}

function makeReadout(doc, labelText, initialText, color) {
  const wrap = doc.createElement('span');
  wrap.style.display = 'inline-flex';
  wrap.style.alignItems = 'center';
  wrap.style.gap = '4px';

  const label = doc.createElement('span');
  label.textContent = labelText;
  label.style.opacity = '0.72';

  const val = doc.createElement('strong');
  val.textContent = initialText;
  val.style.color = color;
  val.style.fontWeight = '700';

  wrap.append(label, val);
  return { wrap, val };
}

export function registerVoxelBreakout(host) {
  if (!host || typeof host.registerWasmApp !== 'function') {
    throw new TypeError('registerVoxelBreakout(host) requires an XAppHost instance.');
  }

  return host.registerWasmApp({
    id: 'wasm:voxel-breakout',
    title: 'Voxel Breakout',
    category: 'GAMES',
    icon: ICON_DATA_URI,
    singleton: false,
    defaultRect: { x: 40, y: 36, w: 480, h: 420 },
    minWidth: 320,
    minHeight: 260,
    wasmUrl: WASM_URL,
    width: 320,
    height: 240,
    pixelated: true,
    allowAudio: true,
    allowPShortcut: true,

    onControlPanel(panelEl, rt) {
      const doc = panelEl.ownerDocument || document;
      panelEl.textContent = '';

      const scoreReadout = makeReadout(doc, 'SCORE', '000000', '#70d2ff');
      const levelReadout = makeReadout(doc, 'LVL', '1', '#56ffb2');
      const livesReadout = makeReadout(doc, 'LIVES', '3', '#ff62b2');

      const actionBtn = doc.createElement('button');
      actionBtn.type = 'button';
      actionBtn.className = 'xwm-btn';
      actionBtn.textContent = 'Launch / Restart';
      actionBtn.style.marginLeft = 'auto';
      actionBtn.style.padding = '3px 10px';
      actionBtn.style.fontSize = '10px';
      actionBtn.style.cursor = 'pointer';

      actionBtn.addEventListener('click', () => {
        if (!rt.exports) return;
        const lives = typeof rt.exports.get_lives === 'function' ? rt.exports.get_lives() : 0;
        if (lives <= 0) {
          rt.exports.launch_ball?.();
        } else if (typeof rt.exports.launch_ball === 'function') {
          rt.exports.launch_ball();
        } else {
          rt.reset?.();
        }
        rt.renderNow?.();
        updatePanel(rt);
        rt.canvas?.focus?.();
      });

      panelEl.append(scoreReadout.wrap, levelReadout.wrap, livesReadout.wrap, actionBtn);

      panelState.set(rt, {
        scoreVal: scoreReadout.val,
        levelVal: levelReadout.val,
        livesVal: livesReadout.val,
        actionBtn,
        lastScore: -1,
        lastLevel: -1,
        lastLives: -1,
      });

      updatePanel(rt);
    },

    onRender(rt) {
      updatePanel(rt);
    },
  });
}

export default registerVoxelBreakout;
