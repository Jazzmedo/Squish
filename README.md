<p align="center"><img src="brand/banner.png" alt="Squish: compress, resize and convert images in your browser" width="820"></p>

<p align="center">
  <a href="https://jazzmedo.github.io/Squish/"><img alt="Live demo" src="https://img.shields.io/badge/live-demo-f8ac3d?style=flat-square"></a>
  <img alt="Runs in the browser" src="https://img.shields.io/badge/runs_in-your_browser-2b2119?style=flat-square">
  <img alt="WebAssembly" src="https://img.shields.io/badge/WebAssembly-codecs-654ff0?style=flat-square&logo=webassembly&logoColor=white">
  <img alt="PWA" src="https://img.shields.io/badge/PWA-offline-5a0fc8?style=flat-square&logo=pwa&logoColor=white">
  <img alt="Docker" src="https://img.shields.io/badge/Docker-self--hosted-2496ed?style=flat-square&logo=docker&logoColor=white">
  <img alt="No build step" src="https://img.shields.io/badge/build_step-none-3fb27f?style=flat-square">
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-efeae2?style=flat-square"></a>
</p>

Squish is a small, self-hosted image compressor and converter. Everything happens in your browser with WebAssembly codecs, so your images never leave your device.

## Features
- **Formats:** JPG (mozjpeg), WebP, AVIF, JPEG XL, PNG (oxipng), QOI and ICO out. HEIC, GIF and BMP in as well.
- **Bulk:** drop files or whole folders, download one ZIP.
- **Edit:** resize (Lanczos3, Mitchell, hqx…), rotate, reduce colours, hit a max file size.
- **Per-image settings and profiles:** tick images to give them their own settings, save profiles, export and import them.
- **Compare:** side-by-side A/B view with zoom and pan.
- **The rest:** light and dark themes, installable, works offline.

## Run it
```sh
docker compose up -d --build   # http://localhost:8777
```
Without Docker, run `npm ci && sh vendor.sh` and serve the folder with any static server. Encoders run multi-threaded when the page is cross-origin isolated (the bundled nginx config does this), and single-threaded otherwise, as on GitHub Pages.

## Develop
`node test.mjs` runs the tests and `node scripts/check-contrast.mjs` checks colour contrast in both themes.

Built on [jSquash](https://github.com/jamsinclair/jSquash), [image-q](https://github.com/ibezkrovnyi/image-quantization) and [libheif-js](https://github.com/catdad-experiments/libheif-js).

[MIT](LICENSE) © Jazzmedo
