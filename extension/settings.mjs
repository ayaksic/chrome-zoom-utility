import { baselineForDisplay, displayForWindow, zoomKey } from "./displays.mjs";

const label = document.querySelector("#display");
const form = document.querySelector("#form");
const input = document.querySelector("#zoom");
const status = document.querySelector("#status");
const button = form.querySelector("button");
const enable = document.querySelector("#enable");
const setup = location.search === "?setup";
let display;

async function current() {
  const [window, context] = await Promise.all([
    chrome.windows.getCurrent(), chrome.runtime.sendMessage("displayContext"),
  ]);
  return { ...context, display: displayForWindow(window, context.displays) };
}

async function render() {
  form.hidden = enable.hidden = true;
  const result = await current();
  display = result.display;
  enable.hidden = Boolean(result.settings?.useMonitorNames && !result.error);
  if (result.error) {
    label.textContent = "Monitor recognition paused. Restore Window Management access to resume.";
  } else if (display) {
    label.textContent = display.name || `Display ${display.id}`;
    input.value = Math.round(baselineForDisplay(display, result.settings) * 100);
    form.hidden = false;
  } else {
    label.textContent = "Couldn’t identify a unique monitor for this window.";
  }
}

function report(message) {
  status.hidden = false;
  status.textContent = message;
}

enable.addEventListener("click", async () => {
  if (!setup) {
    await chrome.tabs.create({ url: chrome.runtime.getURL("settings.html?setup") });
    return;
  }
  enable.disabled = true;
  try {
    await window.getScreenDetails();
    await chrome.storage.local.set({ useMonitorNames: true });
    await chrome.runtime.sendMessage("refreshDisplays").catch(() => {});
    await render();
    if (display) report("Recognition enabled. You can close this tab.");
  } catch {
    report("Allow Window Management in Chrome’s site settings, then try again.");
  } finally {
    enable.disabled = false;
  }
});

form.addEventListener("submit", async event => {
  event.preventDefault();
  if (!display || !form.reportValidity()) return;
  button.disabled = true;
  try {
    if ((await current()).display?.id !== display.id) {
      await render();
      report("The display changed. Check the zoom and save again.");
      return;
    }
    await chrome.storage.local.set({ [zoomKey(display.id)]: input.valueAsNumber });
    report("Saved for this display.");
  } catch {
    report("Couldn’t save. Try again.");
  } finally {
    button.disabled = false;
  }
});

if (setup) {
  label.textContent = "Allow Window Management so zoom follows each monitor by name. Review your zoom on each screen afterward.";
  enable.textContent = "Allow monitor recognition";
  enable.hidden = false;
} else {
  render().catch(() => report("Couldn’t read this display. Reopen Monitor Zoom."));
}
