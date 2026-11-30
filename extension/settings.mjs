import { baselineForDisplay, displayForWindow, zoomKey } from "./displays.mjs";

const label = document.querySelector("#display");
const form = document.querySelector("#form");
const input = document.querySelector("#zoom");
const status = document.querySelector("#status");
const button = form.querySelector("button");

let display;
try {
  const [window, displays] = await Promise.all([
    chrome.windows.getCurrent(), chrome.system.display.getInfo(),
  ]);
  display = displayForWindow(window, displays);
  if (display) {
    const settings = await chrome.storage.local.get(zoomKey(display.id));
    label.textContent = display.name || `Display ${display.id}`;
    input.value = Math.round(baselineForDisplay(display, settings) * 100);
    form.hidden = false;
  } else {
    label.textContent = "Move this window onto a display and reopen Monitor Zoom.";
  }
} catch {
  label.textContent = "Chrome couldn’t detect this window’s display.";
}

form.addEventListener("submit", async event => {
  event.preventDefault();
  if (!display || !form.reportValidity()) return;
  button.disabled = true;
  try {
    await chrome.storage.local.set({ [zoomKey(display.id)]: input.valueAsNumber });
    status.textContent = "Saved for this display.";
  } catch {
    status.textContent = "Couldn’t save. Try again.";
  } finally {
    status.hidden = false;
    button.disabled = false;
  }
});
