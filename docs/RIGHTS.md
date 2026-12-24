# Rights & Third-Party Notices (`doc-cam`)

Checked: 2026-12-24

## Original Work
- Application UI, CSS, `imaging.js`, `ai-detector.js`, `app.js`, 18-language `locales.js`, and custom icon generator (`tools/icons.mjs`): original work by TaiOne, licensed under **MIT License** (`LICENSE`).
- Pen name `TaiOne`: previously checked per workspace records (`webapp-kit/legal.md`), used as plain-text attribution only (`v001 by TaiOne`).

## Third-Party Components (Hosted Static Assets)

| Component | Files | Upstream / Author | License | Redistribution & Offline Notes |
| --- | --- | --- | --- | --- |
| **DocAligner (`lcnet100`)** | `models/docaligner-lcnet100.onnx` | DocsaidLab (`github.com/DocsaidLab/DocAligner`, ONNX weights mirrored on HuggingFace `kittypdf/DocAligner-ONNX`) | **Apache-2.0** | Free for commercial/non-commercial static redistribution; notice preserved here and in `README.md`. Excluded from single-file `offline.html` to keep portable HTML compact. |
| **ONNX Runtime Web 1.20.1** | `vendor/ort.wasm.min.js`, `vendor/ort-wasm-simd-threaded.mjs`, `vendor/ort-wasm-simd-threaded.wasm` | Microsoft Corporation (`github.com/microsoft/onnxruntime`) | **MIT License** | Free for static redistribution; copyright notice preserved. Runs 100% client-side in WebAssembly; excluded from single-file `offline.html`. |

## Privacy & Analytics
- All document images, AI corner detection, warping, shadow removal, and JPEG/EXIF encoding run 100% locally in the browser; no images leave the user's device.
- Hosted GitHub Pages site counts anonymous online page views only via `https://taione.goatcounter.com/count` (no cookies, no URL parameters, excluded offline and on localhost).
