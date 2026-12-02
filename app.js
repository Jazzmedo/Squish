import { DEFAULTS, clean, loadSettings, saveSettings, fitSize, outName, zip, ico, icoSizes, isLossless, encodeOptions, EXT, loadProfiles, saveProfiles, sameSettings, profileName, parseProfiles, exportProfiles, mergeProfiles } from './squish.js';

const $ = id => document.getElementById(id);
const form = $('set'), queue = $('queue'), drop = $('drop');
const kb = b => b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB';
const h = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const MIME = { jpeg: 'image/jpeg', webp: 'image/webp', avif: 'image/avif', jxl: 'image/jxl', png: 'image/png', qoi: 'image/qoi', ico: 'image/x-icon' };
const FMT_NAME = { 'image/jpeg': 'JPG', 'image/png': 'PNG', 'image/webp': 'WebP', 'image/avif': 'AVIF', 'image/jxl': 'JPEG XL', 'image/qoi': 'QOI', 'image/x-icon': 'ICO' };
const ext = f => (f.name.match(/\.([^.]+)$/)?.[1] ?? '').toLowerCase();
const isHeic = f => ['heic', 'heif'].includes(ext(f)) || /^image\/hei[cf]/.test(f.type);
const isJxl = f => ext(f) === 'jxl' || f.type === 'image/jxl';
const isQoi = f => ext(f) === 'qoi' || f.type === 'image/qoi';
const isImage = f => f.type.startsWith('image/') || isHeic(f) || isJxl(f) || isQoi(f);
const pct = (a, b) => Math.round((1 - b / a) * 100);
const MAX_PARALLEL = 2;

/* ---------- theme (theme.js already applied the saved choice before paint) ---------- */
const store = (() => { try { return localStorage; } catch { return { getItem: () => null, setItem() {} }; } })();
const paintTheme = () => {
  const light = document.documentElement.dataset.theme === 'light';
  $('theme').setAttribute('aria-label', light ? 'Switch to dark theme' : 'Switch to light theme');
  document.querySelector('meta[name=theme-color]').content = light ? '#f8f5f0' : '#130e0a';
};
$('theme').addEventListener('click', () => {
  const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
  document.documentElement.dataset.theme = next;
  try { store.setItem('squish:theme', next); } catch {}
  paintTheme();
});
paintTheme();

/* ---------- WebAssembly codecs in workers ---------- */
const workers = [], pending = new Map();
let msgId = 0;
function codec(msg, transfer = []) {
  if (workers.length < MAX_PARALLEL) {
    const w = new Worker('codec.worker.js', { type: 'module' });
    w.n = 0;
    w.onmessage = ({ data }) => {
      const p = pending.get(data.id); pending.delete(data.id); w.n--;
      data.err ? p.no(new Error(data.err)) : p.ok(data);
    };
    w.onerror = () => { for (const [id, p] of pending) if (p.w === w) { pending.delete(id); w.n--; p.no(new Error('codec')); } };
    workers.push(w);
  }
  const w = workers.reduce((a, b) => a.n <= b.n ? a : b);
  w.n++;
  return new Promise((ok, no) => { const id = ++msgId; pending.set(id, { ok, no, w }); w.postMessage({ ...msg, id }, transfer); });
}
// canvas encoders are the fallback if a wasm codec fails to load (Safari's canvas can't write WebP)
const canvasWebp = await new Promise(r => {
  const c = document.createElement('canvas'); c.width = c.height = 2;
  c.toBlob(b => r(b?.type === 'image/webp'), 'image/webp', .5);
});
const CANVAS_OK = new Set(['image/jpeg', 'image/png', ...(canvasWebp ? ['image/webp'] : [])]);

/* ---------- settings: form <-> localStorage ----------
   One panel edits either the shared settings (nothing ticked) or just the ticked images (`picked`).
   An image with `it.s` set has its own settings; `it.s === null` follows the shared ones. */
let settings = loadSettings(store), profiles = loadProfiles(store);
const picked = new Set();
const sOf = it => it.s ?? settings;
const shown = () => picked.size ? sOf(picked.values().next().value) : settings;
const HINTS = {
  keep: 'Each image keeps its format. HEIC becomes JPG; GIF and BMP become PNG.',
  jpeg: 'Encoded with mozjpeg: small photos that open everywhere. No transparency.',
  webp: 'WebP is the best all-round choice for websites. Keeps transparency.',
  avif: 'The smallest files every modern browser opens. Slower to make. Keeps transparency.',
  jxl: 'Excellent quality per byte, but only Safari opens it today. Good for archiving.',
  png: 'Lossless, optimised with oxipng. Keeps transparency. Large for photos.',
  qoi: 'Lossless and very fast to decode. Few apps open it; mostly for games and tools.',
  ico: 'A favicon with 16, 32, 48 and 256 px sizes inside. Resize and colour settings are skipped.',
};
const flat = (o, p = '') => Object.entries(o).flatMap(([k, v]) => v && typeof v === 'object' ? flat(v, p + k + '.') : [[p + k, v]]);
function outputs() { for (const o of document.querySelectorAll('output[data-of]')) o.value = $(o.dataset.of).value; }
function paint() {
  const s = shown(), n = picked.size;
  outputs();
  $('fmt-hint').textContent = HINTS[s.fmt];
  $('suffix-eg').textContent = 'Example: ' + outName('beach', MIME[s.fmt] ?? 'image/jpeg', s.suffix);
  form.classList.toggle('scoped', !!n);
  $('set-title').textContent = n ? `Settings for ${n} selected image${n > 1 ? 's' : ''}` : 'Settings for all images';
  $('set-note').textContent = n ? 'Only these change' : 'Saved in this browser';
  $('scope-acts').hidden = !n;
  $('revert').hidden = ![...picked].some(it => it.s);
  $('profile').value = profileName(profiles, s);
  $('prof-del').hidden = !$('profile').value;
  $('prof-hint').textContent = n ? `Picking a profile applies it to the ${n} selected.` : 'Picking a profile applies it to all images.';
}
function renderProfiles() {
  $('profile').replaceChildren(new Option('Custom', ''), ...profiles.map(p => new Option(p.name, p.name)));
}
function writeForm() {
  for (const [k, v] of flat(shown())) {
    const el = form.elements[k];
    if (!el) continue;
    if (el instanceof RadioNodeList) el.value = String(v);
    else if (el.type === 'checkbox') el.checked = v;
    else el.value = k === 'targetKB' && !v ? '' : v;
  }
  paint();
}
function readForm() {
  const o = {};
  for (const el of form.elements) {
    if (!el.name || (el.type === 'radio' && !el.checked)) continue;
    const keys = el.name.split('.'), last = keys.pop();
    keys.reduce((a, k) => a[k] ??= {}, o)[last] = el.type === 'checkbox' ? el.checked : el.value;
  }
  if (o.targetKB === '') o.targetKB = 0;
  return clean(o);
}
/** Apply only the fields that changed between `from` and `to` onto `base`, so ticked images with different formats keep them when you move one slider. */
function patch(base, from, to) {
  const was = new Map(flat(from)), o = structuredClone(base);
  for (const [k, v] of flat(to)) if (was.get(k) !== v) { const ks = k.split('.'), last = ks.pop(); ks.reduce((a, x) => a[x], o)[last] = v; }
  return clean(o);
}
let redo = 0;
const dirty = new Set();
function changed(next, whole = false) { // whole: a profile / reset replaces everything instead of patching
  if (picked.size) {
    const before = shown();
    for (const it of picked) {
      const s = whole ? next : patch(sOf(it), before, next);
      it.s = sameSettings(s, settings) ? null : s; // matching the shared settings again = back to following them
      dirty.add(it);
    }
  } else {
    settings = next;
    saveSettings(store, next);
    for (const it of items) if (!it.s) dirty.add(it);
  }
  paint();
  clearTimeout(redo);
  redo = setTimeout(() => { rerun([...dirty]); dirty.clear(); }, 350); // wait for typing / slider drags to settle
}
form.addEventListener('input', e => { if (e.target.name) changed(readForm()); });
form.addEventListener('submit', e => e.preventDefault());
form.addEventListener('focusout', writeForm); // show the clamped value after leaving a field
$('reset').addEventListener('click', () => { changed(clean(DEFAULTS), true); writeForm(); });
$('revert').addEventListener('click', () => {
  const list = [...picked].filter(it => it.s);
  for (const it of list) it.s = null;
  rerun(list); writeForm();
});

/* profiles */
const note = (text, undo = false) => { $('prof-msg').textContent = text; $('prof-undo').hidden = !undo; };
let undone = null;
$('profile').addEventListener('change', e => {
  const p = profiles.find(x => x.name === e.target.value);
  if (!p) return paint();
  changed(clean(p.s), true); writeForm(); note('');
});
const newOpen = open => { $('prof-new').hidden = !open; $('prof-pick').hidden = open; };
$('prof-save').addEventListener('click', () => {
  newOpen(true);
  $('prof-name').value = profileName(profiles, shown());
  $('prof-name').focus(); $('prof-name').select();
});
const cancelNew = () => { newOpen(false); $('prof-save').focus(); };
function saveProfile() {
  const name = $('prof-name').value.trim().slice(0, 40);
  if (!name) { note('Type a name first.'); return $('prof-name').focus(); }
  const i = profiles.findIndex(p => p.name.toLowerCase() === name.toLowerCase()), p = { name, s: clean(shown()) };
  i < 0 ? profiles.push(p) : (profiles[i] = p);
  saveProfiles(store, profiles); renderProfiles(); newOpen(false); paint(); items.forEach(render);
  $('profile').focus();
  note(i < 0 ? `Saved “${name}”.` : `Updated “${name}”.`);
}
$('prof-ok').addEventListener('click', saveProfile);
$('prof-cancel').addEventListener('click', cancelNew);
$('prof-name').addEventListener('keydown', e => {
  if (e.key === 'Enter') { e.preventDefault(); saveProfile(); }
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancelNew(); }
});
function setProfiles(list, msg, undoMsg) { // every destructive change keeps the old list for one Undo
  undone = undoMsg ? { list: profiles, msg: undoMsg } : null;
  profiles = list;
  saveProfiles(store, profiles); renderProfiles(); paint(); items.forEach(render);
  note(msg, !!undoMsg);
}
$('prof-del').addEventListener('click', () => {
  const name = $('profile').value;
  if (!name) return;
  setProfiles(profiles.filter(p => p.name !== name), `Deleted “${name}”.`, `Restored “${name}”.`);
  $('profile').focus();
});
$('prof-undo').addEventListener('click', () => {
  if (!undone) return;
  setProfiles(undone.list, undone.msg);
  $('profile').focus();
});
$('prof-export').addEventListener('click', () => {
  if (!profiles.length) return note('There are no profiles to export yet.');
  save(new Blob([exportProfiles(profiles)], { type: 'application/json' }), 'squish-profiles.json');
  note(`Exported ${profiles.length} profile${profiles.length === 1 ? '' : 's'}.`);
});
$('prof-import').addEventListener('click', () => $('prof-file').click());
$('prof-file').addEventListener('change', async e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  const got = f.size < 1048576 ? parseProfiles(await f.text()) : null;
  if (!got?.length) return note(`“${f.name}” doesn’t contain Squish profiles.`);
  const replaced = got.filter(p => profiles.some(x => x.name.toLowerCase() === p.name.toLowerCase())).length;
  setProfiles(mergeProfiles(profiles, got),
    `Imported ${got.length} profile${got.length === 1 ? '' : 's'}` + (replaced ? `, ${replaced} replaced a profile with the same name.` : '.'),
    'Import undone.');
});
saveProfiles(store, profiles); // first run: keep the starter profiles so deleting them sticks
renderProfiles();
writeForm();

/* ---------- decoding: the browser first, then HEIC / JPEG XL / QOI decoders ---------- */
let heicLib = null; // loaded only when a HEIC arrives in a browser that can't open it (Safari can)
const loadHeic = () => heicLib ??= new Promise((ok, no) => {
  const s = document.createElement('script');
  s.src = 'vendor/libheif.js';
  s.onload = async () => { try { const lib = window.libheif; ok(typeof lib === 'function' ? await lib() : lib); } catch { heicLib = null; no(new Error('heic')); } };
  s.onerror = () => { heicLib = null; no(new Error('heic')); };
  document.head.append(s);
});
async function decode(f) {
  try { return await createImageBitmap(f, { imageOrientation: 'from-image' }); } catch {}
  if (isJxl(f) || isQoi(f)) {
    const buf = await f.arrayBuffer();
    const r = await codec({ op: 'decode', fmt: isJxl(f) ? 'jxl' : 'qoi', buf }, [buf]).catch(() => { throw new Error('read'); });
    return createImageBitmap(new ImageData(new Uint8ClampedArray(r.buf), r.w, r.h));
  }
  if (!isHeic(f)) throw new Error('read');
  const lh = await loadHeic();
  const imgs = new lh.HeifDecoder().decode(new Uint8Array(await f.arrayBuffer()));
  if (!imgs?.length) throw new Error('read');
  const im = imgs[0], w = im.get_width(), ht = im.get_height(), c = canvas(w, ht);
  const x = c.getContext('2d'), d = x.createImageData(w, ht);
  await new Promise((ok, no) => im.display(d, r => r ? ok() : no(new Error('read'))));
  x.putImageData(d, 0, 0);
  imgs.forEach(i => i.free?.());
  return createImageBitmap(c);
}
function canvas(w, ht) { const c = document.createElement('canvas'); c.width = w; c.height = ht; return c; }
const toBlob = (c, type, q) => new Promise(r => c.toBlob(r, type, q));
/** Draw a bitmap rotated by `rot` degrees into a W×H canvas (W×H are the rotated dimensions), optionally over a solid colour. */
function draw(bmp, W, H, rot, bg) {
  const c = canvas(W, H), x = c.getContext('2d', { willReadFrequently: true });
  if (bg) { x.fillStyle = bg; x.fillRect(0, 0, W, H); }
  x.imageSmoothingQuality = 'high';
  x.translate(W / 2, H / 2); x.rotate(rot * Math.PI / 180);
  const [dw, dh] = rot % 180 ? [H, W] : [W, H];
  x.drawImage(bmp, -dw / 2, -dh / 2, dw, dh);
  return c;
}
/** A URL an <img> can show: the blob itself, or a decoded PNG copy (HEIC, JPEG XL, QOI); rotated if asked. */
async function viewUrl(blob, name, rot = 0) {
  if (!rot) try { (await createImageBitmap(blob)).close(); return URL.createObjectURL(blob); } catch {}
  const bmp = await decode(new File([blob], name, { type: blob.type }));
  const c = draw(bmp, rot % 180 ? bmp.height : bmp.width, rot % 180 ? bmp.width : bmp.height, rot, null);
  bmp.close();
  return URL.createObjectURL(await toBlob(c, 'image/png'));
}
function hasAlpha(bmp) { // look for transparent pixels on a small copy
  const k = Math.min(1, 256 / Math.max(bmp.width, bmp.height));
  const c = canvas(Math.max(1, Math.round(bmp.width * k)), Math.max(1, Math.round(bmp.height * k)));
  const x = c.getContext('2d'); x.drawImage(bmp, 0, 0, c.width, c.height);
  const d = x.getImageData(0, 0, c.width, c.height).data;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 250) return true;
  return false;
}

/* ---------- the pipeline: decode -> rotate -> resize -> reduce colours -> encode ---------- */
function pickMime(fmt, file) {
  if (fmt !== 'keep') return MIME[fmt];
  if (isHeic(file)) return 'image/jpeg';
  if (isJxl(file)) return 'image/jxl';
  if (isQoi(file)) return 'image/qoi';
  return EXT[file.type] ? file.type : 'image/png';
}
async function makeIco(src) { // each size letterboxed into a transparent square
  const sizes = icoSizes(Math.max(src.width, src.height)), pngs = [];
  for (const n of sizes) {
    const c = canvas(n, n), x = c.getContext('2d'), k = n / Math.max(src.width, src.height);
    const w = Math.max(1, Math.round(src.width * k)), ht = Math.max(1, Math.round(src.height * k));
    x.imageSmoothingQuality = 'high';
    x.drawImage(src, (n - w) / 2, (n - ht) / 2, w, ht);
    pngs.push({ size: n, data: new Uint8Array(await (await toBlob(c, 'image/png')).arrayBuffer()) });
  }
  return { out: new Blob([ico(pngs)], { type: 'image/x-icon' }), sizes };
}

async function squish(item, s) {
  // ponytail: decodes again on every settings change instead of caching bitmaps (48 MB each for a 12 MP photo); cache if re-runs feel slow
  const bmp = await decode(item.file);
  item.ow = bmp.width; item.oh = bmp.height;
  const mime = pickMime(s.fmt, item.file);
  item.alpha = mime !== 'image/jpeg' && item.file.type !== 'image/jpeg' && hasAlpha(bmp);
  const turned = s.rotate % 180 !== 0;
  const sw = turned ? bmp.height : bmp.width, sh = turned ? bmp.width : bmp.height;

  if (mime === 'image/x-icon') {
    const src = draw(bmp, sw, sh, s.rotate, null);
    bmp.close();
    const { out, sizes } = await makeIco(src);
    const n = sizes.at(-1);
    return { out, w: n, h: n, mime, sizes, rot: s.rotate, kept: false, over: false };
  }

  const [w, ht] = fitSize(sw, sh, s);
  const viaBrowser = s.method === 'browser' || (w === sw && ht === sh);
  // JPG has no transparency: flatten onto the chosen colour before resizing, so edges blend correctly
  const c = draw(bmp, viaBrowser ? w : sw, viaBrowser ? ht : sh, s.rotate, mime === 'image/jpeg' ? s.bg : null);
  bmp.close();
  let px = { buf: c.getContext('2d').getImageData(0, 0, c.width, c.height).data.buffer, w: c.width, h: c.height };
  c.width = c.height = 0; // free the pixels now, not at GC time
  if (!viaBrowser) {
    px = await codec({ op: 'resize', buf: px.buf, w: px.w, h: px.h, W: w, H: ht, method: s.method, linearRGB: s.linearRGB, premultiply: s.premultiply }, [px.buf])
      .catch(() => { throw new Error('codec'); });
  }
  if (s.palette) {
    px = await codec({ op: 'quantize', buf: px.buf, w, h: ht, colors: s.colors, dither: s.dither }, [px.buf])
      .catch(() => { throw new Error('codec'); });
  }
  const pixels = new Uint8ClampedArray(px.buf); // kept: the target-size search encodes several times

  const enc = async q => {
    const buf = pixels.slice().buffer; // a copy: transferring detaches it
    try {
      const r = await codec({ op: 'encode', mime, opts: encodeOptions(mime, s, q), buf, w, h: ht }, [buf]);
      return new Blob([r.buf], { type: mime });
    } catch (e) {
      console.warn('wasm encoder failed, trying the browser', e);
      if (!CANVAS_OK.has(mime)) throw new Error('codec');
      const cc = canvas(w, ht);
      cc.getContext('2d').putImageData(new ImageData(pixels, w, ht), 0, 0);
      return toBlob(cc, mime, q / 100);
    }
  };
  let out, over = false;
  if (isLossless(mime, s)) out = await enc(100);
  else if (s.targetKB) { // binary search: highest quality that fits, at most 7 encodes
    let lo = 1, hi = s.quality;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1, b = await enc(mid);
      if (!b) break;
      if (b.size <= s.targetKB * 1024) { out = b; lo = mid + 1; } else hi = mid - 1;
    }
    if (!out) { out = await enc(1); over = true; }
  } else out = await enc(s.quality);
  if (!out) throw new Error('big');
  if (out.type !== mime) throw new Error('codec');
  const kept = !s.rotate && !s.palette && mime === item.file.type && w === item.ow && ht === item.oh && out.size >= item.file.size;
  return { out: kept ? item.file : out, w, h: ht, mime, rot: s.rotate, kept, over };
}
const ERRORS = {
  read: 'Couldn’t read this file. It may be damaged or not really an image.',
  heic: 'Couldn’t load the iPhone photo converter. Reload the page and try again.',
  codec: 'Couldn’t run the encoder for this format. Reload the page and try again.',
  big: 'Too large for this browser to process. Pick a resize and it will try again.',
};
const errText = e => ERRORS[e.message] ?? ERRORS.read;

/* ---------- queue ---------- */
let items = [], active = 0, nextId = 0;

function add(files) {
  const fresh = files.filter(isImage);
  if (!fresh.length) return;
  for (const file of fresh) {
    const it = { id: nextId++, file, state: 'wait', gen: 0, url: null, thumb: URL.createObjectURL(file) };
    it.el = document.createElement('li');
    it.el.className = 'item';
    it.el.innerHTML = `<label class="pick"><input type="checkbox" class="sel" aria-label="Select ${h(file.name)}"></label><img class="thumb" alt="" src="${it.thumb}">
      <div class="txt"><p class="name" title="${h(file.name)}">${h(file.name)}</p><p class="meta"></p></div>
      <div class="sizes"></div>
      <div class="acts"><button type="button" class="link cmp" hidden>Compare</button><a class="btn ghost dl" hidden>Download</a></div>
      <button type="button" class="icon-btn rm" aria-label="Remove ${h(file.name)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>`;
    it.el.querySelector('.thumb').onerror = e => { e.target.onerror = null; e.target.removeAttribute('src'); it.noThumb = true; }; // HEIC/JXL/QOI: preview from the output once squished
    it.el.querySelector('.rm').onclick = () => remove(it);
    it.el.querySelector('.sel').onchange = e => { e.target.checked ? picked.add(it) : picked.delete(it); scopeChanged(); };
    it.el.querySelector('.cmp').onclick = () => compare(it);
    items.push(it);
    queue.append(it.el);
    render(it);
  }
  pump();
}
function remove(it) {
  items = items.filter(i => i !== it);
  if (picked.delete(it)) scopeChanged();
  URL.revokeObjectURL(it.thumb); if (it.url) URL.revokeObjectURL(it.url);
  it.el.remove();
  totals();
}
function rerun(list) {
  for (const it of list) if (items.includes(it)) { it.gen++; it.state = 'wait'; render(it); }
  pump();
}
function pump() {
  while (active < MAX_PARALLEL) {
    const it = items.find(i => i.state === 'wait');
    if (!it) break;
    active++;
    it.state = 'busy'; render(it);
    const gen = it.gen, live = () => it.gen === gen && items.includes(it);
    const s = sOf(it);
    squish(it, s).then(r => {
      if (!live()) return;
      if (it.url) URL.revokeObjectURL(it.url);
      Object.assign(it, { sizes: null }, r, { url: URL.createObjectURL(r.out), name: outName(it.file.name, r.mime, s.suffix), err: null, state: 'done' });
    }, e => {
      if (!live()) return;
      console.error(it.file.name, e);
      Object.assign(it, { err: errText(e), out: null, state: 'err' });
    }).finally(() => {
      active--;
      if (live()) render(it);
      pump();
    });
  }
  totals();
}
const showable = mime => !['image/jxl', 'image/qoi'].includes(mime);
function render(it) {
  const el = it.el, meta = el.querySelector('.meta'), sizes = el.querySelector('.sizes');
  const dl = el.querySelector('.dl'), cmp = el.querySelector('.cmp');
  el.classList.toggle('busy', it.state === 'busy');
  el.classList.toggle('wait', it.state === 'wait');
  const done = it.state === 'done';
  dl.hidden = cmp.hidden = !done;
  if (it.state === 'err') {
    meta.innerHTML = `<span class="err">${h(it.err)}</span>`;
    sizes.innerHTML = '';
  } else if (done) {
    const p = pct(it.file.size, it.out.size);
    const resized = it.w !== (it.rot % 180 ? it.oh : it.ow) || it.h !== (it.rot % 180 ? it.ow : it.oh);
    meta.innerHTML = ownTag(it) + (it.sizes ? `<b>${it.sizes.join(', ')} px</b> icon` : resized ? `${it.ow}×${it.oh} → <b>${it.w}×${it.h}</b>` : `<b>${it.w}×${it.h}</b>`) + ` · ${FMT_NAME[it.mime]}`
      + (it.rot ? ` · rotated ${it.rot}°` : '')
      + (it.kept ? ' · original was already smaller, kept it' : '')
      + (it.over ? ` · <span class="err">can’t reach ${sOf(it).targetKB} KB, try resizing</span>` : '');
    sizes.innerHTML = `<s>${kb(it.file.size)}</s><b>${kb(it.out.size)}</b>`
      + `<span class="pill${p < 0 ? ' grew' : p === 0 ? ' same' : ''}">${p < 0 ? '+' + -p + '% bigger' : p === 0 ? 'same' : '−' + p + '%'}</span>`;
    dl.href = it.url; dl.download = it.name;
    dl.setAttribute('aria-label', 'Download ' + it.name);
    if ((it.noThumb || it.rot) && showable(it.mime)) el.querySelector('.thumb').src = it.url;
  } else {
    meta.innerHTML = ownTag(it) + (it.state === 'busy' ? 'Squishing…' : 'Waiting');
    if (!it.out) sizes.innerHTML = `<s>${kb(it.file.size)}</s>`;
  }
  totals();
}
function ownTag(it) {
  if (!it.s) return '';
  const p = profileName(profiles, it.s);
  return `<span class="own">${p ? h(p) : 'Own settings'}</span> `;
}
/* ---------- selection ---------- */
function scopeChanged() {
  for (const it of items) it.el.querySelector('.sel').checked = picked.has(it);
  newOpen(false); note('');
  writeForm(); totals();
}
function clearPicked() { picked.clear(); scopeChanged(); }
$('sel-all').addEventListener('change', e => { picked.clear(); if (e.target.checked) items.forEach(it => picked.add(it)); scopeChanged(); });
$('sel-clear').addEventListener('click', clearPicked);
$('sel-done').addEventListener('click', clearPicked);
$('sel-edit').addEventListener('click', () => form.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }));
document.addEventListener('keydown', e => { if (e.key === 'Escape' && picked.size && !dlg.open) clearPicked(); });

function totals() {
  const n = items.length, done = items.filter(i => i.state === 'done');
  const working = items.filter(i => i.state === 'wait' || i.state === 'busy').length;
  $('total').hidden = !n;
  $('empty-note').hidden = !!n;
  drop.classList.toggle('compact', !!n);
  const a = done.reduce((s, i) => s + i.file.size, 0), b = done.reduce((s, i) => s + i.out.size, 0);
  const p = a ? pct(a, b) : 0;
  $('sum').innerHTML = working
    ? `Squishing… <b>${n - working}</b> of <b>${n}</b> done`
    : `<b>${done.length}</b> image${done.length === 1 ? '' : 's'} · ${kb(a)} → <b>${kb(b)}</b> · `
      + (p >= 0 ? `<span class="saved">${p}% smaller</span>` : `${-p}% bigger`);
  $('zip').disabled = !!working || !done.length;
  $('zip').textContent = done.length === 1 ? 'Download' : `Download all ${done.length} (.zip)`;
  $('qhead').hidden = n < 2;
  $('sel-all').checked = n > 0 && picked.size === n;
  $('sel-all').indeterminate = picked.size > 0 && picked.size < n;
  $('selbar').hidden = !picked.size;
  $('sel-n').textContent = `${picked.size} selected`;
}

/* ---------- downloads ---------- */
function save(blob, name) {
  const a = document.createElement('a'), url = URL.createObjectURL(blob);
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
$('zip').addEventListener('click', async () => {
  const done = items.filter(i => i.state === 'done');
  if (done.length === 1) return done[0].el.querySelector('.dl').click();
  const files = await Promise.all(done.map(async i => ({ name: i.name, data: new Uint8Array(await i.out.arrayBuffer()) })));
  save(new Blob([zip(files)], { type: 'application/zip' }), `squished-${new Date().toISOString().slice(0, 10)}.zip`);
});
$('clear').addEventListener('click', () => [...items].forEach(remove));

/* ---------- input: picker, folder, drag and drop, paste, share sheet ---------- */
$('pick').addEventListener('click', () => $('files').click());
$('pick-dir').addEventListener('click', () => $('dir').click());
drop.addEventListener('click', e => { if (!e.target.closest('button')) $('files').click(); });
for (const id of ['files', 'dir']) $(id).addEventListener('change', e => { add([...e.target.files]); e.target.value = ''; });

async function walk(entry, out) { // folders dropped from the file manager
  if (entry.isFile) return out.push(await new Promise((ok, no) => entry.file(ok, no)));
  if (!entry.isDirectory) return;
  const reader = entry.createReader();
  for (let batch; (batch = await new Promise((ok, no) => reader.readEntries(ok, no))).length;) {
    for (const e of batch) await walk(e, out);
  }
}
let depth = 0;
document.addEventListener('dragenter', e => { if (e.dataTransfer.types.includes('Files')) { depth++; drop.classList.add('over'); } });
document.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; drop.classList.remove('over'); } });
document.addEventListener('dragover', e => e.preventDefault());
document.addEventListener('drop', async e => {
  e.preventDefault(); depth = 0; drop.classList.remove('over');
  const entries = [...e.dataTransfer.items].map(i => i.webkitGetAsEntry?.()).filter(Boolean);
  if (!entries.length) return add([...e.dataTransfer.files]);
  const files = [];
  for (const en of entries) await walk(en, files).catch(() => {});
  add(files);
});
document.addEventListener('paste', e => {
  if (e.target.closest?.('input,select')) return;
  add([...e.clipboardData.files]);
});

// installed app: "Share → Squish" posts files to sw.js, which parks them in a cache and opens ./?share
if ('serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('sw.js').catch(e => console.warn('service worker', e));
if (new URLSearchParams(location.search).has('share') && 'caches' in window) {
  const cache = await caches.open('squish-share');
  const files = [];
  for (const req of await cache.keys()) {
    const res = await cache.match(req);
    files.push(new File([await res.blob()], decodeURIComponent(res.headers.get('x-name') || 'shared-image'), { type: res.headers.get('content-type') || '' }));
    await cache.delete(req);
  }
  history.replaceState(null, '', location.pathname);
  add(files);
}

/* ---------- compare dialog: two sides, each Original / Current / Try other settings; pan and zoom ---------- */
const dlg = $('cmp'), stage = $('c-stage'), mix = $('c-mix'), imgL = $('c-l'), imgR = $('c-r');
let cur = null, view = { k: 1, tx: 0, ty: 0, bw: 0, bh: 0, nw: 1 }, sideUrl = { l: null, r: null }, opened = 0, tryRes = null, tryTimer = 0;

const setMix = v => { stage.style.setProperty('--mix', v + '%'); mix.value = v; };
mix.addEventListener('input', () => setMix(+mix.value));
function applyView() {
  const t = `translate(${view.tx}px,${view.ty}px) scale(${view.k})`;
  for (const im of [imgL, imgR]) {
    im.style.width = view.bw + 'px'; im.style.height = view.bh + 'px'; im.style.transform = t;
    im.classList.toggle('px', im.naturalWidth > 0 && view.bw * view.k / im.naturalWidth >= 2); // show real pixels when zoomed in
  }
  $('z-fit').textContent = Math.round(view.bw * view.k / view.nw * 100) + '%';
}
function fitView() { // contain the original-sized box in the stage
  const W = stage.clientWidth, H = stage.clientHeight, nw = imgL.naturalWidth || imgR.naturalWidth, nh = imgL.naturalHeight || imgR.naturalHeight;
  if (!nw || !W) return;
  const s = Math.min(W / nw, H / nh, 1);
  view = { k: 1, bw: nw * s, bh: nh * s, nw, tx: (W - nw * s) / 2, ty: (H - nh * s) / 2 };
  applyView();
}
function zoomAt(x, y, f) {
  const k = Math.min(64, Math.max(.25, view.k * f)), r = k / view.k;
  view.tx = x - (x - view.tx) * r; view.ty = y - (y - view.ty) * r; view.k = k;
  applyView();
}
const stageXY = e => { const b = stage.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
const centre = () => [stage.clientWidth / 2, stage.clientHeight / 2];
$('z-in').onclick = () => zoomAt(...centre(), 1.5);
$('z-out').onclick = () => zoomAt(...centre(), 1 / 1.5);
$('z-fit').onclick = fitView;
stage.addEventListener('wheel', e => { e.preventDefault(); zoomAt(...stageXY(e), Math.exp(-e.deltaY * .0015)); }, { passive: false });
stage.addEventListener('dblclick', e => {
  if (e.target.closest('.handle')) return;
  const actual = view.nw / view.bw; // zoom that shows 1 image pixel per screen pixel
  Math.abs(view.k - actual) < .01 ? fitView() : zoomAt(...stageXY(e), actual / view.k);
});
const pts = new Map();
let mode = null, pinch = 0;
const dist = () => { const [a, b] = [...pts.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
stage.addEventListener('pointerdown', e => {
  if (e.target === mix) return;
  stage.setPointerCapture(e.pointerId);
  pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pts.size === 2) { mode = 'pinch'; pinch = dist(); }
  else mode = e.target.closest('.handle') ? 'split' : 'pan';
  stage.classList.toggle('panning', mode === 'pan');
});
stage.addEventListener('pointermove', e => {
  const p = pts.get(e.pointerId);
  if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  p.x = e.clientX; p.y = e.clientY;
  if (mode === 'split') setMix(Math.min(100, Math.max(0, stageXY(e)[0] / stage.clientWidth * 100)));
  else if (mode === 'pan') { view.tx += dx; view.ty += dy; applyView(); }
  else if (mode === 'pinch' && pts.size === 2) {
    const d = dist(), [a, b] = [...pts.values()], r = stage.getBoundingClientRect();
    zoomAt((a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top, d / pinch);
    pinch = d;
  }
});
const up = e => { pts.delete(e.pointerId); mode = pts.size === 1 ? 'pan' : null; stage.classList.remove('panning'); };
stage.addEventListener('pointerup', up);
stage.addEventListener('pointercancel', up);
new ResizeObserver(() => dlg.open && fitView()).observe(stage);

const LABEL = { orig: 'Original', cur: 'Current', try: 'Trying' };
function info(r, file) {
  const p = pct(file.size, r.out.size);
  const dims = r.sizes ? r.sizes.at(-1) + ' px icon' : `${r.w}×${r.h}`;
  return `${dims} · <b>${kb(r.out.size)}</b> ${FMT_NAME[r.mime]} · ` + (p >= 0 ? `<span class="saved">${p}% smaller</span>` : `<span class="grew">${-p}% bigger</span>`);
}
async function showSide(side) {
  const it = cur, me = opened, sel = $(side === 'l' ? 'c-lsel' : 'c-rsel').value, img = side === 'l' ? imgL : imgR;
  const infoEl = $(side === 'l' ? 'c-linfo' : 'c-rinfo');
  $(side === 'l' ? 'c-tl' : 'c-tr').textContent = LABEL[sel];
  if (side === 'r') { $('c-try').hidden = $('c-use-row').hidden = sel !== 'try'; }
  let url;
  if (sel === 'orig') {
    infoEl.innerHTML = `${it.ow}×${it.oh} · <b>${kb(it.file.size)}</b> original`;
    url = await viewUrl(it.file, it.file.name, it.rot).catch(() => null);
  } else if (sel === 'cur') {
    infoEl.innerHTML = info(it, it.file);
    url = await viewUrl(it.out, it.name).catch(() => null);
  } else {
    clearTimeout(tryTimer);
    return new Promise(done => { tryTimer = setTimeout(async () => { await runTry(me); done(); }, 300); });
  }
  if (me !== opened) return url && URL.revokeObjectURL(url);
  setSide(side, url);
}
function setSide(side, url) {
  const img = side === 'l' ? imgL : imgR;
  if (sideUrl[side]) URL.revokeObjectURL(sideUrl[side]);
  sideUrl[side] = url;
  if (!url) return img.removeAttribute('src');
  img.onload = () => (view.bw ? applyView() : fitView());
  img.src = url;
}
async function runTry(me) {
  const it = cur, fmt = $('c-fmt').value, quality = +$('c-q').value;
  const s = clean({ ...sOf(it), fmt, quality, targetKB: 0 });
  $('c-status').hidden = false; $('c-status').textContent = `Encoding ${FMT_NAME[MIME[fmt]]}…`;
  $('c-rinfo').textContent = '';
  try {
    const r = await squish({ file: it.file }, s);
    if (me !== opened) return;
    tryRes = { fmt, quality };
    $('c-rinfo').innerHTML = info(r, it.file);
    setSide('r', await viewUrl(r.out, 'try.' + EXT[r.mime]));
  } catch (e) {
    if (me === opened) $('c-rinfo').innerHTML = `<span class="grew">${h(errText(e))}</span>`;
  } finally {
    if (me === opened) $('c-status').hidden = true;
  }
}
$('c-lsel').onchange = () => showSide('l');
$('c-rsel').onchange = () => showSide('r');
$('c-fmt').onchange = () => showSide('r');
$('c-q').oninput = () => { outputs(); showSide('r'); };
$('c-use').onclick = () => { // just this image
  if (!tryRes) return;
  const s = clean({ ...sOf(cur), ...tryRes });
  cur.s = sameSettings(s, settings) ? null : s;
  rerun([cur]); writeForm();
  dlg.close();
};
$('c-use-all').onclick = () => { // shared settings, and every image goes back to them
  if (!tryRes) return;
  settings = clean({ ...settings, ...tryRes });
  saveSettings(store, settings);
  for (const it of items) it.s = null;
  rerun(items); writeForm();
  dlg.close();
};
$('c-close').addEventListener('click', () => dlg.close());
dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
dlg.addEventListener('close', () => {
  opened++; clearTimeout(tryTimer);
  for (const s of ['l', 'r']) setSide(s, null);
  view.bw = 0;
});
function compare(it) {
  cur = it; opened++; tryRes = null;
  $('c-title').textContent = it.name;
  stage.classList.toggle('alpha', !!it.alpha);
  $('c-lsel').value = 'orig'; $('c-rsel').value = 'cur';
  const s = sOf(it);
  $('c-fmt').value = s.fmt in MIME && s.fmt !== 'ico' ? s.fmt : 'webp';
  $('c-q').value = s.quality; outputs();
  setMix(50);
  dlg.showModal();
  showSide('l'); showSide('r');
}
