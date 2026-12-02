// WCAG contrast gate for both themes, read straight from the tokens in index.html.
// node scripts/check-contrast.mjs  -> exits 1 if any pair fails.
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const block = sel => css.slice(css.indexOf(sel + '{')).split('}')[0];
const tokens = sel => Object.fromEntries([...block(sel).matchAll(/--([\w-]+):oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)/g)].map(m => [m[1], m.slice(2).map(Number)]));

function lum([L, C, h]) { // OKLCH -> linear sRGB -> relative luminance
  h *= Math.PI / 180;
  const a = C * Math.cos(h), b = C * Math.sin(h);
  const l = (L + .3963377774 * a + .2158037573 * b) ** 3, m = (L - .1055613458 * a - .0638541728 * b) ** 3, s = (L - .0894841775 * a - 1.291485548 * b) ** 3;
  const [r, g, bl] = [4.0767416621 * l - 3.3077115913 * m + .2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - .3413193965 * s, -.0041960863 * l - .7034186147 * m + 1.707614701 * s]
    .map(x => Math.min(1, Math.max(0, x)));
  return .2126 * r + .7152 * g + .0722 * bl;
}
const ratio = (x, y) => { const [a, b] = [lum(x), lum(y)].sort((p, q) => q - p); return (a + .05) / (b + .05); };

// [foreground, background, minimum]: text 4.5, UI parts (borders of inputs, focus ring) 3
const PAIRS = [
  ...['text', 'muted', 'amber-text', 'mint', 'coral'].flatMap(f => ['bg', 'surface', 'raised'].map(b => [f, b, 4.5])),
  ['amber-ink', 'amber', 4.5], ['amber-ink', 'amber-hover', 4.5],
  ['edge', 'bg', 3], ['edge', 'surface', 3], ['ring', 'bg', 3], ['ring', 'surface', 3], ['ring', 'raised', 3],
];

const dark = tokens(':root'), light = { ...dark, ...tokens(':root[data-theme=light]') };
let fails = 0;
for (const [name, t] of [['dark', dark], ['light', light]]) {
  for (const [f, b, min] of PAIRS) {
    const r = ratio(t[f], t[b]), ok = r >= min;
    if (!ok) fails++;
    if (!ok || process.argv.includes('-v')) console.log(`${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(5)} ${f} on ${b}: ${r.toFixed(2)} (needs ${min})`);
  }
}
console.log(fails ? `${fails} contrast failure(s)` : 'contrast ok: both themes pass');
process.exit(fails ? 1 : 0);
