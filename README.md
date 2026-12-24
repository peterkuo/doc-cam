# Doc Camera

Live site: https://peterkuo.github.io/doc-cam/  
More tools: https://peterkuo.github.io/webApps/

A calm, minimalist document camera for phones and tablets — capture, flatten (including optional 4-edge curve correction), enhance, and save clean JPGs straight to your photos with zero ads, logins, or multi-page clutter.

## Features

- **3-step KISS flow**: Live viewfinder (with gallery / system camera fallback) → 4-corner confirmation with precision magnifier loupe & optional 4-edge curve fix → 3 document modes (`Original`, `Clear doc` with local shadow removal, `B&W`) + minimal brightness slider (auto-resets to 0 on each new capture).
- **Direct JPG saving**: Uses native share (`Save Image`) on iPhone/iPad and direct JPG download on Android/desktop. Every file uses a `doc-YYYYMMDD-HHMMSS.jpg` prefix and embeds a `DocCam` EXIF tag for easy Photos search.
- **18 languages & offline-ready**: Works offline after first load, includes a portable single-file HTML download (`Ctrl+S` / `⌘S`), and supports Add to Home Screen & Siri/Gemini voice launch instructions.

## Platforms & Limits

- **Primary**: iPhone (Safari), iPad (Safari), Android phones & tablets (Chrome).
- **Desktop**: Supports drag-and-drop or file picker to flatten, enhance, and download JPGs (or live webcam capture when available).
- **Browser limits**: Pure web apps cannot directly create system photo albums; `doc-` filename prefix and `DocCam` EXIF metadata are used for easy search. Live camera requires HTTPS or `localhost` (single-file `file://` HTML falls back to picking a photo or system camera).

## Updates & Offline Use

- **Browser tab / Web Apps directory**: Checks for updates automatically when opened online.
- **Installed Home Screen app**: Keeps the installed release until you tap **Check for updates and install** inside `?`.
- **Downloaded offline HTML**: Fixed at the downloaded version; never updates itself even online.

## Privacy

All camera capture, perspective/curve flattening, shadow removal, and JPEG/EXIF encoding run 100% locally in your browser. No photos leave your device. The hosted site counts anonymous online page views only via GoatCounter without URL parameters or user data.

## Development

```sh
node tools/icons.mjs
node tools/prepare-preview.mjs
node --test tools/verify.mjs
node tools/preview.mjs
```

## License & Third-Party Credits

- **Doc Camera**: MIT License — © 2026 TaiOne.  
  I write under the pen name TaiOne, which sounds like Taiwan.
- **DocAligner (`lcnet100` ONNX model)** by DocsaidLab — Apache-2.0 License.
- **ONNX Runtime Web** by Microsoft Corporation — MIT License.
