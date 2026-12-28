import { baselineForDisplay, displayForWindow } from "./displays.mjs";

const windowTypes = ["normal", "popup"];
const tabKey = id => `tabZoom:${id}`;
const near = (a, b) => Math.abs(a - b) < 0.0001;
const isolated = settings => settings.mode === "automatic" && settings.scope === "per-tab";

let pending = Promise.resolve();
function queue(work) {
  pending = pending.then(work).catch(error => console.warn("Monitor Zoom:", error.message));
}

// All callers run on the worker queue, including popup requests. Only one
// offscreen document can exist, and it can outlive a suspended worker.
async function context() {
  const settings = await chrome.storage.local.get(null);
  if (!settings.useMonitorNames) {
    return { displays: await chrome.system.display.getInfo(), settings };
  }
  // The document can disappear between hasDocument and sendMessage.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      if (!(await chrome.offscreen.hasDocument())) {
        await chrome.offscreen.createDocument({
          url: "screens.html", reasons: ["MATCH_MEDIA"],
          justification: "Watch display scaling changes and read monitor names for page zoom.",
        });
      }
      const result = await chrome.runtime.sendMessage("readScreens");
      if (Array.isArray(result?.displays)) return { ...result, settings };
    } catch (error) {
      if (attempt === 1) console.warn("Monitor Zoom:", error.message);
    }
  }
  // Never silently resume applying obsolete numeric preferences.
  return { displays: [], settings, error: "unavailable" };
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message === "refreshDisplays") queue(syncAll);
  if (message !== "displayContext") return;
  queue(async () => {
    try {
      reply(await context());
    } catch {
      reply({ error: "unavailable", displays: [] });
    }
  });
  return true;
});

async function syncTab(tab, display, settings) {
  if (!Number.isInteger(tab.id) || tab.id < 0 || tab.discarded) return;
  const key = tabKey(tab.id);
  const baseline = baselineForDisplay(display, settings);
  const before = (await chrome.storage.session.get(key))[key];
  let zoom = baseline;

  // Keep the last isolated zoom through a document change. Session storage
  // survives worker suspension and starts fresh when Chrome restarts.
  try {
    let scope = await chrome.tabs.getZoomSettings(tab.id);
    let current = await chrome.tabs.getZoom(tab.id);
    if (before?.displayId === display.id) {
      const previousZoom = isolated(scope) ? current : before.zoom;
      if (!near(previousZoom, before.baseline)) zoom = previousZoom;
    }

    if (!isolated(scope)) {
      await chrome.tabs.setZoomSettings(tab.id, { mode: "automatic", scope: "per-tab" });
      current = await chrome.tabs.getZoom(tab.id);
    }
    if (!near(current, zoom)) {
      // Chrome resets scope at navigation commit, so check again before writing.
      scope = await chrome.tabs.getZoomSettings(tab.id);
      if (!isolated(scope)) return;
      await chrome.tabs.setZoom(tab.id, zoom);
    }
  } catch {
    // Tabs can close or navigate mid-call, and Chrome restricts some pages.
    // Keep the last override for this display for the next zoomable page.
    if (before && before.displayId !== display.id) await chrome.storage.session.remove(key);
    return;
  }

  if (before?.displayId !== display.id || !near(before.baseline, baseline) || !near(before.zoom, zoom)) {
    await chrome.storage.session.set({ [key]: { displayId: display.id, baseline, zoom } });
  }
}

async function syncWindow(window, { displays, settings }) {
  if (!windowTypes.includes(window.type)) return;
  const display = displayForWindow(window, displays);
  if (!display) return;
  await Promise.all((window.tabs ?? []).map(tab => syncTab(tab, display, settings)));
}

async function syncAll() {
  const [snapshot, windows] = await Promise.all([
    context(), chrome.windows.getAll({ populate: true, windowTypes }),
  ]);
  await Promise.all(windows.map(window => syncWindow(window, snapshot)));
}

async function refreshWindow(id) {
  const window = await chrome.windows.get(id, { populate: true }).catch(() => undefined);
  if (window) await syncWindow(window, await context());
}

async function refreshTab(id) {
  const tab = await chrome.tabs.get(id).catch(() => undefined);
  if (!tab || tab.windowId < 0) return;
  const window = await chrome.windows.get(tab.windowId).catch(() => undefined);
  if (window) await syncWindow({ ...window, tabs: [tab] }, await context());
}

// Register synchronously so Chrome can wake the worker for these events.
chrome.runtime.onInstalled.addListener(() => queue(syncAll));
chrome.runtime.onStartup.addListener(() => queue(syncAll));
chrome.system.display.onDisplayChanged.addListener(() => queue(syncAll));
chrome.storage.onChanged.addListener((_changes, area) => {
  if (area === "local") queue(syncAll);
});
chrome.windows.onCreated.addListener(window => queue(() => refreshWindow(window.id)));
chrome.windows.onBoundsChanged.addListener(window => queue(() => refreshWindow(window.id)));
chrome.windows.onFocusChanged.addListener(id => {
  if (id >= 0) queue(() => refreshWindow(id));
});
chrome.tabs.onCreated.addListener(tab => queue(() => refreshTab(tab.id)));
chrome.tabs.onUpdated.addListener((id, change) => {
  if (change.status === "complete") queue(() => refreshTab(id));
});
chrome.tabs.onActivated.addListener(({ tabId }) => queue(() => refreshTab(tabId)));
chrome.tabs.onAttached.addListener(id => queue(() => refreshTab(id)));
chrome.tabs.onRemoved.addListener(id => queue(() => chrome.storage.session.remove(tabKey(id))));
chrome.tabs.onReplaced.addListener((added, removed) => queue(async () => {
  const before = (await chrome.storage.session.get(tabKey(removed)))[tabKey(removed)];
  if (before) await chrome.storage.session.set({ [tabKey(added)]: before });
  await chrome.storage.session.remove(tabKey(removed));
  await refreshTab(added);
}));
chrome.tabs.onZoomChange.addListener(({ tabId }) => queue(() => refreshTab(tabId)));
