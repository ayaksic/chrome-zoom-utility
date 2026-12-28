import assert from "node:assert/strict";
import test from "node:test";
import { baselineForDisplay, displayForWindow, namedDisplays, zoomKey } from "../extension/displays.mjs";

const fourK = {
  id: "3", name: "", isPrimary: true, bounds: { left: 0, top: 0, width: 1920, height: 1080 },
};
const hd = {
  id: "8", name: "", bounds: { left: -1920, top: 0, width: 1920, height: 1080 },
};
const windowOn = (id, left) => ({ id, left, top: 100, width: 800, height: 600, type: "normal" });

test("chooses the largest overlap in logical coordinates with stable ties", () => {
  assert.equal(displayForWindow(windowOn(1, -401), [fourK, hd]), hd);
  assert.equal(displayForWindow(windowOn(1, -399), [hd, fourK]), fourK);
  assert.equal(displayForWindow(windowOn(1, -400), [hd, fourK]), fourK);
  assert.equal(displayForWindow(windowOn(1, -4000), [hd, fourK]), undefined);
  assert.equal(displayForWindow(windowOn(1, -800), [{ ...hd, activeState: "inactive" }]), undefined);
  assert.equal(displayForWindow({ ...windowOn(1, 50), state: "minimized" }, [fourK]), undefined);
  const above = { ...hd, bounds: { ...hd.bounds, left: 0, top: -1080 } };
  assert.equal(displayForWindow({ ...windowOn(1, 50), top: -800 }, [fourK, above]), above);
});

test("uses display ID settings even when displays share the same logical resolution", () => {
  const settings = { [zoomKey(hd.id)]: 125 };
  assert.equal(baselineForDisplay(hd, settings), 1.25);
  assert.equal(baselineForDisplay(fourK, settings), 1);
  assert.equal(baselineForDisplay({ ...hd, id: "2" }, {}), 1);
  assert.equal(baselineForDisplay({ ...hd, id: "2", name: "DELL S2722QC" }, {}), 1);
  assert.equal(baselineForDisplay({ ...hd, id: "9", name: "DELL E2726HS" }, settings), 1.25);
  assert.equal(baselineForDisplay(hd, { [zoomKey(hd.id)]: 501 }), 1);
});

function event() {
  const listeners = [];
  return {
    addListener: listener => listeners.push(listener),
    emit: (...args) => listeners.forEach(listener => listener(...args)),
    clear: () => listeners.splice(0),
  };
}

function storage() {
  const values = {};
  return {
    get: async key => structuredClone(key === null ? values : { [key]: values[key] }),
    set: async entries => Object.assign(values, structuredClone(entries)),
    remove: async key => delete values[key],
  };
}

function chromeFixture() {
  const windows = [windowOn(1, 100), windowOn(2, -1500)];
  const tabs = [
    { id: 10, windowId: 1, zoom: 1, scope: "per-origin" },
    { id: 20, windowId: 2, zoom: 1, scope: "per-origin" },
  ];
  const tab = id => {
    const match = tabs.find(tab => tab.id === id);
    if (!match) throw Error("Removed tab");
    return match;
  };
  const populate = window => ({ ...window, tabs: tabs.filter(tab => tab.windowId === window.id) });
  const fixture = {
    displays: [fourK, hd],
    system: { display: { onDisplayChanged: event(), getInfo: async () => fixture.displays } },
    runtime: { onMessage: event(), onInstalled: event(), onStartup: event() },
    storage: { local: storage(), session: storage(), onChanged: event() },
    windows: {
      onCreated: event(), onBoundsChanged: event(), onFocusChanged: event(),
      get: async (id, options) => {
        const window = windows.find(window => window.id === id);
        if (!window) throw Error("Removed window");
        return options?.populate ? populate(window) : { ...window };
      },
      getAll: async () => windows.map(populate),
    },
    tabs: {
      onCreated: event(), onUpdated: event(), onZoomChange: event(), onActivated: event(),
      onAttached: event(), onRemoved: event(), onReplaced: event(),
      get: async id => ({ ...tab(id) }),
      getZoomSettings: async id => ({ mode: "automatic", scope: tab(id).scope }),
      setZoomSettings: async (id, { mode, scope }) => {
        assert.equal(mode, "automatic");
        assert.equal(scope, "per-tab");
        tab(id).scope = scope;
      },
      getZoom: async id => tab(id).zoom,
      setZoom: async (id, zoom) => {
        const target = tab(id);
        if (target.scope !== "per-tab") fixture.originWrites += 1;
        const oldZoomFactor = target.zoom;
        target.zoom = zoom;
        fixture.tabs.onZoomChange.emit({
          tabId: id, oldZoomFactor, newZoomFactor: zoom,
          zoomSettings: { mode: "automatic", scope: target.scope },
        });
      },
    },
    window: id => windows.find(window => window.id === id),
    tab,
    appendTab: entry => tabs.push(entry),
    removeTab: id => tabs.splice(tabs.findIndex(tab => tab.id === id), 1),
    originWrites: 0,
    restartWorker: () => {
      for (const group of [fixture.runtime, fixture.system.display, fixture.storage, fixture.windows, fixture.tabs]) {
        for (const value of Object.values(group)) value?.clear?.();
      }
    },
  };
  return fixture;
}

function settle() {
  // The fixture's API calls finish in microtasks, including follow-up zoom events.
  return new Promise(resolve => setImmediate(resolve));
}

function navigate(chrome, id, originZoom = 1) {
  Object.assign(chrome.tab(id), { zoom: originZoom, scope: "per-origin" });
  chrome.tabs.onZoomChange.emit({ tabId: id, zoomSettings: { scope: "per-origin" } });
  chrome.tabs.onUpdated.emit(id, { status: "complete" });
}

test("worker keeps zoom isolated through startup, navigation, suspension, movement and hotplug", async () => {
  const chrome = globalThis.chrome = chromeFixture();
  await chrome.storage.local.set({ [zoomKey(hd.id)]: 125 });
  await import("../extension/background.mjs");
  chrome.runtime.onStartup.emit();
  await settle();
  assert.deepEqual([chrome.tab(10).zoom, chrome.tab(20).zoom], [1, 1.25]);

  await chrome.tabs.setZoom(20, 1.5);
  await settle();
  chrome.restartWorker();
  await import("../extension/background.mjs?wake");
  navigate(chrome, 20, 0.9);
  await settle();
  assert.equal(chrome.tab(20).zoom, 1.5);
  assert.equal(chrome.tab(10).zoom, 1);

  chrome.window(2).left = -1400;
  chrome.windows.onBoundsChanged.emit(chrome.window(2));
  await settle();
  assert.equal(chrome.tab(20).zoom, 1.5);

  chrome.appendTab({ id: 21, windowId: 2, zoom: 1, scope: "per-origin" });
  chrome.tabs.onCreated.emit(chrome.tab(21));
  await settle();
  assert.equal(chrome.tab(21).zoom, 1.25);

  await chrome.storage.local.set({ [zoomKey(hd.id)]: 110 });
  chrome.storage.onChanged.emit({}, "local");
  await settle();
  assert.deepEqual([chrome.tab(20).zoom, chrome.tab(21).zoom], [1.5, 1.1]);

  chrome.window(2).left = 200;
  chrome.windows.onBoundsChanged.emit(chrome.window(2));
  await settle();
  assert.deepEqual([chrome.tab(20).zoom, chrome.tab(21).zoom], [1, 1]);
  await chrome.tabs.setZoom(20, 1.75);
  await settle();
  chrome.tab(20).windowId = 1;
  chrome.tabs.onAttached.emit(20);
  await settle();
  assert.equal(chrome.tab(20).zoom, 1.75);

  chrome.window(2).left = -800;
  chrome.displays = [fourK, hd];
  chrome.system.display.onDisplayChanged.emit();
  await settle();
  assert.equal(chrome.tab(21).zoom, 1.1);
  await chrome.tabs.setZoom(21, 2);
  await settle();
  chrome.displays = [fourK];
  chrome.window(2).left = 300;
  chrome.system.display.onDisplayChanged.emit();
  await settle();
  assert.equal(chrome.tab(21).zoom, 1);
  assert.equal(chrome.tab(20).zoom, 1.75);
  chrome.displays = [fourK, hd];
  chrome.window(2).left = -800;
  chrome.system.display.onDisplayChanged.emit();
  await settle();
  assert.equal(chrome.tab(21).zoom, 1.1);

  chrome.removeTab(21);
  chrome.tabs.onRemoved.emit(21);
  await settle();
  assert.equal((await chrome.storage.session.get("tabZoom:21"))["tabZoom:21"], undefined);
  assert.equal(chrome.originWrites, 0);
});

test("model labels ignore numeric preferences and reject ambiguous screens", () => {
  const a = { ...fourK.bounds, label: "DELL S2722QC", isPrimary: true };
  const b = { ...hd.bounds, label: "DELL E2726HS" };
  const settings = { [zoomKey("2")]: 125, [zoomKey("3")]: 100 };
  for (const screens of [[a, b], [b, a]]) {
    const displays = namedDisplays(screens);
    const main = displayForWindow(windowOn(1, 10), displays);
    const other = displayForWindow(windowOn(2, -1400), displays);
    assert.equal(baselineForDisplay(main, settings), 1);
    assert.equal(baselineForDisplay(other, settings), 1.25);
    assert.equal(baselineForDisplay(other, { [zoomKey(other.id)]: 135 }), 1.35);
  }
  assert.deepEqual(namedDisplays([a, { ...b, label: a.label }, { label: " " }]), []);
});

test("model mode survives ID swaps, permission loss and offscreen recreation", async () => {
  const chrome = globalThis.chrome = chromeFixture();
  let open = false, creates = 0, allowed = true;
  chrome.offscreen = {
    hasDocument: async () => open,
    createDocument: async () => { creates++; open = true; },
  };
  chrome.runtime.sendMessage = async () => allowed ? { displays: namedDisplays([
    { ...fourK.bounds, label: "DELL S2722QC" }, { ...hd.bounds, label: "DELL E2726HS" },
  ]) } : { error: "permission", displays: [] };
  await chrome.storage.local.set({ useMonitorNames: true, [zoomKey("3")]: 150 });
  await import("../extension/background.mjs?models");
  chrome.runtime.onStartup.emit();
  await settle();
  assert.deepEqual([chrome.tab(10).zoom, chrome.tab(20).zoom], [1, 1.25]);
  await chrome.tabs.setZoom(20, 1.5);
  await settle();
  chrome.displays = [{ ...hd, id: fourK.id }, { ...fourK, id: hd.id }];
  chrome.system.display.onDisplayChanged.emit();
  await settle();
  assert.equal(chrome.tab(20).zoom, 1.5);
  assert.equal(creates, 1);
  allowed = false;
  chrome.window(2).left = 100;
  chrome.windows.onBoundsChanged.emit(chrome.window(2));
  await settle();
  assert.equal(chrome.tab(20).zoom, 1.5);
  allowed = true;
  open = false;
  chrome.system.display.onDisplayChanged.emit();
  await settle();
  assert.equal(chrome.tab(20).zoom, 1);
  assert.equal(creates, 2);
});
