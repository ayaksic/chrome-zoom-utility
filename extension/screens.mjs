import { namedDisplays } from "./displays.mjs";

function refresh() {
  chrome.runtime.sendMessage("refreshDisplays").catch(() => {});
}

// A scaling change can alter logical bounds even with the same panels attached.
function watchScale() {
  matchMedia(`(resolution: ${devicePixelRatio}dppx)`).addEventListener("change", () => {
    watchScale();
    refresh();
  }, { once: true });
}
watchScale();

let details;
async function readScreens() {
  const access = await navigator.permissions.query({ name: "window-management" });
  if (access.state !== "granted") return { error: "permission", displays: [] };
  if (!details) {
    details = await getScreenDetails();
    details.addEventListener("screenschange", refresh);
  }
  return { displays: namedDisplays(details.screens) };
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message !== "readScreens") return;
  readScreens().then(reply, () => reply({ error: "unavailable", displays: [] }));
  return true;
});
