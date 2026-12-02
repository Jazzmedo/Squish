// WebAssembly codecs, run off the main thread. Each one loads the first time it's needed.
// In: {id, op, buf, w, h, ...}   Out: {id, buf, w?, h?} or {id, err}. Pixel buffers are RGBA, transferred both ways.
const V = './vendor/';
const load = path => import(V + path).then(m => m.default);
const img = (buf, w, h) => new ImageData(new Uint8ClampedArray(buf), w, h);

const ENCODE = {
  'image/avif': 'jsquash/avif/encode.js',
  'image/jxl': 'jsquash/jxl/encode.js',
  'image/jpeg': 'jsquash/jpeg/encode.js',
  'image/webp': 'jsquash/webp/encode.js',
  'image/png': 'jsquash/oxipng/optimise.js',
  'image/qoi': 'jsquash/qoi/encode.js',
};
const DECODE = { jxl: 'jsquash/jxl/decode.js', qoi: 'jsquash/qoi/decode.js' };

const OPS = {
  async encode(m) {
    return { buf: await (await load(ENCODE[m.mime]))(img(m.buf, m.w, m.h), m.opts) };
  },
  async decode(m) {
    const d = await (await load(DECODE[m.fmt]))(m.buf);
    return { buf: d.data.buffer, w: d.width, h: d.height };
  },
  async resize(m) { // lanczos3, mitchell, catrom, triangle, magicKernelSharp2021, hqx
    const d = await (await load('jsquash/resize/index.js'))(img(m.buf, m.w, m.h),
      { width: m.W, height: m.H, method: m.method, fitMethod: 'stretch', linearRGB: m.linearRGB, premultiply: m.premultiply });
    return { buf: d.data.buffer, w: d.width, h: d.height };
  },
  async quantize(m) { // reduce palette (image-q: Wu quantizer, optional Floyd-Steinberg dithering)
    const iq = await import(V + 'image-q.mjs');
    const pc = iq.utils.PointContainer.fromUint8Array(new Uint8Array(m.buf), m.w, m.h);
    const pal = iq.buildPaletteSync([pc], { colors: m.colors, paletteQuantization: 'wuquant', colorDistanceFormula: 'euclidean-bt709' });
    const out = iq.applyPaletteSync(pc, pal, { imageQuantization: m.dither ? 'floyd-steinberg' : 'nearest', colorDistanceFormula: 'euclidean-bt709' });
    return { buf: out.toUint8Array().buffer, w: m.w, h: m.h };
  },
};

self.onmessage = async ({ data: m }) => {
  try {
    const r = await OPS[m.op](m);
    self.postMessage({ id: m.id, ...r }, [r.buf]);
  } catch (e) {
    self.postMessage({ id: m.id, err: String(e?.message ?? e) });
  }
};
