// node test.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, zip, fitSize, clean, loadSettings, saveSettings, outName, DEFAULTS, ico, icoSizes, isLossless, encodeOptions , loadProfiles, saveProfiles, sameSettings, profileName, STARTER_PROFILES, parseProfiles, exportProfiles, mergeProfiles } from './squish.js';

// crc32 known vectors
assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
assert.equal(crc32(new Uint8Array()), 0);

// fitSize
const S = o => ({ ...DEFAULTS, ...o });
assert.deepEqual(fitSize(4000, 3000, S({ resize: 'none' })), [4000, 3000]);
assert.deepEqual(fitSize(4000, 3000, S({ resize: 'long', long: 2000 })), [2000, 1500]);
assert.deepEqual(fitSize(3000, 4000, S({ resize: 'long', long: 2000 })), [1500, 2000]);
assert.deepEqual(fitSize(1000, 500, S({ resize: 'long', long: 2000 })), [1000, 500]);            // never enlarge
assert.deepEqual(fitSize(1000, 500, S({ resize: 'long', long: 2000, noEnlarge: false })), [2000, 1000]);
assert.deepEqual(fitSize(4000, 3000, S({ resize: 'pct', pct: 25 })), [1000, 750]);
assert.deepEqual(fitSize(4000, 3000, S({ resize: 'fit', w: 1920, h: 1080 })), [1440, 1080]);
assert.deepEqual(fitSize(3, 3, S({ resize: 'pct', pct: 1 })), [1, 1]);
assert.deepEqual(fitSize(4000, 3000, S({ resize: 'exact', w: 500, h: 500 })), [500, 500]);   // stretch

// settings: garbage in, defaults out; good values survive
assert.deepEqual(clean(null), { ...DEFAULTS });
assert.deepEqual(clean({ fmt: 'gif', quality: 'x', bg: 'red', suffix: 'a/b', evil: 1 }), { ...DEFAULTS, suffix: 'ab' });
assert.equal(clean({ quality: 500 }).quality, 100);
const mem = { v: null, getItem() { return this.v; }, setItem(k, v) { this.v = v; } };
mem.v = '{not json';
assert.deepEqual(loadSettings(mem), { ...DEFAULTS });
saveSettings(mem, { ...DEFAULTS, fmt: 'avif', quality: 55 });
assert.equal(loadSettings(mem).fmt, 'avif');
assert.equal(loadSettings(mem).quality, 55);
saveSettings({ setItem() { throw new Error('quota'); } }, DEFAULTS); // must not throw
assert.deepEqual(loadSettings({ getItem() { throw new Error('blocked'); } }), { ...DEFAULTS });

// names
assert.equal(outName('My Photo.HEIC', 'image/webp', '-squished'), 'My Photo-squished.webp');
assert.equal(outName('a.b.png', 'image/jpeg', ''), 'a.b.jpg');

// zip round-trip through the system unzip, including a duplicate and a UTF-8 name
const a = new TextEncoder().encode('hello'), b = new Uint8Array(1000).map((_, i) => i * 7);
const dir = mkdtempSync(join(tmpdir(), 'squish-'));
writeFileSync(join(dir, 't.zip'), zip([{ name: 'a.txt', data: a }, { name: 'a.txt', data: b }, { name: 'café.bin', data: b }]));
const list = execFileSync('unzip', ['-Z1', join(dir, 't.zip')], { encoding: 'utf8' }).trim().split('\n');
assert.deepEqual(list, ['a.txt', 'a (2).txt', 'café.bin']);
execFileSync('unzip', ['-tq', join(dir, 't.zip')]); // throws on any CRC/structure error
execFileSync('unzip', ['-oq', join(dir, 't.zip'), '-d', dir]);
assert.deepEqual(readFileSync(join(dir, 'a (2).txt')), Buffer.from(b));

// ico: header, directory and payload offsets; `file` must recognise it
assert.deepEqual(icoSizes(4000), [16, 32, 48, 256]);
assert.deepEqual(icoSizes(40), [16, 32]);
assert.deepEqual(icoSizes(8), [16]);
const p16 = new Uint8Array(70).fill(1), p256 = new Uint8Array(300).fill(2);
const icon = ico([{ size: 16, data: p16 }, { size: 256, data: p256 }]);
const iv = new DataView(icon.buffer);
assert.deepEqual([iv.getUint16(0, true), iv.getUint16(2, true), iv.getUint16(4, true)], [0, 1, 2]);
assert.equal(icon[6], 16); assert.equal(icon[22], 0);                      // 256 stored as 0
assert.equal(iv.getUint32(6 + 12, true), 38); assert.equal(iv.getUint32(22 + 12, true), 108);
assert.equal(icon.length, 38 + 70 + 300);
assert.equal(clean({ fmt: 'ico' }).fmt, 'ico'); assert.equal(clean({ fmt: 'jxl' }).fmt, 'jxl');
writeFileSync(join(dir, 'x.ico'), icon);
assert.match(execFileSync('file', ['-b', join(dir, 'x.ico')], { encoding: 'utf8' }), /icon/i);

// nested settings: advanced codec options are cleaned too
const c = clean({ rotate: '90', adv: { webp: { effort: '9', lossless: 'yes' }, jpeg: { subsample: '444' } } });
assert.equal(c.rotate, 90);
assert.equal(c.adv.webp.effort, 6);              // clamped
assert.equal(c.adv.webp.lossless, false);        // only real booleans
assert.equal(c.adv.jpeg.subsample, '444');
assert.equal(clean({ rotate: 45 }).rotate, 0);
assert.equal(clean({ method: 'nearest' }).method, 'lanczos3');

// which formats ignore quality
const L = o => clean({ adv: o });
assert.equal(isLossless('image/png', DEFAULTS), true);
assert.equal(isLossless('image/qoi', DEFAULTS), true);
assert.equal(isLossless('image/jpeg', DEFAULTS), false);
assert.equal(isLossless('image/webp', L({ webp: { lossless: true } })), true);
assert.equal(isLossless('image/avif', L({ avif: { lossless: true } })), true);

// settings -> encoder options
const j = encodeOptions('image/jpeg', clean({ quality: 70, adv: { jpeg: { subsample: '444', grayscale: true, trellis: true } } }));
assert.deepEqual([j.quality, j.auto_subsample, j.chroma_subsample, j.color_space, j.trellis_multipass], [70, false, 1, 1, true]);
const w = encodeOptions('image/webp', clean({ quality: 60, adv: { webp: { lossless: true, nearLossless: 60, effort: 6 } } }));
assert.deepEqual([w.quality, w.lossless, w.near_lossless, w.method, w.exact], [100, 1, 60, 6, 1]);
assert.equal(encodeOptions('image/webp', DEFAULTS).near_lossless, 100);   // near-lossless only applies to lossless
const v = encodeOptions('image/avif', clean({ adv: { avif: { effort: 7, subsample: '444' } } }));
assert.deepEqual([v.speed, v.subsample], [3, 3]);
assert.equal(encodeOptions('image/avif', DEFAULTS, 33).quality, 33);     // target-size search passes its own quality
assert.deepEqual(encodeOptions('image/png', clean({ adv: { png: { effort: 5 } } })), { level: 5, interlace: false });

// profiles
const kv = (init = {}) => ({ d: { ...init }, getItem(k) { return k in this.d ? this.d[k] : null; }, setItem(k, v) { this.d[k] = v; } });
const ps = kv();
assert.deepEqual(loadProfiles(ps).map(p => p.name), ['Web', 'Email', 'Archive', 'Favicon']);          // first run: starters
saveProfiles(ps, [{ name: 'Tiny', s: clean({ fmt: 'avif', quality: 30 }) }]);
assert.deepEqual(loadProfiles(ps).map(p => [p.name, p.s.fmt, p.s.quality]), [['Tiny', 'avif', 30]]);   // round-trip
saveProfiles(ps, []); assert.deepEqual(loadProfiles(ps), []);                                          // deleting all stays empty
assert.deepEqual(loadProfiles(kv({ 'squish:profiles': '{bad' })), []);
assert.deepEqual(loadProfiles(kv({ 'squish:profiles': '[{"name":"  "},{"name":"X","s":{"fmt":"nope"}}]' })).map(p => [p.name, p.s.fmt]), [['X', 'webp']]);
assert.ok(sameSettings({ quality: 50, fmt: 'png' }, { fmt: 'png', quality: 50 }));
assert.ok(!sameSettings({ quality: 50 }, { quality: 51 }));
assert.equal(profileName(STARTER_PROFILES, clean({ fmt: 'ico' })), 'Favicon');
assert.equal(profileName(STARTER_PROFILES, DEFAULTS), '');

// export / import
const ex = exportProfiles(STARTER_PROFILES);
assert.deepEqual(parseProfiles(ex), STARTER_PROFILES);                                                 // round-trip
assert.equal(parseProfiles('nope'), null); assert.equal(parseProfiles('{"a":1}'), null);              // not a profile file
assert.deepEqual(parseProfiles('[{"name":"A","s":{"quality":999}}]')[0].s.quality, 100);              // values clamped
const merged = mergeProfiles(STARTER_PROFILES, [{ name: 'web', s: clean({ quality: 10 }) }, { name: 'New', s: DEFAULTS }]);
assert.deepEqual(merged.map(p => p.name), ['web', 'Email', 'Archive', 'Favicon', 'New']);
assert.equal(merged[0].s.quality, 10);

console.log('ok');
