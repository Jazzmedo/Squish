// Pure logic, no DOM: tested by `node test.mjs`.

// Settings schema: [type, ...args, default]. clean() walks it, so storage and form input can never hold bad values.
const SPEC = {
  fmt: ['enum', ['keep', 'jpeg', 'webp', 'avif', 'jxl', 'png', 'qoi', 'ico'], 'webp'],
  quality: ['int', 1, 100, 80],
  targetKB: ['int', 0, 100000, 0],          // 0 = off; otherwise search quality to fit under this
  rotate: ['enum', [0, 90, 180, 270], 0],
  resize: ['enum', ['none', 'long', 'pct', 'fit', 'exact'], 'none'],
  long: ['int', 16, 16384, 1920], pct: ['int', 1, 400, 50], w: ['int', 16, 16384, 1920], h: ['int', 16, 16384, 1080],
  noEnlarge: ['bool', true],
  method: ['enum', ['lanczos3', 'mitchell', 'catrom', 'triangle', 'magicKernelSharp2021', 'hqx', 'browser'], 'lanczos3'],
  linearRGB: ['bool', true],
  premultiply: ['bool', true],
  palette: ['bool', false],                 // reduce to `colors` colours
  colors: ['int', 2, 256, 256],
  dither: ['bool', true],
  bg: ['color', '#ffffff'],                 // fill behind transparency when the output has no alpha (JPG)
  suffix: ['name', '-squished'],
  adv: {
    jpeg: { progressive: ['bool', true], subsample: ['enum', ['auto', '420', '444'], 'auto'], smoothing: ['int', 0, 100, 0], trellis: ['bool', false], grayscale: ['bool', false] },
    webp: { effort: ['int', 0, 6, 4], lossless: ['bool', false], nearLossless: ['int', 0, 100, 100], alphaQuality: ['int', 0, 100, 100], sharpYuv: ['bool', false] },
    avif: { effort: ['int', 0, 10, 4], lossless: ['bool', false], subsample: ['enum', ['420', '444'], '420'], sharpness: ['int', 0, 7, 0], denoise: ['int', 0, 50, 0], sharpYuv: ['bool', false] },
    jxl: { effort: ['int', 1, 9, 7], lossless: ['bool', false], progressive: ['bool', false] },
    png: { effort: ['int', 0, 6, 2], interlace: ['bool', false] },
  },
};

function cleanBy(spec, raw) {
  const s = raw && typeof raw === 'object' ? raw : {}, out = {};
  for (const [k, t] of Object.entries(spec)) {
    if (!Array.isArray(t)) { out[k] = cleanBy(t, s[k]); continue; }
    const v = s[k], d = t.at(-1);
    out[k] = t[0] === 'enum' ? (t[1].find(o => String(o) === String(v)) ?? d)
      : t[0] === 'int' ? (v !== '' && v !== null && v !== undefined && Number.isFinite(+v) ? Math.min(t[2], Math.max(t[1], Math.round(+v))) : d)
      : t[0] === 'bool' ? (typeof v === 'boolean' ? v : d)
      : t[0] === 'color' ? (/^#[0-9a-f]{6}$/i.test(v) ? v : d)
      : typeof v === 'string' ? v.replace(/[\\/:*?"<>|\x00-\x1f]/g, '').slice(0, 40) : d; // 'name': safe file-name text
  }
  return out;
}
/** Anything from storage or the form -> valid settings (unknown keys dropped, bad values defaulted). */
export const clean = raw => cleanBy(SPEC, raw);
export const DEFAULTS = Object.freeze(clean(null));

const KEY = 'squish:settings';
export function loadSettings(store) {
  try { return clean(JSON.parse(store.getItem(KEY))); } catch { return clean(null); }
}
export function saveSettings(store, s) {
  try { store.setItem(KEY, JSON.stringify(clean(s))); } catch { /* private mode / storage full: settings just won't stick */ }
}

/* ---------- profiles: named settings, saved in the browser ---------- */
const PKEY = 'squish:profiles';
const starter = (name, s) => ({ name, s: clean(s) });
export const STARTER_PROFILES = [ // written once on first run; ordinary profiles after that
  starter('Web', { fmt: 'webp', quality: 80, resize: 'long', long: 1920 }),
  starter('Email', { fmt: 'jpeg', quality: 80, targetKB: 500, resize: 'long', long: 1600 }),
  starter('Archive', { fmt: 'jxl', adv: { jxl: { lossless: true } } }),
  starter('Favicon', { fmt: 'ico' }),
];
export function loadProfiles(store) {
  let raw;
  try { raw = store.getItem(PKEY); } catch {}
  if (raw == null) return STARTER_PROFILES.map(p => ({ ...p }));
  return parseProfiles(raw) ?? [];
}
/** JSON text (a saved list, or an exported file) -> clean profiles, or null if it isn't a profile list. */
export function parseProfiles(text) {
  let v;
  try { v = JSON.parse(text); } catch { return null; }
  const list = Array.isArray(v) ? v : v?.profiles;
  if (!Array.isArray(list)) return null;
  return list.filter(p => typeof p?.name === 'string' && p.name.trim()).map(p => ({ name: p.name.trim().slice(0, 40), s: clean(p.s) }));
}
export const exportProfiles = list => JSON.stringify({ app: 'squish', kind: 'profiles', version: 1, profiles: list }, null, 2);
/** Imported profiles replace same-named ones (case-insensitive) in place; new ones go at the end. */
export function mergeProfiles(list, incoming) {
  const out = [...list];
  for (const p of incoming) {
    const i = out.findIndex(x => x.name.toLowerCase() === p.name.toLowerCase());
    i < 0 ? out.push(p) : (out[i] = p);
  }
  return out;
}
export function saveProfiles(store, list) {
  try { store.setItem(PKEY, JSON.stringify(list)); } catch {}
}
/** clean() always emits keys in schema order, so the JSON compares settings exactly. */
export const sameSettings = (a, b) => JSON.stringify(clean(a)) === JSON.stringify(clean(b));
export const profileName = (list, s) => list.find(p => sameSettings(p.s, s))?.name ?? '';

/** Output size for a w×h source. */
export function fitSize(w, h, s) {
  if (s.resize === 'exact') return [s.w, s.h]; // stretch, proportions ignored
  let k = 1;
  if (s.resize === 'long') k = s.long / Math.max(w, h);
  else if (s.resize === 'pct') k = s.pct / 100;
  else if (s.resize === 'fit') k = Math.min(s.w / w, s.h / h);
  if (s.noEnlarge) k = Math.min(k, 1);
  return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))];
}

export const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/avif': 'avif', 'image/jxl': 'jxl', 'image/qoi': 'qoi', 'image/x-icon': 'ico' };

/** True when quality (and max file size) don't apply. */
export function isLossless(mime, s) {
  const f = EXT[mime] === 'jpg' ? 'jpeg' : EXT[mime];
  return ['png', 'qoi', 'ico'].includes(f) || !!s.adv[f]?.lossless;
}

/** Settings -> the option object each @jsquash encoder takes. */
export function encodeOptions(mime, s, q = s.quality) {
  const a = s.adv;
  switch (mime) {
    case 'image/jpeg': {
      const j = a.jpeg;
      return { quality: q, progressive: j.progressive, smoothing: j.smoothing, color_space: j.grayscale ? 1 : 3,
        auto_subsample: j.subsample === 'auto', chroma_subsample: j.subsample === '444' ? 1 : 2,
        trellis_multipass: j.trellis, trellis_opt_zero: j.trellis, trellis_opt_table: j.trellis };
    }
    case 'image/webp': {
      const w = a.webp;
      return { quality: w.lossless ? 100 : q, method: w.effort, lossless: +w.lossless, near_lossless: w.lossless ? w.nearLossless : 100,
        alpha_quality: w.alphaQuality, use_sharp_yuv: +w.sharpYuv, exact: +w.lossless };
    }
    case 'image/avif': {
      const v = a.avif;
      return { quality: q, speed: 10 - v.effort, lossless: v.lossless, subsample: v.subsample === '444' ? 3 : 1,
        sharpness: v.sharpness, denoiseLevel: v.denoise, enableSharpYUV: v.sharpYuv };
    }
    case 'image/jxl': return { quality: a.jxl.lossless ? 100 : q, effort: a.jxl.effort, lossless: a.jxl.lossless, progressive: a.jxl.progressive };
    case 'image/png': return { level: a.png.effort, interlace: a.png.interlace };
    default: return {};
  }
}

/** Favicon sizes for a source whose longest side is `long` px. */
export const icoSizes = long => { const s = [16, 32, 48, 256].filter(n => n <= long); return s.length ? s : [16]; };

/** pngs: [{size, data: Uint8Array}] (square PNGs, size <= 256) -> Uint8Array of a .ico */
export function ico(pngs) {
  const head = 6 + 16 * pngs.length;
  const out = new Uint8Array(head + pngs.reduce((a, p) => a + p.data.length, 0));
  const v = new DataView(out.buffer);
  v.setUint16(2, 1, true); v.setUint16(4, pngs.length, true); // type 1 = icon
  let off = head;
  pngs.forEach((p, i) => {
    const e = 6 + 16 * i;
    out[e] = out[e + 1] = p.size & 255;          // 256 is stored as 0
    v.setUint16(e + 4, 1, true); v.setUint16(e + 6, 32, true); // planes, bits per pixel
    v.setUint32(e + 8, p.data.length, true); v.setUint32(e + 12, off, true);
    out.set(p.data, off); off += p.data.length;
  });
  return out;
}

/** "My Photo.HEIC" + image/webp -> "My Photo-squished.webp" */
export function outName(name, mime, suffix) {
  const stem = name.replace(/\.[^.]*$/, '') || 'image';
  return stem + suffix + '.' + EXT[mime];
}

/* ---------- ZIP (store only: images are already compressed) ---------- */
const CRC = new Uint32Array(256).map((_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n;
});
export function crc32(bytes) {
  let c = ~0;
  for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return ~c >>> 0;
}

/** files: [{name, data: Uint8Array}] -> Uint8Array of a .zip. Duplicate names get " (2)", " (3)"... */
export function zip(files, date = new Date()) {
  // ponytail: no ZIP64, so the total must stay under 4 GB; add ZIP64 if anyone squishes that much at once
  const enc = new TextEncoder();
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  const day = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  const seen = new Set(), local = [], central = [];
  let off = 0;
  for (const f of files) {
    let name = f.name, n = 1;
    while (seen.has(name.toLowerCase())) name = f.name.replace(/(\.[^.]*)?$/, ` (${++n})$1`);
    seen.add(name.toLowerCase());
    const nm = enc.encode(name), crc = crc32(f.data), size = f.data.length;
    const head = (sig, extra) => {
      const b = new DataView(new ArrayBuffer(extra ? 46 : 30));
      let p = 0;
      const u16 = v => { b.setUint16(p, v, true); p += 2; }, u32 = v => { b.setUint32(p, v, true); p += 4; };
      u32(sig); if (extra) u16(20);
      u16(20); u16(0x0800); u16(0); u16(time); u16(day); // version, UTF-8 names, stored
      u32(crc); u32(size); u32(size); u16(nm.length); u16(0);
      if (extra) { u16(0); u16(0); u16(0); u32(0); u32(off); }
      return new Uint8Array(b.buffer);
    };
    local.push(head(0x04034b50, false), nm, f.data);
    central.push(head(0x02014b50, true), nm);
    off += 30 + nm.length + size;
  }
  const cdSize = central.reduce((a, b) => a + b.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, off, true);
  const parts = [...local, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(parts.reduce((a, b) => a + b.length, 0));
  let p = 0;
  for (const x of parts) { out.set(x, p); p += x.length; }
  return out;
}
