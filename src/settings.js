// Persistent settings + quality presets.
const KEY = 'excavator-sim-settings-v1';

export const isMobile = (() => {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const touch = 'ontouchstart' in window || navigator.maxTouchPoints > 1;
  const iPadOS = /Macintosh/i.test(ua) && navigator.maxTouchPoints > 1;          // iPadOS pretends to be a Mac
  return /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || iPadOS || (touch && Math.min(screen.width, screen.height) < 900);
})();

export const QUALITY = {
  low: {
    cells: 320, shadows: 0, terrainShadows: false, triplanar: false, lod0: 48, lod1: 100, viewDist: 340,
    pebbleRadius: 12, grassRadius: 18, decorDensity: 0.55, sceneryDensity: 0.45, rain: 900, snow: 700, dust: 260, debris: 260, pixelRatio: 1, antialias: false, trucks: true,
  },
  medium: {
    cells: 384, shadows: 1, terrainShadows: false, triplanar: false, lod0: 60, lod1: 130, viewDist: 420,
    pebbleRadius: 20, grassRadius: 30, decorDensity: 0.8, sceneryDensity: 0.72, rain: 1600, snow: 1300, dust: 450, debris: 420, pixelRatio: 1.25, antialias: false, trucks: true,
  },
  high: {
    cells: 512, shadows: 2, terrainShadows: true, triplanar: true, lod0: 75, lod1: 160, viewDist: 520,
    pebbleRadius: 26, grassRadius: 42, decorDensity: 1, sceneryDensity: 1, rain: 2600, snow: 2200, dust: 700, debris: 600, pixelRatio: 1.75, antialias: true, trucks: true,
  },
};

export const DEFAULTS = {
  quality: isMobile ? 'low' : 'high',
  resolution: 1,           // multiplier on pixel ratio
  autoRes: true,           // dynamic resolution scaling
  showFps: false,
  fov: 72,
  audio: { master: 0.8, engine: 1, effects: 1, ambient: 0.7 },
  controls: { pattern: 'iso', deadzone: 0.12, sensitivity: 1, expo: 1.4, vibration: true, invertLook: false, lookSpeed: 1, touchLayout: 'right' },
  gameplay: { units: 'metric', headTrack: 0.9, shake: 0.5, hud: true, autoLights: true, trucks: true, weather: 'map', timeMode: 'map', timeOfDay: 12, timeScale: 0, tips: true, easyStart: true },
  map: { id: 'countryside', seed: 12345 },
  machine: { cls: 'standard', livery: 'yellow' },
  loadout: { adapter: 'none', tool: 'gp', size: 2 },
  stats: { dug: 0, earned: 0, hours: 0 },
  seenIntro: false,
  ver: 2,
};

function merge(a, b) {
  const out = Array.isArray(a) ? a.slice() : { ...a };
  for (const k of Object.keys(b || {})) {
    if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && a[k] && typeof a[k] === 'object') out[k] = merge(a[k], b[k]);
    else out[k] = b[k];
  }
  return out;
}

/** Name of the GPU the browser reports ('' if unknown). A throw-away context keeps this independent of the game's renderer. */
export function probeGPU() {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return '';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    const lose = gl.getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext();
    return name;
  } catch (e) { return ''; }
}

/** First-run default preset from the GPU: software renderers and phones start on Low, integrated Intel graphics on Medium. */
export function pickQuality(gpu) {
  if (/swiftshader|llvmpipe|softpipe|software|basic render/i.test(gpu)) return 'low';
  if (isMobile) return 'low';
  if (/intel/i.test(gpu) && !/\barc\b/i.test(gpu)) return 'medium';
  return 'high';
}

export class Settings {
  constructor() {
    this.data = JSON.parse(JSON.stringify(DEFAULTS));
    this.firstRun = true;
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const stored = JSON.parse(raw);
        this.data = merge(this.data, stored);
        this.firstRun = false;
        // v2: the cab camera was rebuilt (rigid to the cab, pitch follows the tool), so old camera tuning no longer applies
        if ((stored.ver || 1) < 2) { this.data.gameplay.headTrack = DEFAULTS.gameplay.headTrack; this.data.gameplay.shake = DEFAULTS.gameplay.shake; this.data.ver = 2; }
        // older saves stored a single attachment id; the tiltrotator used to be a tool of its own
        if (stored.attachment && !stored.loadout) {
          this.data.loadout = stored.attachment === 'trt' ? { adapter: 'trt', tool: 'ditch', size: 1 } : { adapter: 'none', tool: stored.attachment, size: 2 };
        }
      }
    } catch (e) { /* ignore */ }
    // ?quality=low|medium|high forces a preset for this visit (handy for testing and sharing links)
    try {
      const q = new URLSearchParams(location.search).get('quality');
      if (q && QUALITY[q]) { this.data.quality = q; this.firstRun = false; }
    } catch (e) { /* ignore */ }
    this.listeners = [];
  }
  get quality() { return QUALITY[this.data.quality] || QUALITY.medium; }
  save() { try { localStorage.setItem(KEY, JSON.stringify(this.data)); } catch (e) { /* ignore */ } }
  set(path, value) {
    const parts = path.split('.');
    let o = this.data;
    for (let i = 0; i < parts.length - 1; i++) o = o[parts[i]];
    o[parts[parts.length - 1]] = value;
    this.save();
    for (const l of this.listeners) l(path, value);
  }
  get(path) {
    let o = this.data;
    for (const p of path.split('.')) o = o[p];
    return o;
  }
  onChange(cb) { this.listeners.push(cb); }
  reset() { this.data = JSON.parse(JSON.stringify(DEFAULTS)); this.save(); }
}
