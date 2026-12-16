# SideDock DevTools

A dependency-free Chrome Manifest V3 extension that provides a docked, drag-resizable right-side developer tools experience inside Chrome's native Side Panel (`chrome.sidePanel`) powered by the Chrome DevTools Protocol (`chrome.debugger`).

## Features

- **Debugger Lifecycle & Tab Switching:**
  - One-click **Attach / Detach** toggle with live connection status badge (`Detached`, `Attaching...`, `Attached`, `Restricted`).
  - Graceful handling of Chrome's debugging banner cancellation or restricted `chrome://` URLs.
  - Automatic active-tab detection with a **Switch to Active Tab** banner and an **Auto** re-attach toggle.
- **Responsive Device Toolbar & Live Viewport Resizer:**
  - Real-time `width × height` and `DPR` readout that updates as you drag the Chrome Side Panel divider.
  - Device emulation presets (`Responsive`, `Mobile`, `Foldable Cover`, `Foldable Inner / Tablet`, `Desktop HD`), plus **Rotate Orientation** and **Reset Viewport** controls.
- **Elements & Live CSS Inspector:**
  - Click-to-inspect element picker (`Overlay.setInspectMode`) with live page highlighting (`Esc` to cancel).
  - Element breadcrumb, selector tag/id/classes, and rendered dimensions.
  - Computed **Box Model** diagram (margin, border, padding, content).
  - Live **element.style** inline CSS editor (`CSS.setStyleTexts`) and searchable **Computed Styles** list.
- **Interactive Console & JS REPL:**
  - Streams `console.*` logs, uncaught exceptions, and browser log entries with timestamps, level badges, and expandable object inspection (`Runtime.getProperties`).
  - Bottom `>` JavaScript REPL (`Runtime.evaluate` with `awaitPromise: true`) and `Up`/`Down` arrow command history.
- **Network Monitor:**
  - Captures requests with status, method, path, resource type, and duration (`ms`).
  - Filter pills (`All`, `Fetch/XHR`, `JS`, `CSS`, `Errors`) and an expandable details drawer for Request/Response Headers, Payload, and Response Body (`Network.getResponseBody`).
- **Keyboard Shortcuts:**
  - `Cmd/Ctrl + K`: Clear Console or Network log.
  - `Esc`: Cancel element inspect mode or close the Network details drawer.

## Installation (Load Unpacked)

1. Clone or download this repository.
2. Open `chrome://extensions` in Google Chrome.
3. Enable **Developer mode** using the toggle in the top-right corner.
4. Click **Load unpacked** and select the `sidedock-devtools` folder.
5. Click the **SideDock DevTools** icon in the Chrome toolbar to open the right-side panel.

## Usage

1. Navigate to any standard webpage (`http://` or `https://`).
2. Click **Attach** (or click **Inspect** / run any tool to attach automatically).
3. Drag Chrome's Side Panel divider to resize the page and watch the live viewport dimensions update, or choose a preset from the device dropdown.
4. Switch between **Elements**, **Console**, and **Network** tabs as needed.

## File Structure

- `manifest.json` — Manifest V3 configuration (`sidePanel`, `debugger`, `activeTab`, `tabs`, `scripting`)
- `background.js` — Service Worker managing `chrome.debugger` attach/detach, tab events, and CDP event relaying
- `panel.html` — Side Panel UI structure
- `panel.css` — Flat dark-mode Chrome DevTools styling
- `panel.js` — CDP command dispatcher, Device Toolbar, Elements Inspector, Console REPL, and Network Monitor
- `README.md` — Installation and usage documentation
