# Monitor Zoom

I built Monitor Zoom because I wanted Chrome to use different zoom levels on different monitors. Chrome normally remembers zoom settings by website, which means changing the zoom on one display can affect the same website on another.

Monitor Zoom lets you set a zoom level for each display and automatically adjusts individual tabs as you move windows between monitors.

## Install and set up

1. [Download Monitor Zoom v0.1.0 (ZIP)](https://github.com/ayaksic/chrome-zoom-utility/releases/download/v0.1.0/monitor-zoom-v0.1.0.zip) and extract it.
2. In Chrome, open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the extracted folder that contains `manifest.json`.
4. Move a Chrome window onto the display you want to configure. Open **Monitor Zoom** from Chrome’s Extensions menu, enter the desired percentage, and click **Save**.
5. Repeat on each display you want to configure.

Settings are saved locally by the display ID Chrome reports. The popup shows that ID when Chrome leaves the display name blank. If Chrome assigns a different ID after a connection change, save the setting for that display again.

The default is **100%**. This build starts at **125%** for the Dell E2726HS or for an unnamed display with ID 2, which was the E2726HS on the original test setup. A saved setting takes precedence on any display.

## What to expect

- Zoom follows the display as a window moves. If the window straddles displays, the one with the largest overlap wins. The primary display wins an exact tie when it is one of the candidates.
- Chrome’s normal page zoom controls override the automatic zoom for that tab. The override survives navigation and service worker suspension, and resets when the tab ends up on another display or Chrome restarts. Returning the tab to the display’s baseline resumes automatic zoom.
- Chrome resets per-tab zoom during full navigation. The extension restores it after Chrome reports the change. The old or site-default zoom can appear briefly during navigation. Pages where Chrome blocks extension-controlled zoom are skipped.
- The only permissions are `system.display` and `storage`. The extension makes no network requests and reads no page URLs or content.

## Verify

Run `node --test` from this directory with Node.js 20 or later. The tests cover display geometry, saved display IDs, and worker event handling with simulated Chrome APIs.

For a physical check, set two displays to **100%** and **125%**, then open the same website on both. Use **⌘+** in the 125% window, navigate within that tab, and check that the other window stays at 100%. Move the overridden window to the 100% display and back. It should use 100% and then 125%. Disconnect the 125% display and confirm a window relocated by macOS uses the remaining display’s zoom. After reconnecting, move the window back and check the saved 125%.

## Chrome API behavior

- `system.display.getInfo()` supplies IDs and logical bounds, and `onDisplayChanged` reports display configuration changes. Chrome on the test Mac exposed both Dells at 1920 × 1080 logical pixels, with blank names. Display 3 is the S2722QC and display 2 is the E2726HS. [Display API](https://developer.chrome.com/docs/extensions/reference/api/system/display)
- `windows.onBoundsChanged` fired for a position-only change on macOS. The worker also checks geometry on window focus and tab events. [Windows API](https://developer.chrome.com/docs/extensions/reference/api/windows)
- Automatic `per-tab` zoom is isolated. In Chrome 158 on macOS, a same-origin full navigation reset the scope to `per-origin` and emitted `onZoomChange`. The worker reapplies isolation and the saved zoom. [Tabs API](https://developer.chrome.com/docs/extensions/reference/api/tabs)
- Chrome can stop an idle Manifest V3 worker. Listeners are registered when the worker loads, and per-tab state is kept in `storage.session` so it survives a worker stop. [Service worker lifecycle](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle) · [Storage API](https://developer.chrome.com/docs/extensions/reference/api/storage)

## Changelog

### 0.1.0

- Initial release with display-specific page zoom, tab overrides, and a local settings popup.
