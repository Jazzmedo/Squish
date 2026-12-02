Use ponytail:ponytail (full) for all coding in this repo.

Squish: a self-hosted, browser-only image compressor/converter (bulk resize/rotate/reduce palette; JPG/WebP/AVIF/JPEG XL/PNG/QOI/ICO out; A/B compare with pan/zoom; settings remembered in localStorage; per-image settings by ticking rows; named profiles in `squish:profiles`). Static files, no build step. Installable PWA (offline + share target) on HTTPS/localhost.
- `index.html` markup + CSS tokens (warm OKLCH; dark default, light via `#theme`, saved as `squish:theme`, applied early by `theme.js`). `app.js` UI, `squish.js` pure logic (settings schema, encoder options) tested by `node test.mjs`.
- `codec.worker.js` ops: encode / decode (jxl, qoi) / resize (@jsquash/resize) / quantize (image-q). `vendor/` is generated: `npm ci && sh vendor.sh`. Never edit vendor/ by hand.
- `sw.js` caches the shell (network first) and vendor (cache first); bump VERSION when vendor changes. `manifest.webmanifest` + `brand/icon-*.png`.
- Contrast gate: `node scripts/check-contrast.mjs` (both themes, WCAG AA) after any token change.
- Docker: `docker compose up -d --build` → http://localhost:8777. CasaOS app `squish` uses `casaos-compose.yml` (image squish:latest): rebuild then `casaos-cli app-management apply squish -f casaos-compose.yml` (`restart` keeps the old image; plain `docker compose up` unregisters it). COOP/COEP give encoders threads; threads and the PWA need a secure context (localhost or HTTPS).
- `index.php` is the Palm Grove admin this was styled after; reference only.
- UI must pass unslop-anything (`node ~/.claude/skills/unslop-anything/scripts/detect.js index.html app.js --platform web`).
