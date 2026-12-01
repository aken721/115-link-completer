# 115 Link Completer

[English](README.md) | [简体中文](README.zh-CN.md)

A single Chromium extension that auto-completes incomplete **magnet** and **ed2k (eMule)** links on paste. One package works in **115 Browser** (including its Cloud Download window) and in **Chrome, Edge** and other Chromium browsers.

> **Default language: English.** Switch to Chinese with the link above.

## Features

| Case | Example input | Result |
| --- | --- | --- |
| Bare hash → full link | 40 hex characters | `magnet:?xt=urn:btih:<hash>` |
| Broken ed2k repair | `ed2k://\|file\|a.mp4\|123\|HASH\|` | appends `\|/` |
| Broken magnet repair | `magnet:xt=urn:btih:<hash>` | `magnet:?xt=urn:btih:<hash>` |
| Extract from mixed text | `check this magnet:?xt=... out` | keeps only the link(s) |
| 115 normalization | above results | Cloud Download friendly form |

**Strict signature rules (no relaxed lengths):**

- Magnet info hash: **40 hex**, **32 hex**, or **32 base32** characters
- ed2k: `ed2k://|file|name|size|32-hex-hash|/`
- Anything else is treated as plain text and never modified.

**Core principle:** complete links are passed through untouched. Broken links that cannot be reliably repaired (missing filename/size/hash) are also left as-is — the extension never guesses fields.

Additional capabilities:

- Paste interception across frames, Shadow DOM and `about:blank` frames
- Copy-time conversion: rewrites the system clipboard when copying a hash from a web page
- Global shortcut `Ctrl+Shift+8`: converts the system clipboard even when the browser is not focused
- Popup with per-rule switches, clipboard fallback button and diagnostic panel
- Configurable 115-specific prefix

## Installation (one package for all browsers)

1. Open the extension manager (`chrome://extensions/` in Chrome/115 Browser, `edge://extensions/` in Edge) and enable **Developer mode**.
2. Drag the `.crx` into the page, or click **Load unpacked** and select the `*-unpacked` folder.
3. Refresh the page and paste an incomplete link.

No build variants and no packaging flags are needed anymore.

### 115 Browser Cloud Download window (optional flag)

The 115 Browser "Transfer Manager / Cloud Download" window is a WebUI page at `chrome://transfer-frame/` (also `chrome://mini_download_frame/`). Chromium blocks extensions on `chrome://` URLs by default. The merged build injects into that window at runtime; to allow it, enable:

1. Open `chrome://flags/#extensions-on-chrome-urls`
2. Set **Extensions on chrome:// URLs** to **Enabled**
3. Click **Relaunch**, then reload the extension in the extension manager

You can also run the included `enable-chrome-urls-flag.bat` helper, which asks you to close the browser and writes the flag automatically.

> Chrome/Edge users do **not** need this flag. The extension popup shows the instructions only as a conditional reminder, and detects when the Cloud Download window is actually connected.

## Why `Ctrl+Shift+8`?

Chromium forbids `Ctrl+Alt` combinations (AltGr conflict), and truly global extension shortcuts are limited to `Ctrl+Shift+0..9`. If it conflicts with local software, remap it at `chrome://extensions/shortcuts`.

## Troubleshooting

Open the popup and check **Recent paste diagnostic**:

- **No record** → the content script was not injected into that page/frame. Refresh the page and confirm the extension is enabled. In 115 Browser, also confirm the flag above is enabled.
- **Recorded, `changed: false`** → the text did not match the strict signatures above; complete links are intentionally untouched.
- **Recorded, `changed: true`, but the input did not change** → please report the diagnostic entry so the input writer can be adapted.

## Project structure

```
115-link-completer/
├── manifest.json                    # MV3 manifest (<all_urls> only)
├── src/
│   ├── core/
│   │   ├── detector.js              # signature detection
│   │   ├── extractor.js             # link extraction from mixed text
│   │   ├── completer.js             # completion rules
│   │   ├── adapter-115.js           # 115 normalization + optional prefix
│   │   └── index.js                 # processText() entry point
│   ├── content/content.js           # paste/copy interception and insertion
│   ├── background/service-worker.js # proactive + runtime WebUI injection, global shortcut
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
npm test      # run core unit tests
npm run icons # regenerate icons
npm run pack  # build the single merged release package
```

Reload the extension in the extension manager after changing files.

## 115-specific prefix

115 Cloud Download natively accepts standard `magnet:?xt=urn:btih:...` and `ed2k://...|/` links, so the adapter only normalizes by default. If your setup needs a fixed prefix, enter it in the popup's "115 prefix" field; it is added automatically and never duplicated. Stored in `chrome.storage.local`.

## License

[MIT](LICENSE)
