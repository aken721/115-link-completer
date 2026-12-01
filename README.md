# 115 Link Completer

[English](README.md) | [简体中文](README.zh-CN.md)

A Chromium extension that completes incomplete **magnet** and **ed2k (eMule)** links when you paste. Designed primarily for the **115 Browser** and its Cloud Download window, with a generic build for Chrome, Edge and other Chromium browsers.

> **Default branch language: English.** Switch to Chinese with the link above.

## Features

| Case | Example input | Result |
| --- | --- | --- |
| Bare hash → full link | 40 hex characters | `magnet:?xt=urn:btih:<hash>` |
| Broken ed2k repair | `ed2k://\|file\|a.mp4\|123\|HASH\|` | appends `\|/` |
| Broken magnet repair | `magnet:xt=urn:btih:<hash>` | `magnet:?xt=urn:btih:<hash>` |
| Extract from mixed text | `check this magnet:?xt=... out` | keeps only the link(s) |
| 115 normalization | above results | 115 Cloud Download friendly form |

**Strict signature rules (no relaxed lengths):**

- Magnet info hash: **40 hex**, **32 hex**, or **32 base32** characters
- ed2k: `ed2k://|file|name|size|32-hex-hash|/`
- Anything else is treated as plain text and never modified.

**Core principle:** complete links are passed through untouched. Broken links that cannot be reliably repaired (missing filename/size/hash) are also left as-is — the extension never guesses fields.

Additional capabilities:

- Paste interception in all frames, including Shadow DOM and `about:blank` frames
- Copy-time conversion: rewrites the system clipboard when copying a hash from a web page
- Global shortcut `Ctrl+Shift+8`: converts the system clipboard even when the browser is not focused
- Popup with per-rule switches, clipboard fallback button, and a diagnostic panel
- Configurable 115-specific prefix

## Installation

### 115 Browser (recommended build)

1. In the 115 Browser extension manager (`chrome://extensions/`), enable **Developer mode**.
2. Click **Load unpacked** and select the project root (the folder containing `manifest.json`).
3. Reload the page, then paste a link into the Cloud Download window.

**Required one-time flag.** The 115 Browser "Transfer Manager / Cloud Download" window is the WebUI page `chrome://transfer-frame/` (also `chrome://mini_download_frame/`). Chromium blocks extensions on `chrome://` URLs by default, so you must enable:

1. Open `chrome://flags/#extensions-on-chrome-urls`
2. Set **Extensions on chrome:// URLs** to **Enabled**
3. Click **Relaunch**, then reload this extension in the extension manager

The extension popup shows these instructions on first use, offers a button that opens the flags page, and automatically switches to a "connected" state once it detects a paste from the Cloud Download window.

> Enable the flag **before** reloading the extension. Otherwise the `chrome://` match patterns in `manifest.json` are rejected and the extension fails to load.

### Chrome / Edge / other Chromium browsers

Use the generic build, which removes the two `chrome://` match patterns:

```bash
python scripts/pack_release.py --generic
```

Then load the generated `*-unpacked` folder, or drag the generated `.crx` into the extension manager. No browser flag is required. Ordinary web pages (including 115's website) are covered by `<all_urls>`.

## Why `Ctrl+Shift+8`?

Chromium forbids `Ctrl+Alt` combinations (AltGr conflict), and truly global extension shortcuts are limited to `Ctrl+Shift+0..9`. If it conflicts with local software, remap it at `chrome://extensions/shortcuts`.

## Troubleshooting

Open the popup and check **Recent paste diagnostic**:

- **No record** → the content script was not injected into that page/frame. Refresh the page and confirm the extension is enabled.
- **Recorded, `changed: false`** → the text did not match the strict signatures above; complete links are intentionally untouched.
- **Recorded, `changed: true`, but the input did not change** → please report the diagnostic entry so the input writer can be adapted.

## Project structure

```
115-link-completer/
├── manifest.json                    # MV3 manifest
├── src/
│   ├── core/
│   │   ├── detector.js              # signature detection
│   │   ├── extractor.js             # link extraction from mixed text
│   │   ├── completer.js             # completion rules
│   │   ├── adapter-115.js           # 115 normalization + optional prefix
│   │   └── index.js                 # processText() entry point
│   ├── content/content.js           # paste/copy interception and insertion
│   ├── background/service-worker.js # proactive injection + global shortcut
│   ├── offscreen/                   # background clipboard access
│   └── popup/                       # settings, test box, diagnostics
├── scripts/
│   ├── generate-icons.js            # zero-dependency PNG generator
│   ├── pack_release.py              # builds CRX3 + ZIP + unpacked folder
│   └── enable_chrome_urls_flag.py   # optional flag helper for 115 Browser
├── icons/
└── tests/core.test.js               # zero-dependency unit tests
```

## Development

```bash
npm test           # run core unit tests
npm run icons      # regenerate icons
npm run pack       # build the 115-specific release package
python scripts/pack_release.py --generic   # build the generic release package
```

Reload the extension in the extension manager after changing files.

## 115-specific prefix

115 Cloud Download natively accepts standard `magnet:?xt=urn:btih:...` and `ed2k://...|/` links, so the adapter only normalizes by default. If your setup needs a fixed prefix, enter it in the popup's "115 prefix" field; it is added automatically and never duplicated. Stored in `chrome.storage.local`.

## License

[MIT](LICENSE)
