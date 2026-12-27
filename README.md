# ConvenientWeb

A lightweight, portable Windows tray app that opens a fixed set of web pages with one click. No installer, no system-wide config — just a single green `.exe` you can copy anywhere.

## Features

- **Group inheritance model** — define URLs once in a shared library, then compose groups with `base` (inherit `=`), `add` (`+`) and `remove` (`-`). Groups that differ by only one page don't duplicate the whole list, and editing a base group updates all children. Cycle detection is built in.
- **One-click launch** — click a group to open all its URLs in your browser.
- **System tray** — left-click the tray icon to show the panel, right-click for the menu; `Esc` hides back to the tray.
- **Global hotkey** — default `Ctrl+Alt+W` to bring the panel up (configurable).
- **Auto-start** — optional, off by default to keep the app portable.
- **Browser detection** — automatically detects your default browser and installed browsers; you can also pick a specific one.

## Build a portable exe

Prerequisites: [Node.js](https://nodejs.org/) and [Rust](https://www.rust-lang.org/) (with the MSVC toolchain on Windows), plus [WebView2](https://developer.microsoft.com/microsoft-edge/webview2/).

```bash
npm install
npm run build
cd src-tauri
cargo build --release --features custom-protocol
```

The standalone executable is at `src-tauri/target/release/convenient-web.exe`.

> **Important:** `--features custom-protocol` is required. Tauri 2 uses this Cargo feature (not debug/release) to embed the frontend assets. Building without it makes the exe try to load the dev server at `localhost:1420` and fail with "connection refused".

## Usage

Double-click `convenient-web.exe`. On first run it creates `config.json` **next to the exe** and keeps all settings/groups there — copy the exe (and optionally `config.json`) to a USB drive or another PC and it just works.

For development with hot reload:

```bash
npm run tauri dev
```

## Feedback

QQ group: `1141432976` · By [Open-Source Era](https://github.com/Open-Source-Era)
